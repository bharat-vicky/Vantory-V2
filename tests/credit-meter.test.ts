import test from "node:test";
import assert from "node:assert/strict";
import {createRequire} from "node:module";
import {DEFAULT_CONFIG,validateCreditConfig,interviewService} from "../lib/credits/catalog";
import {meteredRoute} from "../lib/credits/meter";
import {db} from "../lib/db";
import {stubMethod} from "./fixtures";
import {signToken} from "../lib/auth/jwt";
import {creditWindows,allowanceError,testingCreditConfig} from "../lib/credits/allowance";
import {creditFetch} from "../lib/credits/client";
const require=createRequire(import.meta.url);const {RequestCookies}=require("next/dist/compiled/@edge-runtime/cookies");
const uid="111111111111111111111111";

test("UTC credit windows reset correctly across year boundaries",()=>{
 const windows=creditWindows(uid,DEFAULT_CONFIG,new Date("2026-12-31T23:59:00Z"));
 assert.equal(windows[0].resetsAt,"2027-01-01T00:00:00.000Z");
 assert.equal(windows[1].resetsAt,"2027-01-01T00:00:00.000Z");
 assert.match(allowanceError(windows[0],3,2),/2 remain/);
});
test("Client rejects the reported 3152-wallet / 2-daily-allowance case before confirmation or POST",async()=>{
 let calls=0;
 const cap={...creditWindows(uid,DEFAULT_CONFIG)[0],used:48,remaining:2};
 const restore=stubMethod(globalThis,"fetch",async()=>{calls++;return Response.json({managed:true,balance:3152,config:{...DEFAULT_CONFIG,enabled:true},usage:[cap]});});
 try{await assert.rejects(()=>creditFetch("/api/ats/analyze",{method:"POST",body:"{}"}),/Your daily spending cap is 50 credits; 2 remain/);assert.equal(calls,1);}finally{restore();}
});
test("Service prices and usage caps reject fractions, zero, missing prices and oversized values",()=>{
 assert.equal(interviewService(10),"interview10");assert.equal(interviewService(30),"interview30");assert.equal(interviewService(45),"interview45");
 for(const config of [{...DEFAULT_CONFIG,userDaily:0},{...DEFAULT_CONFIG,globalDaily:1.5},{...DEFAULT_CONFIG,prices:{}},{...DEFAULT_CONFIG,prices:{...DEFAULT_CONFIG.prices,ats:-3}}])assert.throws(()=>validateCreditConfig(config));
 assert.equal(validateCreditConfig(DEFAULT_CONFIG).prices.ats,3);
});
async function fixture(run:(f:any)=>Promise<void>){
 const old=process.env.MANAGED_ACCESS_ENABLED;process.env.MANAGED_ACCESS_ENABLED="true";
 const token=await signToken({userId:uid,role:"CANDIDATE",email:"fixture@example.test",sessionId:crypto.randomUUID()});
 const f:any={balance:10,operations:new Map(),counters:new Map(),entries:[],calls:0,config:{...DEFAULT_CONFIG,enabled:true},status:200};
 const restores=[stubMethod(require("next/headers"),"cookies",async()=>new RequestCookies(new Headers({cookie:"vantory_session="+token}))),stubMethod(db.authSession,"findUnique",async()=>({userId:uid,revokedAt:null,expiresAt:new Date(Date.now()+60000)})),stubMethod(db.user,"findUnique",async()=>({id:uid,role:"CANDIDATE",isActive:true,emailVerifiedAt:new Date(),createdAt:new Date()})),stubMethod(db.managedCredential,"findUnique",async()=>({loginId:"student"})),
 stubMethod(db.creditPolicy,"findUnique",async({where}:any)=>where.id==="platform"?{configJson:JSON.stringify(f.config)}:f.override?{configJson:JSON.stringify(f.override)}:null),
 stubMethod(db.creditOperation,"findUnique",async({where}:any)=>f.operations.get(where.id)),
 stubMethod(db.creditOperation,"create",async({data}:any)=>{if(f.operations.has(data.id))throw new Error("duplicate");f.operations.set(data.id,{...data});return data;}),
 stubMethod(db.creditOperation,"updateMany",async({where,data}:any)=>{const op=f.operations.get(where.id);if(op?.status!==where.status)return {count:0};Object.assign(op,data);return {count:1};}),
 stubMethod(db.creditWallet,"updateMany",async({where,data}:any)=>{if(f.balance<where.balance.gte)return {count:0};f.balance-=data.balance.decrement;return {count:1};}),
 stubMethod(db.creditWallet,"update",async({data}:any)=>{f.balance+=data.balance.increment;return {};}),
 stubMethod(db.creditCounter,"upsert",async({where}:any)=>{if(!f.counters.has(where.id))f.counters.set(where.id,0);return {};}),
 stubMethod(db.creditCounter,"updateMany",async({where,data}:any)=>{const used=f.counters.get(where.id);if(used>where.used.lte)return {count:0};f.counters.set(where.id,used+data.used.increment);return {count:1};}),
 stubMethod(db.creditCounter,"update",async({where,data}:any)=>{f.counters.set(where.id,f.counters.get(where.id)-data.used.decrement);return {};}),
 stubMethod(db.creditEntry,"create",async({data}:any)=>{f.entries.push(data);return data;}),
 stubMethod(db,"$transaction",async(fn:any)=>{const snapshot={balance:f.balance,operations:structuredClone(f.operations),counters:structuredClone(f.counters),entries:structuredClone(f.entries)};try{return await fn(db);}catch(e){Object.assign(f,snapshot);throw e;}})];
 f.route=meteredRoute(async()=>{f.calls++;return Response.json({result:"fixture"},{status:f.status});},async()=>"ats");
 f.request=(key="fixture-request-0001",body="{}",price="3")=>new Request("https://example.test/api/ats/analyze",{method:"POST",headers:{"Idempotency-Key":key,"X-Credit-Price":price},body});
 try{await run(f);}finally{restores.reverse().forEach(r=>r());if(old===undefined)delete process.env.MANAGED_ACCESS_ENABLED;else process.env.MANAGED_ACCESS_ENABLED=old;}
}
test("Successful service reserves once and retries return saved output without repeating work",async()=>fixture(async f=>{
 assert.equal((await f.route(f.request())).status,200);assert.equal(f.balance,7);assert.equal(f.calls,1);
 const replay=await f.route(f.request());assert.equal(replay.headers.get("X-Credit-Replayed"),"true");assert.equal(f.balance,7);assert.equal(f.calls,1);
 assert.equal((await f.route(f.request("fixture-request-0001","different"))).status,409);assert.equal(f.calls,1);
}));
test("Failed service refunds the balance and all spending allowances",async()=>fixture(async f=>{
 f.status=503;assert.equal((await f.route(f.request())).status,503);assert.equal(f.balance,10);assert.ok([...f.counters.values()].every(v=>v===0));assert.deepEqual(f.entries.map((e:any)=>e.amount),[-3,3]);assert.equal((await f.route(f.request())).status,503);assert.equal(f.calls,1);assert.equal(f.balance,10);
}));
test("Balance, global cap, price changes and paused service reject work before provider invocation",async()=>fixture(async f=>{
 f.balance=2;assert.equal((await f.route(f.request())).status,402);assert.equal(f.calls,0);assert.equal(f.operations.size,0);
 f.balance=10;f.config.globalDaily=2;assert.equal((await f.route(f.request())).status,429);assert.equal(f.balance,10);assert.equal(f.operations.size,0);
 f.config.globalDaily=500;assert.equal((await f.route(f.request("fixture-request-0001","{}","1"))).status,409);assert.equal(f.calls,0);
 f.config.enabled=false;assert.equal((await f.route(f.request())).status,503);assert.equal(f.calls,0);
}));
test("An unresolved operation cannot be retried or refunded speculatively",async()=>fixture(async f=>{
 await f.route(f.request());for(const op of f.operations.values()){op.status="PENDING";op.responseJson=null;op.responseStatus=null;}
 assert.equal((await f.route(f.request())).status,409);assert.equal(f.calls,1);assert.equal(f.balance,7);
}));

