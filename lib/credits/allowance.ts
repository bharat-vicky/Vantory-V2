import type {CreditConfig} from "./catalog";
export function creditWindows(userId:string,config:CreditConfig,now=new Date()){
 const day=now.toISOString().slice(0,10),month=day.slice(0,7);
 const dailyReset=new Date(Date.UTC(now.getUTCFullYear(),now.getUTCMonth(),now.getUTCDate()+1)).toISOString();
 const monthlyReset=new Date(Date.UTC(now.getUTCFullYear(),now.getUTCMonth()+1,1)).toISOString();
 return [
  {id:`user:${userId}:day:${day}`,scope:"userDaily",label:"Your daily",limit:config.userDaily,resetsAt:dailyReset},
  {id:`user:${userId}:month:${month}`,scope:"userMonthly",label:"Your monthly",limit:config.userMonthly,resetsAt:monthlyReset},
  config.testing
   ? {id:`testing:${userId}:day:${day}`,scope:"testDaily",label:"Your testing daily",limit:config.globalDaily,resetsAt:dailyReset}
   : {id:`global:day:${day}`,scope:"globalDaily",label:"The platform daily",limit:config.globalDaily,resetsAt:dailyReset},
 ];
}
export function testingCreditConfig(base:CreditConfig,value:unknown):CreditConfig{
 const limits=value as {testing?:unknown;userDaily?:number;userMonthly?:number;testDaily?:number};
 if(!limits || limits.testing!==true || ![limits.userDaily,limits.userMonthly,limits.testDaily].every(n=>typeof n==="number" && Number.isSafeInteger(n) && n>0 && n<=10000000))throw new Error("Invalid testing credit allowance.");
 return {...base,userDaily:limits.userDaily!,userMonthly:limits.userMonthly!,globalDaily:limits.testDaily!,testing:true};
}
export type CreditAllowance={scope:string;label:string;limit:number;used:number;remaining:number;resetsAt:string};
export function allowanceError(cap:Pick<CreditAllowance,"label"|"limit"|"resetsAt">,price:number,remaining?:number){
 return `${cap.label} spending cap is ${cap.limit} credits${remaining===undefined?"":`; ${remaining} remain in this allowance`}. This service needs ${price} credits. The allowance resets at ${cap.resetsAt.slice(0,16).replace("T"," ")} UTC. Wallet balance is separate. No credits were charged. Contact your administrator if you need a higher cap.`;
}
