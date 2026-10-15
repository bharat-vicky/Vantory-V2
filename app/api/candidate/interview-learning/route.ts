import {NextResponse} from "next/server";
import {requireCandidate} from "@/lib/auth/authorization";
import {apiError} from "@/lib/api-error";
import {db} from "@/lib/db";
import {learningJourney} from "@/lib/interview/learning-journey";
export async function GET(){try{
 const u=await requireCandidate();
 const sessions=await db.interviewSession.findMany({where:{userId:u.id,status:"COMPLETED",assessmentVersion:"rubric.v2",learningConsentJson:{not:null}},orderBy:{updatedAt:"desc"},take:12,select:{id:true,learningConsentJson:true}});
 const selected=sessions.filter(s=>{try{return JSON.parse(s.learningConsentJson!).decision==="accepted";}catch{return false;}}).slice(0,3);
 const journeys=await Promise.all(selected.map(s=>learningJourney(u.id,s.id)));
 return NextResponse.json({success:true,journeys},{headers:{"Cache-Control":"private, no-store"}});
}catch(e){return apiError(e);}}
