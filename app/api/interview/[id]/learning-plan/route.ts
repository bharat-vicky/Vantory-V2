import {NextResponse} from "next/server";
import {requireCandidate} from "@/lib/auth/authorization";
import {apiError,ApiError} from "@/lib/api-error";
import {learningJourney,decideLearning} from "@/lib/interview/learning-journey";
export async function GET(_:Request,{params}:{params:Promise<{id:string}>}){try{const u=await requireCandidate();return NextResponse.json({success:true,journey:await learningJourney(u.id,(await params).id)},{headers:{"Cache-Control":"private, no-store"}});}catch(e){return apiError(e);}}
export async function POST(r:Request,{params}:{params:Promise<{id:string}>}){try{const u=await requireCandidate();const raw=await r.text();if(raw.length>200)throw new ApiError("Choice is too large.",413);let b;try{b=JSON.parse(raw);}catch{throw new ApiError("Invalid choice.");}return NextResponse.json({success:true,journey:await decideLearning(u.id,(await params).id,b?.accept)},{headers:{"Cache-Control":"private, no-store"}});}catch(e){return apiError(e);}}
