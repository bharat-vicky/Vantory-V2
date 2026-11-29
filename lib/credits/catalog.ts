export const DEFAULT_PRICES={ats:3,enhance:2,careerReview:2,interview10:10,interview20:18,interview30:25,interview45:35,reassessment:2,execution:1};
export type Service=keyof typeof DEFAULT_PRICES;
export type CreditConfig={prices:Record<Service,number>;userDaily:number;userMonthly:number;globalDaily:number;enabled:boolean;testing?:true};
export const DEFAULT_CONFIG:CreditConfig={prices:DEFAULT_PRICES,userDaily:50,userMonthly:500,globalDaily:500,enabled:false};
export function validateCreditConfig(value:unknown):CreditConfig{
 const b=value as CreditConfig;
 if(!b || typeof b.enabled!=="boolean" || !b.prices)throw new Error("Invalid credit settings.");
 for(const key of Object.keys(DEFAULT_PRICES) as Service[])if(!Number.isSafeInteger(b.prices[key]) || b.prices[key]<1 || b.prices[key]>10000)throw new Error("Prices must be whole credits between 1 and 10,000.");
 for(const limit of [b.userDaily,b.userMonthly,b.globalDaily])if(!Number.isSafeInteger(limit) || limit<1 || limit>10000000)throw new Error("Usage caps must be positive whole credits, at most 10,000,000.");
 return {enabled:b.enabled,prices:Object.fromEntries(Object.keys(DEFAULT_PRICES).map(k=>[k,b.prices[k as Service]])) as Record<Service,number>,userDaily:b.userDaily,userMonthly:b.userMonthly,globalDaily:b.globalDaily};
}
export function interviewService(duration:unknown):Service{const n=Number(duration || 20);return n<=10?"interview10":n<=20?"interview20":n<=30?"interview30":"interview45";}
