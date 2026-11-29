import {NextResponse} from "next/server";
import {cookies} from "next/headers";
import {db} from "@/lib/db";
import {verifyPassword} from "@/lib/auth/password";
import {setSessionCookie,OWNER_COOKIE_NAME} from "@/lib/auth/session";
import {verifyToken} from "@/lib/auth/jwt";
import {matchingTotpStep} from "@/lib/auth/managed";
import {authRequestLimit} from "@/lib/auth/request-rate-limit";
import {ApiError,apiError} from "@/lib/api-error";
export async function POST(r:Request){try{
 const raw=await r.text();if(raw.length>2000)throw new ApiError("Invalid login.");const b=JSON.parse(raw);
 const limited=await authRequestLimit(r,"owner-login",String(b.loginId||""));if(limited)return limited;
 const owner=process.env.OWNER_USER_ID,secret=process.env.OWNER_TOTP_SECRET;
 if(!owner || !secret)throw new ApiError("Owner enrollment is not complete.",503);
 const u=await db.user.findUnique({where:{id:owner}});const credential=await db.managedCredential.findUnique({where:{userId:owner}});
 if(!u || !u.isActive || !credential || b.loginId!==credential.loginId || typeof b.password!=="string" || !u.passwordHash || !await verifyPassword(b.password,u.passwordHash))throw new ApiError("Invalid owner credentials or authenticator code.",401);
 const step=matchingTotpStep(secret,b.code);if(step===null)throw new ApiError("Invalid owner credentials or authenticator code.",401);
 // A unique document for each owner/time step prevents concurrent replay.
 try{await db.ownerTotpStep.create({data:{id:owner+":"+step,step:BigInt(step)}});}catch{throw new ApiError("This authenticator code was already used. Wait for the next code.",401);}
 await setSessionCookie({userId:u.id,role:u.role,email:u.email},OWNER_COOKIE_NAME);const cookie=(await cookies()).get(OWNER_COOKIE_NAME);const session=cookie && await verifyToken(cookie.value);
 if(!session)throw new ApiError("Could not establish owner session.",503);
 await db.authSession.update({where:{sessionId:session.sessionId},data:{ownerMfaAt:new Date()}});
 return NextResponse.json({success:true});
}catch(e){return apiError(e);}}
