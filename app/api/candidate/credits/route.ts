import {creditConfig} from "@/lib/credits/meter";
import {managedAccess} from "@/lib/auth/managed";
import {NextResponse} from "next/server";
import {requireCandidate} from "@/lib/auth/authorization";
import {apiError} from "@/lib/api-error";
import {db} from "@/lib/db";
export async function GET(){try{const u=await requireCandidate();const [wallet,entries]=await Promise.all([db.creditWallet.findUnique({where:{id:u.id}}),db.creditEntry.findMany({where:{userId:u.id},orderBy:{createdAt:"desc"},take:50})]);return NextResponse.json({managed:managedAccess(),config:await creditConfig(),balance:wallet?.balance || 0,entries},{headers:{"Cache-Control":"private, no-store"}});}catch(e){return apiError(e);}}
