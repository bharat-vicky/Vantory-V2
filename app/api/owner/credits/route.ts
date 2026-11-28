import {NextResponse} from "next/server";
import {requireOwner} from "@/lib/auth/managed";
import {db} from "@/lib/db";
import {apiError,ApiError} from "@/lib/api-error";
import {creditConfig} from "@/lib/credits/meter";
import {validateCreditConfig} from "@/lib/credits/catalog";
export async function GET(){try{await requireOwner();return NextResponse.json({config:await creditConfig(),pending:await db.creditOperation.findMany({where:{status:"PENDING"},take:50,select:{id:true,userId:true,service:true,amount:true,createdAt:true}})},{headers:{"Cache-Control":"private, no-store"}});}catch(e){return apiError(e);}}
export async function POST(r:Request){try{const owner=await requireOwner();const raw=await r.text();if(raw.length>4000)throw new ApiError("Settings too large.");const body=JSON.parse(raw);
 if(body.action==="refund-pending"){
 if(typeof body.operationId!=="string" || !/^[a-f0-9]{64}$/.test(body.operationId) || typeof body.reason!=="string" || body.reason.trim().length<10 || body.reason.length>300)throw new ApiError("Select an operation and explain the verified reason for refunding it.");
 await db.$transaction(async tx=>{
 const op=await tx.creditOperation.findUnique({where:{id:body.operationId}});if(!op || op.status!=="PENDING" || Date.now()-op.createdAt.getTime()<15*60000)throw new ApiError("Only unresolved operations older than 15 minutes can be reconciled.",409);
 const changed=await tx.creditOperation.updateMany({where:{id:op.id,status:"PENDING"},data:{status:"REFUNDED",responseStatus:409,responseJson:JSON.stringify({success:false,error:"This request was reviewed and refunded by your administrator. Start a new request."})}});if(changed.count!==1)throw new ApiError("Operation changed. Refresh and retry.",409);
 await tx.creditWallet.update({where:{id:op.userId},data:{balance:{increment:op.amount}}});
 for(const id of op.counterIds)await tx.creditCounter.update({where:{id},data:{used:{decrement:op.amount}}});
 await tx.creditEntry.create({data:{id:op.id+":refund",userId:op.userId,actorId:owner.id,amount:op.amount,service:op.service,reason:body.reason}});
 await tx.activityLog.create({data:{userId:owner.id,type:"CREDIT_RECONCILED",title:"Pending service refunded",detail:JSON.stringify({operationId:op.id,reason:body.reason})}});
 });return NextResponse.json({success:true});
 }
 let config;try{config=validateCreditConfig(body);}catch(e){throw new ApiError(e instanceof Error?e.message:"Invalid settings.");}await db.$transaction(async tx=>{await tx.creditPolicy.upsert({where:{id:"platform"},create:{id:"platform",configJson:JSON.stringify(config)},update:{configJson:JSON.stringify(config)}});await tx.activityLog.create({data:{userId:owner.id,type:"CREDIT_POLICY_UPDATED",title:"Credit pricing and caps updated",detail:JSON.stringify(config)}});});return NextResponse.json({success:true,config});}catch(e){return apiError(e);}}
