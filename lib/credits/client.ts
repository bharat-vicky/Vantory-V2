"use client";
import {interviewService,type Service} from "./catalog";
import {allowanceError,type CreditAllowance} from "./allowance";
const retries=new Map<string,string>();
export async function creditFetch(input:RequestInfo|URL,init?:RequestInit):Promise<Response>{
 const path=String(input);let service:Service|null=null;
 if(init?.method?.toUpperCase()!=="POST")return fetch(input,init);
 let body:Record<string,unknown>={};try{if(typeof init.body==="string")body=JSON.parse(init.body);}catch{}
 if(path==="/api/ats/analyze")service="ats";
 else if(path==="/api/ai/enhance")service="enhance";
 else if(path==="/api/interview")service=interviewService(body.durationMinutes);
 else if(/^\/api\/interview\/[^/]+\/reassessment$/.test(path))service="reassessment";
 else if(path==="/api/candidate/preparation" && body.action==="execute")service="execution";
 else if(path==="/api/candidate/career-studio" && body.action==="review")service="careerReview";
 if(!service)return fetch(input,init);
 const quote=await fetch("/api/candidate/credits",{cache:"no-store"});if(!quote.ok)return quote;const wallet=await quote.json();if(!wallet.managed)return fetch(input,init);
 if(!wallet.config.enabled)throw new Error("Paid services are paused by your administrator.");
 const price=wallet.config.prices[service];if(wallet.balance<price)throw new Error(`This service costs ${price} credits. Your balance is ${wallet.balance}. Contact your administrator.`);
 const blocked=(wallet.usage as CreditAllowance[] | undefined)?.find(cap=>cap.remaining<price);
 if(blocked)throw new Error(allowanceError(blocked,price,blocked.remaining));
 const allowances=(wallet.usage as CreditAllowance[] | undefined)?.map(cap=>`${cap.label} allowance remaining: ${cap.remaining} credits`).join(". ") || "";
 if(!window.confirm(`Use ${price} credits for this service? Your wallet balance: ${wallet.balance}. ${allowances}. Failed requests return the reserved credits.`))throw new Error("Cancelled. No credits were used.");
 let canonical=typeof init.body==="string"?init.body:"";
 if(init.body instanceof FormData){
  const parts=[];
  for(const [name,value] of init.body.entries()){
   const data=typeof value==="string"?value:{name:value.name,type:value.type,size:value.size,digest:Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",await value.arrayBuffer())),b=>b.toString(16).padStart(2,"0")).join("")};
   parts.push([name,data]);
  }
  canonical=JSON.stringify(parts.sort((a,b)=>String(a[0]).localeCompare(String(b[0]))));
 }
 const fingerprint=path+":"+canonical;
 const key=retries.get(fingerprint) || crypto.randomUUID();retries.set(fingerprint,key);if(retries.size>30)retries.delete(retries.keys().next().value!);
 const headers=new Headers(init.headers);headers.set("Idempotency-Key",key);headers.set("X-Credit-Price",String(price));
 const result=await fetch(input,{...init,headers});if(result.headers.has("X-Credits-Charged") || (result.status!==409 && result.status<500))retries.delete(fingerprint);return result;
}
