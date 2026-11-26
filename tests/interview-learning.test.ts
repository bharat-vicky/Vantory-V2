import test from "node:test";
import assert from "node:assert/strict";
import {createRequire} from "node:module";
import {db} from "../lib/db";
import {stubMethod} from "./fixtures";
import {learningJourney,decideLearning,reassessLearning,comparePractice} from "../lib/interview/learning-journey";
import {endSession} from "../lib/interview/session-service";
import {AnswerEvaluator} from "../lib/interview/answer-evaluator";
import {buildInterviewContext} from "../lib/interview/context-builder";
import {signToken} from "../lib/auth/jwt";
import * as planRoute from "../app/api/interview/[id]/learning-plan/route";
import * as reassessRoute from "../app/api/interview/[id]/reassessment/route";
import * as hubRoute from "../app/api/candidate/interview-learning/route";
import type {QuestionEvaluation} from "../lib/interview/types";
const uid="111111111111111111111111",sid="222222222222222222222222",qid="333333333333333333333333";
const before:QuestionEvaluation={credibilityConcern:false,overallScore:30,technicalAccuracy:0,relevance:60,depth:0,completeness:0,evidenceScore:0,communication:60,feedback:"Review LEFT JOIN",strengths:[],missingElements:["Retain unmatched customers"],improvementSuggestions:["Check ON and WHERE"],exampleAnswerStructure:"",assessedDimensions:["technicalAccuracy","relevance","communication"],assessmentVersion:"rubric.v2",provider:"gemini",model:"fixture",assessedSkill:"SQL",questionRubricVersion:"sql.v1"};
async function fixture(run:(f:any)=>Promise<void>){
 const profile=await buildInterviewContext({targetJobTitle:"Data Analyst",jobDescription:"Required SQL",interviewType:"TECHNICAL",difficulty:"Easy",durationMinutes:10,interviewerStyle:"Friendly"});
 const f:any={writes:0,checks:[],attempts:[],task:{status:"ASSESSED",bestQuizScore:100,attempts:4},session:{id:sid,userId:uid,status:"COMPLETED",assessmentVersion:"rubric.v2",learningConsentJson:null,updatedAt:new Date(1),targetJobTitle:"Data Analyst",difficulty:"Easy",interviewerStyle:"Friendly",sessionStateJson:JSON.stringify({state:{sessionId:sid},profile}),reportSnapshotJson:JSON.stringify({preparationPlan:[{topicId:"data-sql",sourceQuestionIndex:1,whyItMatters:"Retain unmatched customers",suggestedPractice:"Practise joins"}]}),questions:[{id:qid,questionIndex:1,questionText:"Explain INNER JOIN and LEFT JOIN using customers and orders. How do you keep customers with no orders?",category:"Technical Fundamentals",responseJson:"{}",evaluationJson:JSON.stringify(before),candidateAnswerText:"LEFT JOIN drops unmatched rows"}]}};
 const restores=[
 stubMethod(db.interviewSession,"findFirst",async({where}:any)=>where.id===sid && where.userId===uid?structuredClone(f.session):null),
 stubMethod(db.interviewSession,"updateMany",async({where,data}:any)=>{if(where.learningConsentJson!==undefined && where.learningConsentJson!==f.session.learningConsentJson)return {count:0};Object.assign(f.session,data);f.session.updatedAt=new Date();return {count:1};}),
 stubMethod(db.preparationTask,"upsert",async({update}:any)=>{f.writes++;Object.assign(f.task,update);return f.task;}),
 stubMethod(db.preparationAttempt,"findMany",async({where}:any)=>where.kind==="quiz"?f.checks:f.attempts),
 stubMethod(db.preparationAttempt,"findFirst",async({where}:any)=>f.checks.find((c:any)=>c.topicId===where.topicId && c.score>=80 && c.createdAt>=where.createdAt.gte) || null),
 stubMethod(db.preparationAttempt,"findUnique",async({where}:any)=>f.attempts.find((a:any)=>a.requestKey===where.userId_requestKey.requestKey) || null),
 stubMethod(db.preparationAttempt,"create",async({data}:any)=>{f.attempts.push(data);return data;}),
 stubMethod(db,"$transaction",async(fn:any)=>fn(db))
 ];
 try{await run(f);}finally{restores.reverse().forEach(r=>r());}
}
test("Reading, declining and opening a report never auto-create tasks; Yes is idempotent and preserves prior work",async()=>fixture(async f=>{
 assert.equal((await learningJourney(uid,sid)).decision,"pending");assert.equal(f.writes,0);
 await decideLearning(uid,sid,false);assert.equal(f.writes,0);
 const accepted=await decideLearning(uid,sid,true);assert.equal(accepted.decision,"accepted");assert.equal(f.writes,1);assert.equal(f.task.bestQuizScore,100);assert.equal(f.task.attempts,4);assert.equal(f.task.status,"ASSESSED");assert.equal(accepted.items[0].ready,false);
 await decideLearning(uid,sid,true);assert.equal(f.writes,1);
 await decideLearning(uid,sid,false);assert.equal(f.writes,1);assert.equal(f.attempts.length,0);
}));
test("Foreign sessions, historical reports and arbitrary choices cannot create plans",async()=>fixture(async f=>{
 await assert.rejects(()=>decideLearning("999999999999999999999999",sid,true),/not found/);
 await assert.rejects(()=>decideLearning(uid,sid,"yes"),/Choose/);
 f.session.assessmentVersion="rubric.v1";await assert.rejects(()=>decideLearning(uid,sid,true),/current practice/);assert.equal(f.writes,0);
}));
test("Reassessment needs consent, a plan topic and a fresh passing quiz; old best scores cannot unlock it",async()=>fixture(async f=>{
 const body={topicId:"data-sql",answer:"LEFT JOIN retains unmatched rows",requestKey:crypto.randomUUID()};
 await assert.rejects(()=>reassessLearning(uid,sid,body),/Choose Yes/);
 await decideLearning(uid,sid,true);
 await assert.rejects(()=>reassessLearning(uid,sid,{...body,topicId:"software-api"}),/not part/);
 f.checks=[{topicId:"data-sql",score:100,createdAt:new Date(0)}];await assert.rejects(()=>reassessLearning(uid,sid,body),/new knowledge/);
 f.checks=[{topicId:"data-sql",score:67,createdAt:new Date(Date.now()+1)}];await assert.rejects(()=>reassessLearning(uid,sid,body),/new knowledge/);assert.equal(f.attempts.length,0);
}));
test("Saved reassessment is repeatable by request ID without a second AI call or changing the original report",async()=>fixture(async f=>{
 await decideLearning(uid,sid,true);f.checks=[{topicId:"data-sql",score:100,createdAt:new Date(Date.now()+1)}];let calls=0;
 const original=f.session.reportSnapshotJson;const restore=stubMethod(AnswerEvaluator,"evaluateCandidateAnswer",async()=>{calls++;return {...before,overallScore:90};});
 try{const b={topicId:"data-sql",answer:"LEFT JOIN retains unmatched customers",requestKey:crypto.randomUUID()};const r=await reassessLearning(uid,sid,b);assert.equal(r.change,60);assert.equal(f.attempts.length,1);assert.equal((await reassessLearning(uid,sid,b)).after,90);assert.equal(calls,1);assert.equal(f.session.reportSnapshotJson,original);assert.equal((await learningJourney(uid,sid)).items[0].result?.after,90);await assert.rejects(()=>reassessLearning(uid,sid,{...b,answer:"different"}),/identifier/);}finally{restore();}
}));
test("Provider failure preserves consent, releases its lock and records no result",async()=>fixture(async f=>{
 await decideLearning(uid,sid,true);f.checks=[{topicId:"data-sql",score:100,createdAt:new Date(Date.now()+1)}];const restore=stubMethod(AnswerEvaluator,"evaluateCandidateAnswer",async()=>{throw new Error("Provider unavailable");});
 try{await assert.rejects(()=>reassessLearning(uid,sid,{topicId:"data-sql",answer:"draft",requestKey:crypto.randomUUID()}),/Provider/);assert.equal(f.attempts.length,0);assert.equal(f.session.answerLock,null);assert.equal(JSON.parse(f.session.learningConsentJson).decision,"accepted");}finally{restore();}
}));
test("Scores with changed models, rubric dimensions or passed answers do not claim improvement",()=>{
 assert.equal(comparePractice(before,{...before,overallScore:90}).change,60);
 for(const change of [{model:"other"},{assessedDimensions:["relevance"]},{provider:"practice-pass"},{assessmentVersion:"rubric.v1"},{questionRubricVersion:"changed"}])assert.equal(comparePractice({...before,...change},before).change,null);
});
test("Ending an interview stores its report without creating preparation tasks",async()=>fixture(async f=>{
 f.session.status="ACTIVE";f.session.reportSnapshotJson=null;f.session.startedAt=new Date();f.session.targetJobTitle="Data Analyst";f.session.interviewType="TECHNICAL";
 const restore=stubMethod(db.interviewSession,"findMany",async()=>[]);
 try{await endSession(uid,sid);assert.equal(f.writes,0);}finally{restore();}
}));
const require=createRequire(import.meta.url);const {RequestCookies}=require("next/dist/compiled/@edge-runtime/cookies");
async function asRole(role:string,run:()=>Promise<void>){const token=await signToken({userId:uid,role,email:"fixture@example.test",sessionId:crypto.randomUUID()});const restores=[stubMethod(require("next/headers"),"cookies",async()=>new RequestCookies(new Headers({cookie:"vantory_session="+token}))),stubMethod(db.authSession,"findUnique",async()=>({userId:uid,revokedAt:null,expiresAt:new Date(Date.now()+60000)})),stubMethod(db.user,"findUnique",async()=>({id:uid,role,isActive:true,emailVerifiedAt:new Date(),createdAt:new Date()}))];try{await run();}finally{restores.reverse().forEach(r=>r());}}
test("Company and institute accounts cannot read, opt in or reassess a candidate journey",async()=>{
 for(const role of ["COMPANY","INSTITUTE"])await asRole(role,async()=>{
 const context={params:Promise.resolve({id:sid})};const request=()=>new Request("http://localhost/api/interview/"+sid+"/learning-plan",{method:"POST",body:JSON.stringify({accept:true})});
 assert.equal((await planRoute.GET(request(),context)).status,403);assert.equal((await planRoute.POST(request(),context)).status,403);assert.equal((await reassessRoute.POST(request(),context)).status,403);assert.equal((await hubRoute.GET()).status,403);
 });
});

