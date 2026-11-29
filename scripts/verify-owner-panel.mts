// Run only against a disposable MongoDB replica set, never the live database.
import assert from "node:assert/strict";
import {createRequire} from "node:module";
import {randomBytes} from "node:crypto";
import {db} from "../lib/db";
import {signToken} from "../lib/auth/jwt";
import {hashPassword,verifyPassword} from "../lib/auth/password";
import {POST as usersPost,GET as usersGet} from "../app/api/owner/users/route";
import {POST as creditsPost,GET as creditsGet} from "../app/api/owner/credits/route";
import {DEFAULT_CONFIG} from "../lib/credits/catalog";
import {loginUser} from "../lib/services/auth/login";

const url=new URL(process.env.MONGODB_URI || "");
if(url.hostname!=="owner-qa-mongo" || url.pathname!=="/vantory_owner_qa")throw new Error("Use the isolated owner QA database only.");
const require=createRequire(import.meta.url);
const {RequestCookies}=require("next/dist/compiled/@edge-runtime/cookies");
let cookieStore=new RequestCookies(new Headers());
const headers=require("next/headers"),original=Object.getOwnPropertyDescriptor(headers,"cookies");
Object.defineProperty(headers,"cookies",{configurable:true,value:async()=>cookieStore});
const password=randomBytes(24).toString("base64url"),newPassword=randomBytes(24).toString("base64url");
const passed:string[]=[];
async function post(route:(request:Request)=>Promise<Response>,body:object,status=200){
 const response=await route(new Request("https://owner-qa.invalid/api/owner",{method:"POST",body:JSON.stringify(body)}));
 const result=await response.json();assert.equal(response.status,status,result.error);return result;
}
async function wallet(id:string){return (await db.creditWallet.findUnique({where:{id}}))?.balance || 0;}
try{
 const owner=await db.user.create({data:{name:"Isolated owner",email:"owner@qa.invalid",role:"CANDIDATE",passwordHash:await hashPassword(password)}});
 process.env.OWNER_USER_ID=owner.id;process.env.MANAGED_ACCESS_ENABLED="true";
 const sessionId=crypto.randomUUID();
 await db.authSession.create({data:{sessionId,userId:owner.id,expiresAt:new Date(Date.now()+3600000),ownerMfaAt:new Date()}});
 const ownerCookie="vantory_session="+await signToken({userId:owner.id,role:owner.role,email:owner.email,sessionId});
 cookieStore=new RequestCookies(new Headers({cookie:ownerCookie}));
 const ids:string[]=[];
 for(const role of ["CANDIDATE","COMPANY_ADMIN","INSTITUTE_ADMIN"]){
  const loginId="qa-"+role.toLowerCase();
  const result=await post(usersPost,{name:"Isolated "+role,loginId,password,role},201);
  ids.push(result.user.id);
  const u=await db.user.findUniqueOrThrow({where:{id:result.user.id}});
  assert.equal(await verifyPassword(password,u.passwordHash!),true);
  if(role==="CANDIDATE")assert.ok(await db.profile.findUnique({where:{userId:u.id}}));
  if(role==="COMPANY_ADMIN")assert.ok(await db.companyProfile.findUnique({where:{userId:u.id}}));
  if(role==="INSTITUTE_ADMIN")assert.ok(u.instituteId);
  passed.push("Create "+role+" with its required profile");
 }
 const userId=ids[0];
 assert.equal((await (await usersGet()).json()).users.length,4);
 await post(usersPost,{name:"Duplicate",loginId:"qa-candidate",password,role:"CANDIDATE"},409);
 await post(usersPost,{action:"not-supported",name:"Invalid",loginId:"qa-invalid",password,role:"CANDIDATE"},400);
 passed.push("User list, duplicate-ID protection and unknown-action rejection");
 await post(usersPost,{action:"assign-id",userId,loginId:"qa-renamed"});
 assert.equal((await db.managedCredential.findUniqueOrThrow({where:{userId}})).loginId,"qa-renamed");
 assert.equal(await verifyPassword(password,(await db.user.findUniqueOrThrow({where:{id:userId}})).passwordHash!),true);
 await loginUser({email:"qa-renamed",password,expectedRole:"CANDIDATE"});
 const candidateCookie=cookieStore;
 cookieStore=new RequestCookies(new Headers({cookie:ownerCookie}));
 await post(usersPost,{action:"suspend",userId});
 assert.equal((await db.user.findUniqueOrThrow({where:{id:userId}})).isActive,false);
 assert.equal(await db.authSession.count({where:{userId,revokedAt:null}}),0);
 await assert.rejects(()=>loginUser({email:"qa-renamed",password,expectedRole:"CANDIDATE"}));
 await post(usersPost,{action:"reactivate",userId});
 await loginUser({email:"qa-renamed",password,expectedRole:"CANDIDATE"});
 cookieStore=new RequestCookies(new Headers({cookie:ownerCookie}));
 await post(usersPost,{action:"reset-password",userId,password:newPassword});
 assert.equal(await db.authSession.count({where:{userId,revokedAt:null}}),0);
 await assert.rejects(()=>loginUser({email:"qa-renamed",password,expectedRole:"CANDIDATE"}));
 await loginUser({email:"qa-renamed",password:newPassword,expectedRole:"CANDIDATE"});
 cookieStore=new RequestCookies(new Headers({cookie:ownerCookie}));
 await post(usersPost,{action:"reset-password",userId,password:"short"},400);
 await post(usersPost,{action:"suspend",userId:owner.id},400);
 passed.push("Assign ID preserves password; suspension, reactivation, reset, session revocation and owner protection");
 const adjustment={action:"credits",userId,amount:100,reason:"Isolated QA allocation",requestKey:crypto.randomUUID()};
 await post(usersPost,adjustment);await post(usersPost,adjustment);assert.equal(await wallet(userId),100);
 await post(usersPost,{...adjustment,amount:101},409);
 await post(usersPost,{...adjustment,amount:-30,requestKey:crypto.randomUUID()});assert.equal(await wallet(userId),70);
 await post(usersPost,{...adjustment,amount:-71,requestKey:crypto.randomUUID()},402);
 await post(usersPost,{...adjustment,amount:0,requestKey:crypto.randomUUID()},400);
 assert.equal(await wallet(userId),70);
 passed.push("Credit allocation, removal, insufficient balance and duplicate-request protection");
 const config={...DEFAULT_CONFIG,enabled:true,prices:{...DEFAULT_CONFIG.prices,ats:7},userDaily:25,userMonthly:150,globalDaily:200};
 await post(creditsPost,config);
 assert.deepEqual((await (await creditsGet()).json()).config,config);
 await post(creditsPost,{...config,userDaily:0},400);
 await post(creditsPost,{...config,prices:{...config.prices,ats:1.5}},400);
 passed.push("Service prices, enable/disable state, spending caps and invalid-setting rejection");
 const operationId="a".repeat(64),counterId="isolated-counter";
 await db.creditCounter.create({data:{id:counterId,used:7}});
 await db.creditOperation.create({data:{id:operationId,userId,service:"ats",amount:7,inputHash:"fixture",status:"PENDING",counterIds:[counterId],createdAt:new Date(Date.now()-16*60000)}});
 await post(creditsPost,{action:"refund-pending",operationId,reason:"Verified isolated failed service"});
 assert.equal(await wallet(userId),77);
 assert.equal((await db.creditCounter.findUniqueOrThrow({where:{id:counterId}})).used,0);
 await post(creditsPost,{action:"refund-pending",operationId,reason:"Verified isolated failed service"},409);
 const youngId="b".repeat(64);
 await db.creditOperation.create({data:{id:youngId,userId,service:"ats",amount:7,inputHash:"fixture",status:"PENDING",counterIds:[]}});
 await post(creditsPost,{action:"refund-pending",operationId:youngId,reason:"This request is still too recent"},409);
 passed.push("Reviewed refund returns balance and cap usage exactly once; recent refunds rejected");
 cookieStore=candidateCookie;
 assert.equal((await usersGet()).status,403);assert.equal((await creditsGet()).status,403);
 cookieStore=new RequestCookies(new Headers());
 await post(usersPost,adjustment,403);await post(creditsPost,config,403);
 cookieStore=new RequestCookies(new Headers({cookie:ownerCookie}));
 await db.authSession.update({where:{sessionId},data:{ownerMfaAt:new Date(Date.now()-31*60000)}});
 assert.equal((await usersGet()).status,403);
 passed.push("Non-owner, unauthenticated and expired-MFA requests are blocked");
 console.log(JSON.stringify({passed},null,2));
}finally{
 if(original)Object.defineProperty(headers,"cookies",original);
 await db.$disconnect();
}
