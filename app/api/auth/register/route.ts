import {managedAccess} from "@/lib/auth/managed";
import { NextResponse } from "next/server";
import { AuthError } from "@/lib/auth/errors";
import { registerCandidateUser } from "@/lib/services/auth/register";
import { authRequestLimit } from "@/lib/auth/request-rate-limit";

export async function POST(request: Request) {
  try {
    if(managedAccess())return NextResponse.json({success:false,error:"Accounts are issued by your administrator."},{status:403});
    const body = await request.json();
    const limited = await authRequestLimit(request, "register", body?.email);
    if (limited) return limited;
    const user = await registerCandidateUser(body);

    return NextResponse.json({
      success: true,
      message: "Account created. Verify your email before signing in.",
      verificationRequired: user.verificationRequired,
      user,
    });
  } catch (error: unknown) {
    if (error instanceof AuthError) {
      return NextResponse.json(
        { success: false, code: error.code, error: error.message },
        { status: error.status },
      );
    }
    console.error(
      "Registration failed due to an unexpected server error.",
      error,
    );
    return NextResponse.json(
      { success: false, error: "Registration is temporarily unavailable." },
      { status: 503 },
    );
  }
}
