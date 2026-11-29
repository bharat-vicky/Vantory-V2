import {createHash} from "node:crypto";
import {db} from "@/lib/db";
import {ApiError,apiError} from "@/lib/api-error";
import {requireCandidate} from "@/lib/auth/authorization";
import {managedAccess} from "@/lib/auth/managed";
import {DEFAULT_CONFIG,validateCreditConfig,type Service} from "./catalog";
import {creditWindows,allowanceError,testingCreditConfig} from "./allowance";
export async function creditConfig(userId?:string){const p=await db.creditPolicy.findUnique({where:{id:"platform"}});const base=p?validateCreditConfig(JSON.parse(p.configJson)):DEFAULT_CONFIG;if(!userId)return base;const override=await db.creditPolicy.findUnique({where:{id:"user:"+userId}});return override?testingCreditConfig(base,JSON.parse(override.configJson)):base;}
async function transaction<T>(fn:Parameters<typeof db.$transaction>[0]):Promise<T>{
 for(let attempt=0;;attempt++){try{return await db.$transaction(fn) as T;}catch(e){if(attempt>=3 || !(e && typeof e==="object" && "code" in e && e.code==="P2034"))throw e;}}
}
export function meteredRoute<C>(handler:(r:Request,c:C)=>Promise<Response>,serviceFor:(r:Request)=>Promise<Service|null>){
 return async(r:Request,c?:C):Promise<Response>=>{try{
 if(!managedAccess())return handler(r,c as C);
 const user=await requireCandidate();const service=await serviceFor(r.clone());if(!service)return handler(r,c as C);
 const config=await creditConfig(user.id);if(!config.enabled)throw new ApiError("Paid services are paused by the administrator.",503);
 const key=r.headers.get("Idempotency-Key");if(!key || !/^[\w-]{16,80}$/.test(key))throw new ApiError("Review the service credit cost before submitting.",428);
 const amount=config.prices[service];if(r.headers.get("X-Credit-Price")!==String(amount))throw new ApiError("The credit price changed. Review the current price and submit again.",409);
 const raw=await r.clone().arrayBuffer();if(raw.byteLength>12*1024*1024)throw new ApiError("Request too large.",413);
 let canonical:Buffer|string=Buffer.from(raw);
 if(r.headers.get("content-type")?.includes("multipart/form-data")) {
 const form=await r.clone().formData();const parts=[];
 for(const [key,value] of form.entries())parts.push([key,typeof value==="string"?value:{name:value.name,type:value.type,size:value.size,digest:createHash("sha256").update(Buffer.from(await value.arrayBuffer())).digest("hex")}]);
 canonical=JSON.stringify(parts.sort((a,b)=>String(a[0]).localeCompare(String(b[0]))));
 }
 const inputHash=createHash("sha256").update(new URL(r.url).pathname).update(canonical).digest("hex");
 const id=createHash("sha256").update(user.id+":"+key).digest("hex");
 const prior=await db.creditOperation.findUnique({where:{id}});
 if(prior){if(prior.inputHash!==inputHash || prior.service!==service)throw new ApiError("Request ID was used for different input.",409);if(prior.responseJson && prior.responseStatus)return new Response(prior.responseJson,{status:prior.responseStatus,headers:{"Content-Type":"application/json","Cache-Control":"private, no-store","X-Credit-Replayed":"true"}});throw new ApiError("This request is processing or needs administrator review. Do not submit it again with another ID.",409);}
 const caps=creditWindows(user.id,config);
 await transaction(async tx=>{
  await tx.creditOperation.create({data:{id,userId:user.id,service,inputHash,amount,status:"PENDING",counterIds:caps.map(c=>c.id)}});
  const charged=await tx.creditWallet.updateMany({where:{id:user.id,balance:{gte:amount}},data:{balance:{decrement:amount}}});if(charged.count!==1)throw new ApiError("You do not have enough credits for this service.",402);
  for(const cap of caps){await tx.creditCounter.upsert({where:{id:cap.id},create:{id:cap.id,used:0},update:{}});const won=await tx.creditCounter.updateMany({where:{id:cap.id,used:{lte:cap.limit-amount}},data:{used:{increment:amount}}});if(won.count!==1)throw new ApiError(allowanceError(cap,amount),429,"CREDIT_CAP_"+cap.scope.toUpperCase());}
  await tx.creditEntry.create({data:{id:id+":debit",userId:user.id,amount:-amount,service,reason:"Service credit reservation"}});
 });
 let response:Response;try{response=await handler(r,c as C);}catch(e){response=apiError(e);}
 const responseJson=await response.clone().text();
 if(responseJson.length>3000000)throw new ApiError("Result needs administrator review before credits can be reconciled.",503);
 await transaction(async tx=>{
  const changed=await tx.creditOperation.updateMany({where:{id,status:"PENDING"},data:{status:response.ok?"COMPLETED":"REFUNDED",responseJson,responseStatus:response.status}});if(changed.count!==1)throw new ApiError("Credit settlement changed. Contact your administrator.",409);
  if(response.ok && service.startsWith("interview")){
    const body=JSON.parse(responseJson);if(typeof body.sessionId!=="string")throw new ApiError("Interview booking needs review.",503);
    await tx.interviewSession.update({where:{id:body.sessionId,userId:user.id},data:{creditBookingId:id}});
  }
  if(!response.ok){await tx.creditWallet.update({where:{id:user.id},data:{balance:{increment:amount}}});for(const cap of caps)await tx.creditCounter.update({where:{id:cap.id},data:{used:{decrement:amount}}});await tx.creditEntry.create({data:{id:id+":refund",userId:user.id,amount,service,reason:"Service request failed; credits returned"}});}
 });
 response.headers.set("X-Credits-Charged",response.ok?String(amount):"0");return response;
 }catch(e){return apiError(e);}};
}
