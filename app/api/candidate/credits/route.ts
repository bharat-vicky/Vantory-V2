import {creditWindows} from "@/lib/credits/allowance";
import {creditConfig} from "@/lib/credits/meter";
import {managedAccess} from "@/lib/auth/managed";
import {NextResponse} from "next/server";
import {requireCandidate} from "@/lib/auth/authorization";
import {apiError} from "@/lib/api-error";
import {db} from "@/lib/db";
export async function GET(){try{const u=await requireCandidate();const [wallet,entries]=await Promise.all([db.creditWallet.findUnique({where:{id:u.id}}),db.creditEntry.findMany({where:{userId:u.id},orderBy:{createdAt:"desc"},take:50})]);const config=await creditConfig(u.id);const windows=creditWindows(u.id,config);const counters=await db.creditCounter.findMany({where:{id:{in:windows.map(w=>w.id)}}});const usage=windows.map(w=>{const used=counters.find(c=>c.id===w.id)?.used || 0;return {...w,used,remaining:Math.max(0,w.limit-used)};});return NextResponse.json({managed:managedAccess(),config,usage,balance:wallet?.balance || 0,entries},{headers:{"Cache-Control":"private, no-store"}});}catch(e){return apiError(e);}}
