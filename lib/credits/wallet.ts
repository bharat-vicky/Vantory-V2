import {createHash} from "node:crypto";
import {db} from "@/lib/db";
import {ApiError} from "@/lib/api-error";
export function creditAmount(value:unknown){if(typeof value!=="number" || !Number.isSafeInteger(value) || value===0 || Math.abs(value)>1000000)throw new ApiError("Use a whole credit amount between -1,000,000 and 1,000,000, excluding zero.");return value;}
export async function changeCredits(userId:string,amount:number,service:string,reason:string,key:string,actorId?:string){
 creditAmount(amount);if(typeof userId!=="string" || !/^[a-f0-9]{24}$/i.test(userId) || typeof reason!=="string" || !reason.trim() || reason.length>300 || typeof key!=="string" || !/^[\w-]{16,80}$/.test(key))throw new ApiError("A user, reason and unique request ID are required.");
 const id=createHash("sha256").update(userId+":"+key).digest("hex");
 return db.$transaction(async tx=>{
  const previous=await tx.creditEntry.findUnique({where:{id}});
  if(previous){if(previous.amount!==amount || previous.service!==service || previous.reason!==reason || previous.actorId!==(actorId || null))throw new ApiError("Request ID was already used for a different credit transaction.",409);return previous;}
  const exists=await tx.user.findUnique({where:{id:userId},select:{id:true}});if(!exists)throw new ApiError("User not found.",404);
  if(amount>0)await tx.creditWallet.upsert({where:{id:userId},create:{id:userId,balance:amount},update:{balance:{increment:amount}}});
  else {const changed=await tx.creditWallet.updateMany({where:{id:userId,balance:{gte:-amount}},data:{balance:{increment:amount}}});if(changed.count!==1)throw new ApiError("Insufficient credits.",402);}
  return tx.creditEntry.create({data:{id,userId,amount,service,reason,actorId:actorId || null}});
 });
}
