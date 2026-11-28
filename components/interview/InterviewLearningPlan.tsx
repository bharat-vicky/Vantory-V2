"use client";
import {creditFetch} from "@/lib/credits/client";
import {useCallback,useEffect,useRef,useState} from "react";
import Link from "next/link";
import type {LearningJourney} from "@/lib/interview/learning-types";

export function InterviewLearningPlan({sessionId,initial,onPracticeTopic}:{sessionId:string;initial?:LearningJourney;onPracticeTopic?:(topicId:string)=>void}) {
 const [journey,setJourney]=useState<LearningJourney|null>(initial || null),[error,setError]=useState(""),[notice,setNotice]=useState("");
 const [busy,setBusy]=useState(false),[answer,setAnswer]=useState(""),[selected,setSelected]=useState("");
 const key=useRef(""),submitting=useRef(false);
 const load=useCallback(async()=>{
  const r=await creditFetch(`/api/interview/${sessionId}/learning-plan`,{cache:"no-store"});const j=await r.json();if(!r.ok)throw new Error(j.error || "Could not load your practice plan.");setJourney(j.journey);
 },[sessionId]);
 useEffect(()=>{if(initial)setJourney(initial);else load().catch(e=>setError(e.message));},[initial,load]);
 async function choose(accept:boolean){
  if(submitting.current)return;submitting.current=true;setBusy(true);setError("");setNotice("");
  try{const r=await creditFetch(`/api/interview/${sessionId}/learning-plan`,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({accept})});const j=await r.json();if(!r.ok)throw new Error(j.error);setJourney(j.journey);setNotice(accept?"Your practice tasks are ready. Earlier scores and completed work are preserved.":"Automatic follow-through is off for this report. Existing tasks and results are retained.");}
  catch(e){setError(e instanceof Error?e.message:"Your choice could not be saved. Try again.");}finally{submitting.current=false;setBusy(false);}
 }
 async function reassess(){
  if(submitting.current)return;submitting.current=true;setBusy(true);setError("");setNotice("");
  try{if(!key.current)key.current=crypto.randomUUID();const r=await creditFetch(`/api/interview/${sessionId}/reassessment`,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({topicId:selected,answer,requestKey:key.current})});const j=await r.json();if(!r.ok)throw new Error(j.error);setJourney(value=>value?{...value,items:value.items.map(i=>i.topicId===selected?{...i,result:j.result}:i)}:value);key.current="";setAnswer("");setNotice("Reassessment saved. Your original interview report has not changed.");}
  catch(e){setError(e instanceof Error?e.message:"Could not reassess. Your answer is preserved; retry.");}finally{submitting.current=false;setBusy(false);}
 }
 const current=journey?.items.find(i=>i.topicId===selected);
 return <section aria-label="Interview feedback to practice" className="border rounded-2xl p-5 bg-neutral-50 space-y-4">
  <h2 className="font-bold text-lg">Turn feedback into your next step</h2>
  <p className="text-sm">{journey?.targetRole} · Interview feedback → focused practice → short reassessment.</p>
  {error && <div role="alert" className="text-sm text-amber-900"><p>{error}</p><button disabled={busy} onClick={()=>load().then(()=>setError("")).catch(e=>setError(e.message))} className="underline">Refresh plan</button></div>}
  {notice && <p role="status" className="text-sm">{notice}</p>}
  {!journey && !error && <p className="text-sm">Loading your options…</p>}
  {journey && !journey.items.length && <p className="text-sm">No focused tasks were identified in this report. You can still explore preparation topics.</p>}
  {journey && journey.items.length>0 && journey.decision!=="accepted" && <div className="space-y-3">
   <p className="font-medium">Would you like Vantory to create a practice plan from this interview?</p>
   <p className="text-sm">Choosing Yes adds {journey.items.length} suggested topic{journey.items.length===1?"":"s"} to your preparation. After a new knowledge check scores at least 80%, a reassessment becomes available. You choose when to submit it; AI evaluation uses the shared AI quota and may require platform credits. This choice applies to this report only.</p>
   <ul className="list-disc pl-5 text-sm">{journey.items.map(i=><li key={i.topicId}>{i.title}</li>)}</ul>
   {journey.decision==="declined" && <p className="text-sm">You chose Not now. Nothing will be created automatically unless you choose Yes.</p>}
   <div className="flex flex-wrap gap-3"><button disabled={busy} onClick={()=>choose(true)} className="bg-neutral-950 text-white rounded-lg px-4 py-2 disabled:opacity-50">Yes, create my practice plan</button>{journey.decision!=="declined" && <button disabled={busy} onClick={()=>choose(false)} className="border rounded-lg px-4 py-2 disabled:opacity-50">Not now</button>}</div>
  </div>}
  {journey?.decision==="accepted" && <>
   <p className="text-sm">Complete a fresh knowledge check for a topic, then explain the original interview question again. Quiz results and interview scores measure different things.</p>
   <div className="space-y-3">{journey.items.map(i=><div key={i.topicId} className="bg-white border rounded-xl p-4 space-y-2 text-sm">
    <h3 className="font-semibold">{i.title}</h3><p>{i.reason}</p><p>{i.practice}</p>
    <p>{i.result?"3. Reassessment recorded":i.ready?"2. Knowledge check passed · ready to reassess":"1. Complete a new knowledge check at 80% or above"}</p>
    <Link onClick={e=>{if(onPracticeTopic){e.preventDefault();onPracticeTopic(i.topicId);}}} className="underline mr-4 inline-block" href={`/preparation?topicId=${encodeURIComponent(i.topicId)}`}>Practise this topic</Link>
    <button disabled={busy || !i.ready} className="underline disabled:opacity-40" onClick={()=>{setSelected(i.topicId);setAnswer("");key.current="";}}>{i.result?"Try another reassessment":"Start short reassessment"}</button>
    {i.result && <div className="border-t pt-2 space-y-1"><p>Original answer: {i.result.before}/100 · Reassessment: {i.result.after}/100{i.result.change!==null?` · Change: ${i.result.change>0?"+":""}${i.result.change} points`:""}</p><p className="text-xs text-neutral-600">{i.result.comparisonNote}</p><p>{i.result.evaluation.feedback}</p><details><summary className="cursor-pointer">Your reassessed answer and next practice</summary><p className="whitespace-pre-wrap mt-2">{i.result.candidateAnswerText}</p><ul className="list-disc pl-5">{i.result.evaluation.improvementSuggestions.map((v,n)=><li key={n}>{v}</li>)}</ul></details></div>}
   </div>)}</div>
   {current?.ready && <div className="bg-white border rounded-xl p-4 space-y-3">
    <h3 className="font-semibold">Short reassessment · {current.title}</h3><p className="text-sm">This repeats the original prompt so you can practise explaining it after studying. It is not an unseen exam.</p>
    <p className="font-medium">{current.questionText}</p><label className="block text-sm">Your revised explanation<textarea aria-label="Your revised explanation" disabled={busy} maxLength={12000} rows={5} value={answer} onChange={e=>{setAnswer(e.target.value);key.current="";}} className="block border rounded-lg p-3 mt-2 w-full"/></label>
    <button disabled={busy || !answer.trim()} onClick={reassess} className="bg-neutral-950 text-white rounded-lg px-4 py-2 disabled:opacity-40">{busy?"Assessing…":"Submit reassessment"}</button>
   </div>}
   <div className="flex flex-wrap gap-4 text-sm"><button disabled={busy} className="underline" onClick={()=>load().then(()=>setNotice("Progress refreshed.")).catch(e=>setError(e.message))}>Refresh practice progress</button><button disabled={busy} className="underline" onClick={()=>choose(false)}>Turn off this connected plan</button></div>
  </>}
 </section>;
}

