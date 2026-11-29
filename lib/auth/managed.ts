import {createHmac,timingSafeEqual} from "node:crypto";
import {db} from "@/lib/db";
import {getSession,OWNER_COOKIE_NAME} from "./session";
import {ApiError} from "@/lib/api-error";
export const managedAccess=()=>process.env.MANAGED_ACCESS_ENABLED==="true";
export function normalizeLoginId(value:unknown){
 if(typeof value!=="string" || !/^[a-zA-Z0-9][a-zA-Z0-9._-]{2,63}$/.test(value.trim()))throw new ApiError("User ID must have 3–64 letters, numbers, dots, underscores or hyphens.");
 return value.trim().toLowerCase();
}
export function totpCode(secret:string,step:number){
 if(!/^[A-Z2-7]{32,128}$/.test(secret))throw new Error("Owner authenticator is not configured.");
 const alphabet="ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";let bits="";
 for(const c of secret)bits+=alphabet.indexOf(c).toString(2).padStart(5,"0");
 const bytes=Buffer.from((bits.match(/.{8}/g)||[]).map(b=>parseInt(b,2)));const counter=Buffer.alloc(8);counter.writeBigUInt64BE(BigInt(step));
 const digest=createHmac("sha1",bytes).update(counter).digest();const offset=digest[19]&15;
 return ((digest.readUInt32BE(offset)&0x7fffffff)%1000000).toString().padStart(6,"0");
}
export function matchingTotpStep(secret:string,code:unknown,now=Date.now()){
 if(typeof code!=="string" || !/^\d{6}$/.test(code))return null;
 const step=Math.floor(now/30000);
 for(const n of [step,step-1,step+1])if(timingSafeEqual(Buffer.from(totpCode(secret,n)),Buffer.from(code)))return n;
 return null;
}
export async function requireOwner(){
 // Accept existing owner sessions during migration; new logins use a separate cookie.
 const session=await getSession(OWNER_COOKIE_NAME) || await getSession();const owner=process.env.OWNER_USER_ID;
 if(!owner || !session || session.userId!==owner)throw new ApiError("Owner access required.",403);
 const [user,stored]=await Promise.all([db.user.findUnique({where:{id:owner}}),db.authSession.findUnique({where:{sessionId:session.sessionId}})]);
 if(!user || !user.isActive || !stored?.ownerMfaAt || Date.now()-stored.ownerMfaAt.getTime()>30*60000)throw new ApiError("Sign in again with your authenticator to manage the platform.",403);
 return user;
}
