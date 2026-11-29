import { cache } from "react";
import { getSession } from "./session";
import { db } from "@/lib/db";
import {ApiError} from "@/lib/api-error";

export interface SafeUser {
  id: string;
  name: string;
  email: string;
  role: string;
  createdAt: Date;
  profile?: {
    id: string;
    headline: string | null;
    avatarUrl: string | null;
    completionScore: number;
  } | null;
}

/**
 * Returns the currently authenticated user with initialized profile metrics, or null.
 * Wrapped in React.cache() to deduplicate queries within the same request lifecycle.
 */
export const getCurrentUser = cache(async (): Promise<SafeUser | null> => {
  const session = await getSession();
  if (!session) return null;

  const user = await db.user.findUnique({
    where: { id: session.userId },
    select: {
      id: true,
      name: true,
      email: true,
      role: true,
      isActive: true,
      emailVerifiedAt: true,
      createdAt: true,
      profile: {
        select: {
          id: true,
          headline: true,
          avatarUrl: true,
          completionScore: true,
        },
      },
    },
  });

  if (
    !user ||
    user.isActive === false ||
    (!user.emailVerifiedAt && process.env.MANAGED_ACCESS_ENABLED!=="true") ||
    user.role !== session.role
  ) {
    return null;
  }
  if(process.env.MANAGED_ACCESS_ENABLED==="true") {
    const credential=await db.managedCredential.findUnique({where:{userId:user.id}});
    if(!credential)return null;
    if(user.role==="SUPER_ADMIN" || user.id===process.env.OWNER_USER_ID) {
      const stored=await db.authSession.findUnique({where:{sessionId:session.sessionId}});
      if(user.id!==process.env.OWNER_USER_ID || !stored?.ownerMfaAt)return null;
    }
  }
  const {
    isActive: _isActive,
    emailVerifiedAt: _emailVerifiedAt,
    ...safeUser
  } = user;
  return safeUser;
});

/**
 * Ensures user is authenticated; throws Error or redirects if unauthenticated.
 */
export async function requireUser(): Promise<SafeUser> {
  const user = await getCurrentUser();
  if (!user) {
    throw new Error("Unauthorized access. Please sign in.");
  }
  return user;
}

/**
 * Ensures user is an authenticated Candidate.
 */
export async function requireCandidate(): Promise<SafeUser> {
  const user = await requireUser();
  if(process.env.MANAGED_ACCESS_ENABLED==="true" && (user.role==="SUPER_ADMIN" || user.id===process.env.OWNER_USER_ID))throw new ApiError("You are signed in as the owner. Sign in with the candidate user ID to use this service.",403,"OWNER_SESSION");
  if (!["CANDIDATE", "INSTITUTE_STUDENT"].includes(user.role)) {
    throw new Error("Forbidden. Candidate access required.");
  }
  return user;
}

/**
 * Ensures user is an authenticated Institute Administrator.
 */
export async function requireInstituteAdmin(): Promise<SafeUser> {
  const user = await requireUser();
  if(process.env.MANAGED_ACCESS_ENABLED==="true" && (user.role==="SUPER_ADMIN" || user.id===process.env.OWNER_USER_ID))throw new Error("Forbidden. Use the owner panel.");
  if (user.role !== "INSTITUTE_ADMIN" && user.role !== "SUPER_ADMIN") {
    throw new Error("Forbidden. Institute Administrator access required.");
  }
  return user;
}

/**
 * Checks if a given role matches required role expectations.
 */
export function hasRole(userRole: string, allowedRoles: string[]): boolean {
  return allowedRoles.includes(userRole);
}