export function InterviewLearningHub({compact=false,refreshKey="",onPracticeTopic}:{compact?:boolean;refreshKey?:string;onPracticeTopic?:(topicId:string)=>void}) {
 const [journeys,setJourneys]=useState<LearningJourney[]>([]),[error,setError]=useState(""),[loaded,setLoaded]=useState(false);
 const load=useCallback(async()=>{const r=await creditFetch("/api/candidate/interview-learning",{cache:"no-store"});const j=await r.json();if(!r.ok)throw new Error(j.error || "Could not load interview practice.");setJourneys(j.journeys);setLoaded(true);setError("");},[]);
 useEffect(()=>{load().catch(e=>setError(e.message));},[load,refreshKey]);
 if(error)return <section className="border rounded-xl p-4 text-sm"><p role="alert">{error}</p><button className="underline" onClick={()=>load().catch(e=>setError(e.message))}>Retry interview practice</button></section>;
 if(!loaded || !journeys.length)return null;
 if(compact){const j=journeys[0],next=j.items.find(i=>i.ready && !i.result) || j.items.find(i=>!i.result) || j.items[0];return <section className="border rounded-2xl p-5 bg-neutral-50 space-y-2"><h2 className="font-bold">Your next preparation step</h2><p className="text-sm">{j.targetRole} · {next?.title}</p><p className="text-sm">{next?.result?"Reassessment recorded. Review the feedback and choose what to practise next.":next?.ready?"Your knowledge check is complete. Try a short reassessment.":"Practise the topic suggested by your interview, then take its knowledge check."}</p><Link className="underline text-sm" href={`/preparation?topicId=${encodeURIComponent(next?.topicId || "")}`}>Continue my interview practice plan</Link></section>;}
 return <section aria-label="Connected interview practice" className="space-y-4"><h2 className="text-xl font-bold">Your interview practice journeys</h2><p className="text-sm">Your three most recently updated connected plans. Earlier reports remain in interview history.</p>{journeys.map(j=><details key={j.sessionId} className="border rounded-2xl bg-white p-4"><summary className="cursor-pointer font-medium">{j.targetRole} · {j.items.filter(i=>i.result).length}/{j.items.length} reassessed</summary><div className="mt-4"><InterviewLearningPlan sessionId={j.sessionId} initial={j} onPracticeTopic={onPracticeTopic}/></div></details>)}</section>;
}
