import {NextResponse} from "next/server";
import {managedAccess} from "@/lib/auth/managed";
export async function GET(){return NextResponse.json({managed:managedAccess()},{headers:{"Cache-Control":"no-store"}});}
