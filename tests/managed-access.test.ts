import test from "node:test";
import assert from "node:assert/strict";
import {totpCode,matchingTotpStep,normalizeLoginId,requireOwner} from "../lib/auth/managed";
import {creditAmount,changeCredits} from "../lib/credits/wallet";
import {db} from "../lib/db";
import {stubMethod} from "./fixtures";
test("Authenticator matches RFC 6238 vector and rejects wrong or stale codes",()=>{
 const secret="GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ";
 assert.equal(totpCode(secret,1),"287082");assert.equal(matchingTotpStep(secret,"287082",59000),1);
 assert.equal(matchingTotpStep(secret,"287082",180000),null);assert.equal(matchingTotpStep(secret,"12345",59000),null);
});
test("User IDs and credit amounts reject ambiguous or invalid input",()=>{
 assert.equal(normalizeLoginId(" Student_01 "),"student_01");
 for(const id of ["a","admin@example.com","../admin",null])assert.throws(()=>normalizeLoginId(id));
 for(const n of [0,1.5,NaN,Infinity,1000001,"10"])assert.throws(()=>creditAmount(n));
 assert.equal(creditAmount(-10),-10);
});
test("Owner API refuses unauthenticated users even if they know its URL",async()=>{await assert.rejects(()=>requireOwner(),/Owner access/);});
test("Insufficient credits never append a debit; retry returns the original transaction",async()=>{
 let written=0;const entry={amount:-3,service:"ATS",reason:"scan",actorId:null};let existing:any=null;
 const restores=[stubMethod(db,"$transaction",async(fn:any)=>fn(db)),stubMethod(db.user,"findUnique",async()=>({id:"111111111111111111111111"})),stubMethod(db.creditEntry,"findUnique",async()=>existing),stubMethod(db.creditWallet,"updateMany",async()=>({count:0})),stubMethod(db.creditEntry,"create",async()=>{written++;})];
 try{await assert.rejects(()=>changeCredits("111111111111111111111111",-3,"ATS","scan","fixture-request-0001"),/Insufficient/);assert.equal(written,0);existing=entry;assert.equal(await changeCredits("111111111111111111111111",-3,"ATS","scan","fixture-request-0001"),entry);await assert.rejects(()=>changeCredits("111111111111111111111111",-4,"ATS","scan","fixture-request-0001"),/different/);assert.equal(written,0);}finally{restores.reverse().forEach(r=>r());}
});

// These checks exercise server guards with signed sessions rather than UI visibility.
import {createRequire} from "node:module";
import {signToken} from "../lib/auth/jwt";
import {getCurrentUser} from "../lib/auth/authorization";
import {loginUser} from "../lib/services/auth/login";
import {POST as register} from "../app/api/auth/register/route";
import {POST as verifyEmail} from "../app/api/auth/email-verification/complete/route";
import {POST as resetPassword} from "../app/api/auth/password-reset/complete/route";
const require=createRequire(import.meta.url);
const {RequestCookies}=require("next/dist/compiled/@edge-runtime/cookies");
test("Managed access closes public registration and email recovery before touching storage",async()=>{
 const old=process.env.MANAGED_ACCESS_ENABLED;process.env.MANAGED_ACCESS_ENABLED="true";
 try{for(const route of [register,verifyEmail,resetPassword])assert.equal((await route(new Request("https://example.test/api/auth",{method:"POST",body:"{}"}))).status,403);}
 finally{if(old===undefined)delete process.env.MANAGED_ACCESS_ENABLED;else process.env.MANAGED_ACCESS_ENABLED=old;}
});
test("Owner guard rejects another signed-in user and requires recent MFA for the pinned owner",async()=>{
 const old=process.env.OWNER_USER_ID;const uid="111111111111111111111111";process.env.OWNER_USER_ID="222222222222222222222222";
 const token=await signToken({userId:uid,role:"CANDIDATE",email:"fixture@example.test",sessionId:crypto.randomUUID()});
 let mfa:Date|null=null;
 const restores=[stubMethod(require("next/headers"),"cookies",async()=>new RequestCookies(new Headers({cookie:"vantory_session="+token}))),stubMethod(db.authSession,"findUnique",async()=>({userId:uid,revokedAt:null,expiresAt:new Date(Date.now()+60000),ownerMfaAt:mfa})),stubMethod(db.user,"findUnique",async()=>({id:uid,isActive:true}))];
 try{await assert.rejects(()=>requireOwner(),/Owner access/);process.env.OWNER_USER_ID=uid;await assert.rejects(()=>requireOwner(),/authenticator/);mfa=new Date(Date.now()-31*60000);await assert.rejects(()=>requireOwner(),/authenticator/);mfa=new Date();assert.equal((await requireOwner()).id,uid);}
 finally{restores.reverse().forEach(r=>r());if(old===undefined)delete process.env.OWNER_USER_ID;else process.env.OWNER_USER_ID=old;}
});
test("An issued managed ID authorizes an unverified member but cannot bypass owner MFA",async()=>{
 const old=process.env.MANAGED_ACCESS_ENABLED,oldOwner=process.env.OWNER_USER_ID;process.env.MANAGED_ACCESS_ENABLED="true";
 const uid="111111111111111111111111";const token=await signToken({userId:uid,role:"CANDIDATE",email:"fixture@example.test",sessionId:crypto.randomUUID()});let credential:any={userId:uid,loginId:"member"};
 const restores=[stubMethod(require("next/headers"),"cookies",async()=>new RequestCookies(new Headers({cookie:"vantory_session="+token}))),stubMethod(db.authSession,"findUnique",async()=>({userId:uid,revokedAt:null,expiresAt:new Date(Date.now()+60000)})),stubMethod(db.user,"findUnique",async()=>({id:uid,role:"CANDIDATE",isActive:true,emailVerifiedAt:null})),stubMethod(db.managedCredential,"findUnique",async()=>credential)];
 try{assert.equal((await getCurrentUser())?.id,uid);credential=null;assert.equal(await getCurrentUser(),null);credential={userId:uid,loginId:"member"};process.env.OWNER_USER_ID=uid;await assert.rejects(()=>loginUser({email:"member",password:"fixture-password"}),/owner sign-in/);}
 finally{restores.reverse().forEach(r=>r());if(old===undefined)delete process.env.MANAGED_ACCESS_ENABLED;else process.env.MANAGED_ACCESS_ENABLED=old;if(oldOwner===undefined)delete process.env.OWNER_USER_ID;else process.env.OWNER_USER_ID=oldOwner;}
});