test("Withdrawing consent while evaluation is running prevents the result being saved",async()=>fixture(async f=>{
 await decideLearning(uid,sid,true);f.checks=[{topicId:"data-sql",score:100,createdAt:new Date(Date.now()+1)}];
 const restore=stubMethod(AnswerEvaluator,"evaluateCandidateAnswer",async()=>{f.session.learningConsentJson=JSON.stringify({decision:"declined",decidedAt:new Date().toISOString()});return {...before,overallScore:90};});
 try{await assert.rejects(()=>reassessLearning(uid,sid,{topicId:"data-sql",answer:"reviewed answer",requestKey:crypto.randomUUID()}),/consent changed/);assert.equal(f.attempts.length,0);assert.equal(f.session.answerLock,null);}finally{restore();}
}));
test("A held reassessment lock prevents another provider call",async()=>fixture(async f=>{
 await decideLearning(uid,sid,true);f.checks=[{topicId:"data-sql",score:100,createdAt:new Date(Date.now()+1)}];let calls=0;
 const restoreLock=stubMethod(db.interviewSession,"updateMany",async()=>({count:0}));const restoreAI=stubMethod(AnswerEvaluator,"evaluateCandidateAnswer",async()=>{calls++;return before;});
 try{await assert.rejects(()=>reassessLearning(uid,sid,{topicId:"data-sql",answer:"reviewed answer",requestKey:crypto.randomUUID()}),/in progress/);assert.equal(calls,0);assert.equal(f.attempts.length,0);}finally{restoreAI();restoreLock();}
}));
