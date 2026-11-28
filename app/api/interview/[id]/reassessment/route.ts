import {meteredRoute} from "@/lib/credits/meter";
import {NextResponse} from "next/server";
import {requireCandidate} from "@/lib/auth/authorization";
import {apiError,ApiError} from "@/lib/api-error";
import {reassessLearning} from "@/lib/interview/learning-journey";
export const maxDuration=60;
async function unmeteredPOST(r:Request,{params}:{params:Promise<{id:string}>}){try{const u=await requireCandidate();const raw=await r.text();if(raw.length>18000)throw new ApiError("Answer is too large.",413);let b;try{b=JSON.parse(raw);}catch{throw new ApiError("Invalid answer.");}if(!b || typeof b!=="object" || Array.isArray(b))throw new ApiError("Invalid answer.");return NextResponse.json({success:true,result:await reassessLearning(u.id,(await params).id,b)},{headers:{"Cache-Control":"private, no-store"}});}catch(e){return apiError(e);}}

const chargedPOST=meteredRoute(unmeteredPOST,async ()=>"reassessment");
export async function POST(r:Request,c:{params:Promise<{id:string}>}){return chargedPOST(r,c);}
