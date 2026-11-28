// Uses a fresh, synthetic-only database on the configured cluster. Never targets the live database.
import nextEnv from "@next/env";
const {loadEnvConfig}=nextEnv;
import {randomUUID,randomBytes} from "node:crypto";
import {createRequire} from "node:module";
import assert from "node:assert/strict";
loadEnvConfig(process.cwd());
if(!process.argv.includes("--run-isolated"))throw new Error("Pass --run-isolated to create and remove a synthetic QA database.");
const source=process.env.MONGODB_URI;
if(!source)throw new Error("MongoDB is not configured.");
const database="vantory_credit_qa_"+randomUUID().replaceAll("-","");
const target=new URL(source);
target.pathname="/"+database;
target.searchParams.set("serverSelectionTimeoutMS","10000");
process.env.MONGODB_URI=target.toString();
process.env.MANAGED_ACCESS_ENABLED="true";
process.env.OWNER_USER_ID="";
process.env.JWT_SECRET=randomBytes(48).toString("hex");
const {db}=await import("../lib/db");
const {signToken}=await import("../lib/auth/jwt");
const {meteredRoute}=await import("../lib/credits/meter");
const {DEFAULT_CONFIG}=await import("../lib/credits/catalog");
const {stubMethod}=await import("../tests/fixtures");
const require=createRequire(import.meta.url);
const {RequestCookies}=require("next/dist/compiled/@edge-runtime/cookies");
let restore:(()=>void)|undefined;
let created=false;
try{
 // Collections must exist before multi-document MongoDB transactions begin.
 created=true;
 for(const name of ["User","AuthSession","Profile","ManagedCredential","CreditPolicy","CreditWallet","CreditEntry","CreditCounter","CreditOperation"]){await db.$runCommandRaw({create:name});}
 for(const [collection,key] of [["AuthSession","sessionId"],["ManagedCredential","userId"],["ManagedCredential","loginId"]])await db.$runCommandRaw({createIndexes:collection,indexes:[{key:{[key]:1},name:key+"_unique",unique:true}]});
 const user=await db.user.create({data:{name:"Synthetic QA",email:"credit-qa@example.invalid",emailVerifiedAt:new Date()}});
 await db.managedCredential.create({data:{userId:user.id,loginId:"synthetic-qa"}});
 const sessionId=randomUUID();
 await db.authSession.create({data:{sessionId,userId:user.id,expiresAt:new Date(Date.now()+600000)}});
 const token=await signToken({userId:user.id,role:user.role,email:user.email,sessionId});
 restore=stubMethod(require("next/headers"),"cookies",async()=>new RequestCookies(new Headers({cookie:"vantory_session="+token})));
 const request=(key=randomUUID())=>new Request("https://qa.invalid/api/ats/analyze",{method:"POST",headers:{"Idempotency-Key":key,"X-Credit-Price":"3"},body:"{}"});
 let calls=0;
 const route=meteredRoute(async()=>{calls++;return Response.json({synthetic:true});},async()=>"ats");
 async function reset(balance:number,limits={userDaily:100,userMonthly:100,globalDaily:100}){
  await db.creditOperation.deleteMany();await db.creditEntry.deleteMany();await db.creditCounter.deleteMany();
  await db.creditWallet.upsert({where:{id:user.id},create:{id:user.id,balance},update:{balance}});
  const configJson=JSON.stringify({...DEFAULT_CONFIG,...limits,enabled:true});
  await db.creditPolicy.upsert({where:{id:"platform"},create:{id:"platform",configJson},update:{configJson}});calls=0;
 }
 await reset(3);
 const competing=await Promise.all(Array.from({length:8},()=>route(request())));
 assert.equal(competing.filter(r=>r.ok).length,1);assert.equal(calls,1);
 assert.equal((await db.creditWallet.findUniqueOrThrow({where:{id:user.id}})).balance,0);
 assert.equal(await db.creditEntry.count(),1);
 console.log("PASS: concurrent requests cannot overspend the final balance.");
 await reset(30,{userDaily:100,userMonthly:100,globalDaily:3});
 const capped=await Promise.all(Array.from({length:8},()=>route(request())));
 assert.equal(capped.filter(r=>r.ok).length,1);assert.equal(calls,1);
 assert.equal((await db.creditWallet.findUniqueOrThrow({where:{id:user.id}})).balance,27);
 assert.ok((await db.creditCounter.findMany()).every(c=>c.used===3));
 console.log("PASS: shared spending cap remains atomic under competing requests.");
 await reset(30);
 const key=randomUUID();
 await Promise.all(Array.from({length:6},()=>route(request(key))));
 assert.equal(calls,1);
 assert.equal((await db.creditWallet.findUniqueOrThrow({where:{id:user.id}})).balance,27);
 const replay=await route(request(key));assert.equal(replay.headers.get("X-Credit-Replayed"),"true");
 console.log("PASS: simultaneous duplicate IDs invoke the service once and replay its result.");
 await reset(30);
 const failed=meteredRoute(async()=>Response.json({error:"synthetic provider failure"},{status:503}),async()=>"ats");
 assert.equal((await failed(request())).status,503);
 assert.equal((await db.creditWallet.findUniqueOrThrow({where:{id:user.id}})).balance,30);
 assert.ok((await db.creditCounter.findMany()).every(c=>c.used===0));
 assert.deepEqual((await db.creditEntry.findMany()).map(e=>e.amount).sort((a,b)=>a-b),[-3,3]);
 console.log("PASS: failed service returns balance and all cap allowances in MongoDB.");
}catch(error){
 console.error("Isolated credit validation failed:",error instanceof assert.AssertionError?error.message:error instanceof Error?error.name:"unknown error");process.exitCode=1;
}finally{
 restore?.();
 // The generated name and immutable URI must both match before removing synthetic records.
 if(created && /^vantory_credit_qa_[a-f0-9]{32}$/.test(database) && new URL(process.env.MONGODB_URI!).pathname==="/"+database){
  try{await db.$runCommandRaw({dropDatabase:1});console.log("Removed synthetic QA database.");}catch{console.error("QA cleanup failed; remove only database:",database);process.exitCode=1;}
 }
 await db.$disconnect();
}
