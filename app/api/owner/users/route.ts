import {NextResponse} from "next/server";
import {requireOwner,normalizeLoginId} from "@/lib/auth/managed";
import {db} from "@/lib/db";
import {hashPassword} from "@/lib/auth/password";
import {ApiError,apiError} from "@/lib/api-error";
import {changeCredits} from "@/lib/credits/wallet";
export async function GET(){try{await requireOwner();const users=await db.user.findMany({take:100,orderBy:{createdAt:"desc"},select:{id:true,name:true,email:true,role:true,isActive:true}});return NextResponse.json({users},{headers:{"Cache-Control":"private, no-store"}});}catch(e){return apiError(e);}}
export async function POST(r:Request){try{
 const owner=await requireOwner();const raw=await r.text();if(raw.length>4000)throw new ApiError("Request too large.");const b=JSON.parse(raw);
 if(b.action==="credits"){if(typeof b.userId!=="string")throw new ApiError("Select a user.");return NextResponse.json({entry:await changeCredits(b.userId,b.amount,"ADMIN_ADJUSTMENT",b.reason,b.requestKey,owner.id),message:"Credit adjustment saved."});}
 if(b.action==="assign-id"){
 if(typeof b.userId!=="string" || !/^[a-f0-9]{24}$/i.test(b.userId) || b.userId===owner.id)throw new ApiError("Select another account.");
 const loginId=normalizeLoginId(b.loginId);const target=await db.user.findUnique({where:{id:b.userId}});if(!target || target.role==="SUPER_ADMIN")throw new ApiError("Account not available.",404);
 await db.$transaction(async tx=>{await tx.managedCredential.upsert({where:{userId:b.userId},create:{userId:b.userId,loginId},update:{loginId}});await tx.authSession.updateMany({where:{userId:b.userId,revokedAt:null},data:{revokedAt:new Date()}});await tx.activityLog.create({data:{userId:owner.id,type:"MANAGED_ID_ASSIGNED",title:"User ID assigned",detail:JSON.stringify({userId:b.userId,loginId})}});});return NextResponse.json({success:true,message:"User ID saved. The existing password is unchanged. Use Reset password to change it."});
 }
 if(b.action==="suspend" || b.action==="reactivate" || b.action==="reset-password"){
 if(typeof b.userId!=="string" || !/^[a-f0-9]{24}$/i.test(b.userId) || b.userId===owner.id)throw new ApiError("Select another user account.");
 const target=await db.user.findUnique({where:{id:b.userId}});if(!target || target.role==="SUPER_ADMIN")throw new ApiError("Managed user not found.",404);
 let data:{isActive?:boolean;passwordHash?:string}={};
 if(b.action==="suspend")data={isActive:false};
 else if(b.action==="reactivate")data={isActive:true};
 else {if(typeof b.password!=="string" || b.password.length<12 || Buffer.byteLength(b.password)>72)throw new ApiError("Use a password of at least 12 characters, maximum 72 bytes.");data={passwordHash:await hashPassword(b.password)};}
 await db.$transaction(async tx=>{await tx.user.update({where:{id:b.userId},data});await tx.authSession.updateMany({where:{userId:b.userId,revokedAt:null},data:{revokedAt:new Date()}});await tx.activityLog.create({data:{userId:owner.id,type:"ADMIN_ACCOUNT_CHANGED",title:"Managed account updated",detail:JSON.stringify({userId:b.userId,action:b.action})}});});
 return NextResponse.json({success:true,message:b.action==="reset-password"?"Password reset saved. Previous sessions were revoked.":b.action==="suspend"?"Account suspended. Previous sessions were revoked.":"Account reactivated."});
 }
 if(b.action!==undefined)throw new ApiError("Unsupported account action.");
 const loginId=normalizeLoginId(b.loginId);
 if(!["CANDIDATE","COMPANY_ADMIN","INSTITUTE_ADMIN"].includes(b.role) || typeof b.name!=="string" || b.name.trim().length<2 || b.name.length>150 || typeof b.password!=="string" || b.password.length<12 || Buffer.byteLength(b.password)>72)throw new ApiError("Supply a name, supported role and password of at least 12 characters (maximum 72 bytes).");
 const passwordHash=await hashPassword(b.password);
 const user=await db.$transaction(async tx=>{
 const u=await tx.user.create({data:{name:b.name.trim(),email:loginId+"@managed.vantory.invalid",emailVerifiedAt:new Date(),passwordHash,role:b.role}});
 await tx.managedCredential.create({data:{userId:u.id,loginId}});
 if(b.role==="CANDIDATE")await tx.profile.create({data:{userId:u.id}});
 if(b.role==="COMPANY_ADMIN")await tx.companyProfile.create({data:{userId:u.id,companyName:u.name}});
 if(b.role==="INSTITUTE_ADMIN"){const institute=await tx.institute.create({data:{name:u.name}});await tx.user.update({where:{id:u.id},data:{instituteId:institute.id}});}
 await tx.activityLog.create({data:{userId:owner.id,type:"ADMIN_USER_CREATED",title:"Managed account created",detail:JSON.stringify({userId:u.id,role:u.role,loginId})}});
 return {id:u.id,name:u.name,role:u.role,loginId};});
 return NextResponse.json({user,message:"User account created. Share the user ID and password securely."},{status:201});
}catch(e){if(e && typeof e==="object" && "code" in e && e.code==="P2002")return apiError(new ApiError("This user ID is already in use. Choose another user ID.",409));if(e instanceof SyntaxError)return apiError(new ApiError("Invalid request body."));return apiError(e);}}