test("Sequential competing requests cannot spend the final credits twice",async()=>fixture(async f=>{
 f.balance=3;assert.equal((await f.route(f.request("first-request-000001"))).status,200);assert.equal((await f.route(f.request("second-request-00002"))).status,402);assert.equal(f.calls,1);assert.equal(f.balance,0);
}));
test("User daily and monthly counters and the global counter all enforce their own limits",async()=>{
 for(const cap of ["userDaily","userMonthly","globalDaily"])await fixture(async f=>{f.config[cap]=3;assert.equal((await f.route(f.request("first-request-000001"))).status,200);assert.equal((await f.route(f.request("second-request-00002"))).status,429);assert.equal(f.calls,1);assert.equal(f.balance,7);});
});

 test("Testing allowance isolates tester usage and keeps live service prices and pause controls",()=>{
 const config=testingCreditConfig({...DEFAULT_CONFIG,prices:{...DEFAULT_CONFIG.prices,ats:7}},{testing:true,userDaily:10000,userMonthly:100000,testDaily:10000});
 assert.equal(config.enabled,false);assert.equal(config.prices.ats,7);
 const normal=creditWindows(uid,DEFAULT_CONFIG),testing=creditWindows(uid,config);
 assert.equal(normal[2].id.startsWith("global:"),true);assert.equal(testing[2].id.startsWith("testing:"+uid+":"),true);
 assert.equal(testing[0].limit,10000);assert.equal(testing[1].limit,100000);
 assert.throws(()=>testingCreditConfig(DEFAULT_CONFIG,{testing:true,userDaily:-1,userMonthly:100000,testDaily:10000}));
 });

 test("Tester charges use a separate counter even when the ordinary platform cap is full",async()=>fixture(async f=>{
 const globalId=creditWindows(uid,f.config)[2].id;f.counters.set(globalId,f.config.globalDaily);
 f.override={testing:true,userDaily:10000,userMonthly:100000,testDaily:10000};
 assert.equal((await f.route(f.request())).status,200);
 assert.equal(f.counters.get(globalId),500);
 assert.equal(f.counters.get(creditWindows(uid,testingCreditConfig(f.config,f.override))[2].id),3);
 f.override=null;
 assert.equal((await f.route(f.request("ordinary-request-0001"))).status,429);
 assert.equal(f.balance,7);
 }));
