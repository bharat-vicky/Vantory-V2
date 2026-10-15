import {randomUUID,createHash} from "node:crypto";
import {db} from "@/lib/db";
import {ApiError} from "@/lib/api-error";
import {checkRateLimit} from "@/lib/rate-limit";
import {TOPICS} from "@/lib/preparation/curriculum";
import {ownedSession,sessionData,sessionConfig} from "./session-service";
import {AnswerEvaluator} from "./answer-evaluator";
import type {FinalInterviewReport,QuestionEvaluation} from "./types";
import type {LearningJourney,LearningResult} from "./learning-types";

type Consent={decision:"accepted"|"declined";decidedAt:string};
function consent(raw:string|null|undefined):Consent|null {
  try {const c=JSON.parse(raw || "null");return c && ["accepted","declined"].includes(c.decision) && Number.isFinite(Date.parse(c.decidedAt)) ? c:null;}catch{return null;}
}
function recommendations(s:Awaited<ReturnType<typeof ownedSession>>) {
  if(s.status!=="COMPLETED" || s.assessmentVersion!=="rubric.v2" || !s.reportSnapshotJson) throw new ApiError("Complete a current practice interview to create a learning plan.",409);
  const report:FinalInterviewReport=JSON.parse(s.reportSnapshotJson);
  const seen=new Set<string>();
  return report.preparationPlan.flatMap(day=>{
    const topic=TOPICS.find(t=>t.id===day.topicId);
    const question=s.questions.find(q=>q.questionIndex===day.sourceQuestionIndex && q.evaluationJson && q.responseJson);
    if(!topic || !question || seen.has(topic.id))return [];
    seen.add(topic.id);
    return [{topic,question,day,evaluation:JSON.parse(question.evaluationJson!) as QuestionEvaluation}];
  }).slice(0,7);
}
export function comparePractice(before:QuestionEvaluation,after:QuestionEvaluation) {
  const dimensions=(e:QuestionEvaluation)=>[...(e.assessedDimensions || [])].sort().join(",");
  const comparable=before.assessmentVersion==="rubric.v2" && before.provider===after.provider && before.questionRubricVersion===after.questionRubricVersion && before.assessedSkill===after.assessedSkill && before.provider!=="practice-pass" && after.provider!=="practice-pass" && !!before.model && before.model===after.model && before.assessmentVersion===after.assessmentVersion && !!dimensions(before) && dimensions(before)===dimensions(after);
  return {change:comparable?after.overallScore-before.overallScore:null,comparisonNote:comparable?"Same prompt, model and assessed dimensions. This practice comparison does not establish broader proficiency.":"The model or assessed dimensions differ, or the earlier answer was passed. These scores are shown separately; a direct improvement is not calculated."};
}
export async function learningJourney(userId:string,id:string):Promise<LearningJourney> {
  const s=await ownedSession(userId,id);const choices=recommendations(s);const c=consent(s.learningConsentJson);
  const [checks,attempts]=c?.decision==="accepted"?await Promise.all([
    db.preparationAttempt.findMany({where:{userId,topicId:{in:choices.map(x=>x.topic.id)},kind:"quiz",score:{gte:80},createdAt:{gte:new Date(c.decidedAt)}},select:{topicId:true}}),
    db.preparationAttempt.findMany({where:{userId,kind:"interview-reassessment",requestKey:{startsWith:`reassess:${id}:`},createdAt:{gte:new Date(c.decidedAt)}},orderBy:{createdAt:"desc"},take:100})
  ]):[[],[]];
  return {sessionId:id,targetRole:s.targetJobTitle,decision:c?.decision || "pending",items:choices.map(({topic,question,day,evaluation})=>({topicId:topic.id,title:topic.title,reason:day.whyItMatters,practice:day.suggestedPractice,questionIndex:question.questionIndex,questionText:question.questionText,before:evaluation.overallScore,ready:checks.some(x=>x.topicId===topic.id),result:attempts.filter(a=>a.topicId===topic.id).map(a=>JSON.parse(a.resultJson) as LearningResult)[0] || null}))};
}
export async function decideLearning(userId:string,id:string,accept:unknown) {
  if(typeof accept!=="boolean")throw new ApiError("Choose Yes or Not now.");
  const s=await ownedSession(userId,id);const choices=recommendations(s);const previous=consent(s.learningConsentJson);
  if(accept && !choices.length)throw new ApiError("This report has no practice topics to create.",409);
  const decision=accept?"accepted":"declined";
  if(previous?.decision===decision)return learningJourney(userId,id);
  if(!checkRateLimit(`learning-consent:${userId}`,30,15*60000).allowed)throw new ApiError("Too many changes. Try again later.",429);
  await db.$transaction(async tx=>{
    const changed=await tx.interviewSession.updateMany({where:{id,userId,updatedAt:s.updatedAt,status:"COMPLETED"},data:{learningConsentJson:JSON.stringify({decision,decidedAt:new Date().toISOString()})}});
    if(changed.count!==1)throw new ApiError("Your plan changed. Refresh and retry.",409);
    if(accept)for(const {topic,day,question} of choices){
      const sourceJson=JSON.stringify({kind:"interview",sessionId:id,questionIndex:question.questionIndex,reason:day.whyItMatters,targetRole:s.targetJobTitle});
      await tx.preparationTask.upsert({where:{userId_topicId:{userId,topicId:topic.id}},create:{userId,topicId:topic.id,targetJobId:s.jobId,status:"TODO",sourceJson},update:{sourceJson}});
    }
  });
  return learningJourney(userId,id);
}
export async function reassessLearning(userId:string,id:string,b:Record<string,unknown>) {
  const answer=typeof b.answer==="string"?b.answer.trim():"";
  if(!answer || answer.length>12000 || typeof b.requestKey!=="string" || !/^[\w-]{16,60}$/.test(b.requestKey))throw new ApiError("Provide an answer up to 12,000 characters and a valid submission identifier.");
  const s=await ownedSession(userId,id);const choices=recommendations(s);const c=consent(s.learningConsentJson);
  if(c?.decision!=="accepted")throw new ApiError("Choose Yes on this report before starting the connected practice plan.",409);
  const item=choices.find(x=>x.topic.id===b.topicId);if(!item)throw new ApiError("This topic is not part of your interview plan.",404);
  const key=`reassess:${id}:${b.requestKey}`;const hash=createHash("sha256").update(JSON.stringify({topicId:b.topicId,answer,consentAt:c.decidedAt})).digest("hex");
  const previous=await db.preparationAttempt.findUnique({where:{userId_requestKey:{userId,requestKey:key}}});
  if(previous){if(previous.inputHash!==hash)throw new ApiError("This identifier was used for another answer. Start a new attempt.",409);return JSON.parse(previous.resultJson) as LearningResult;}
  const check=await db.preparationAttempt.findFirst({where:{userId,topicId:item.topic.id,kind:"quiz",score:{gte:80},createdAt:{gte:new Date(c.decidedAt)}}});
  if(!check)throw new ApiError("First score at least 80% on a new knowledge check for this topic after creating this plan.",409);
  if(!checkRateLimit(`learning-reassess:${userId}`,12,60*60000).allowed)throw new ApiError("Reassessment limit reached. Try again later.",429);
  const lock=randomUUID();
  const locked=await db.interviewSession.updateMany({where:{id,userId,status:"COMPLETED",learningConsentJson:s.learningConsentJson,OR:[{answerLock:null},{answerLock:{isSet:false}},{lockExpiresAt:{lt:new Date()}}]},data:{answerLock:lock,lockExpiresAt:new Date(Date.now()+90000)}});
  if(locked.count!==1)throw new ApiError("Another reassessment or plan change is in progress. Wait and retry.",409);
  try {
    const evaluation=await AnswerEvaluator.evaluateCandidateAnswer({questionText:item.question.questionText,category:item.question.category,candidateAnswerText:answer,profile:sessionData(s).profile,difficulty:sessionConfig(s).difficulty,interviewerStyle:sessionConfig(s).interviewerStyle});
    const result:LearningResult={topicId:item.topic.id,questionIndex:item.question.questionIndex,before:item.evaluation.overallScore,after:evaluation.overallScore,...comparePractice(item.evaluation,evaluation),evaluation,candidateAnswerText:answer,createdAt:new Date().toISOString()};
    await db.$transaction(async tx=>{
      const current=await tx.interviewSession.updateMany({where:{id,userId,learningConsentJson:s.learningConsentJson,answerLock:lock},data:{answerLock:null,lockExpiresAt:null}});
      if(current.count!==1)throw new ApiError("Plan consent changed. Your answer was not saved; review and retry.",409);
      await tx.preparationAttempt.create({data:{userId,topicId:item.topic.id,kind:"interview-reassessment",score:result.after,resultJson:JSON.stringify(result),requestKey:key,inputHash:hash}});
    });
    return result;
  }finally{await db.interviewSession.updateMany({where:{id,userId,answerLock:lock},data:{answerLock:null,lockExpiresAt:null}});}
}
