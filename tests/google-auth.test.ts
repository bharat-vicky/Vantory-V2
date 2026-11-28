import test from "node:test";
import assert from "node:assert/strict";
import { NextRequest } from "next/server";
import { GET as startGoogleAuth } from "../app/api/auth/google/route";
import { parseVerifiedGoogleProfile } from "../lib/auth/google-profile";
import {
  decodeGoogleAuthContext,
  encodeGoogleAuthContext,
  getGoogleRedirectUri,
  googleRoleMatchesPortal,
} from "../lib/auth/google-oauth";

test("Google callback URI can be explicitly pinned per environment", () => {
  assert.strictEqual(
    getGoogleRedirectUri(
      "https://vantory.example.com/api/auth/google/callback",
      "http://localhost:3000",
      "http://localhost:3000",
    ),
    "https://vantory.example.com/api/auth/google/callback",
  );

  assert.throws(
    () =>
      getGoogleRedirectUri(
        "http://vantory.example.com/api/auth/google/callback",
        undefined,
        "http://localhost:3000",
      ),
    /HTTPS callback URL/,
  );
});

test("Google profile parser requires a verified, valid email", () => {
  assert.deepStrictEqual(
    parseVerifiedGoogleProfile({
      sub: "google-user-1",
      email: "  CANDIDATE@EXAMPLE.COM ",
      email_verified: true,
      name: "Candidate Example",
    }),
    {
      subject: "google-user-1",
      email: "candidate@example.com",
      name: "Candidate Example",
    },
  );

  assert.strictEqual(
    parseVerifiedGoogleProfile({
      sub: "google-user-2",
      email: "candidate@example.com",
      email_verified: false,
      name: "Candidate Example",
    }),
    null,
  );
  assert.strictEqual(
    parseVerifiedGoogleProfile({
      sub: "google-user-3",
      email: "not-an-email",
      email_verified: true,
    }),
    null,
  );
});

test("Google OAuth context preserves role and validates organization signup", () => {
  const encoded = encodeGoogleAuthContext({
    state: "state-123",
    role: "COMPANY_ADMIN",
    mode: "signup",
    organizationName: "Acme Corporation",
  });

  assert.deepStrictEqual(decodeGoogleAuthContext(encoded), {
    state: "state-123",
    role: "COMPANY_ADMIN",
    mode: "signup",
    organizationName: "Acme Corporation",
  });
  assert.strictEqual(
    decodeGoogleAuthContext(
      Buffer.from(
        JSON.stringify({
          state: "state-123",
          role: "INSTITUTE_ADMIN",
          mode: "signup",
        }),
      ).toString("base64url"),
    ),
    null,
  );
});

test("Google account access is restricted to the selected portal", () => {
  assert.strictEqual(googleRoleMatchesPortal("CANDIDATE", "CANDIDATE"), true);
  assert.strictEqual(
    googleRoleMatchesPortal("CANDIDATE", "COMPANY_ADMIN"),
    false,
  );
  assert.strictEqual(
    googleRoleMatchesPortal("SUPER_ADMIN", "COMPANY_ADMIN"),
    true,
  );
  assert.strictEqual(
    googleRoleMatchesPortal("SUPER_ADMIN", "INSTITUTE_ADMIN"),
    true,
  );
});

test("Google configuration errors preserve the selected role and mode", async () => {
  const previousClientId = process.env.GOOGLE_CLIENT_ID;
  const previousClientSecret = process.env.GOOGLE_CLIENT_SECRET;
  delete process.env.GOOGLE_CLIENT_ID;
  delete process.env.GOOGLE_CLIENT_SECRET;

  try {
    const response = await startGoogleAuth(
      new NextRequest(
        "http://localhost:3000/api/auth/google?role=INSTITUTE_ADMIN&mode=signup&organizationName=North%20Institute",
      ),
    );
    const destination = new URL(response.headers.get("location") || "");

    assert.strictEqual(destination.pathname, "/register");
    assert.strictEqual(destination.searchParams.get("role"), "institute");
    assert.strictEqual(
      destination.searchParams.get("error"),
      "google_unavailable",
    );
  } finally {
    if (previousClientId === undefined) delete process.env.GOOGLE_CLIENT_ID;
    else process.env.GOOGLE_CLIENT_ID = previousClientId;
    if (previousClientSecret === undefined)
      delete process.env.GOOGLE_CLIENT_SECRET;
    else process.env.GOOGLE_CLIENT_SECRET = previousClientSecret;
  }
});

test("Google auth start creates a state-bound authorization redirect", async () => {
  const previousClientId = process.env.GOOGLE_CLIENT_ID;
  const previousClientSecret = process.env.GOOGLE_CLIENT_SECRET;
  const previousAppUrl = process.env.NEXT_PUBLIC_APP_URL;
  const previousRedirectUri = process.env.GOOGLE_REDIRECT_URI;

  process.env.GOOGLE_CLIENT_ID = "test-google-client-id";
  process.env.GOOGLE_CLIENT_SECRET = "test-google-client-secret";
  process.env.NEXT_PUBLIC_APP_URL = "http://localhost:3000";
  delete process.env.GOOGLE_REDIRECT_URI;

  try {
    const response = await startGoogleAuth(
      new NextRequest(
        "http://localhost:3000/api/auth/google?role=COMPANY_ADMIN&mode=signup&organizationName=Acme%20Corporation",
      ),
    );
    const redirectUrl = new URL(response.headers.get("location") || "");
    const stateCookie = response.cookies.get("vantory_google_oauth_state");
    const contextCookie = response.cookies.get("vantory_google_oauth_context");

    assert.strictEqual(response.status, 307);
    assert.strictEqual(redirectUrl.origin, "https://accounts.google.com");
    assert.strictEqual(
      redirectUrl.searchParams.get("client_id"),
      "test-google-client-id",
    );
    assert.strictEqual(
      redirectUrl.searchParams.get("redirect_uri"),
      "http://localhost:3000/api/auth/google/callback",
    );
    assert.ok(redirectUrl.searchParams.get("state"));
    assert.strictEqual(
      redirectUrl.searchParams.get("state"),
      stateCookie?.value,
    );
    assert.strictEqual(stateCookie?.httpOnly, true);
    assert.strictEqual(stateCookie?.sameSite, "lax");
    assert.strictEqual(contextCookie?.httpOnly, true);
    assert.deepStrictEqual(decodeGoogleAuthContext(contextCookie?.value), {
      state: stateCookie?.value,
      role: "COMPANY_ADMIN",
      mode: "signup",
      organizationName: "Acme Corporation",
    });
  } finally {
    if (previousClientId === undefined) delete process.env.GOOGLE_CLIENT_ID;
    else process.env.GOOGLE_CLIENT_ID = previousClientId;
    if (previousClientSecret === undefined)
      delete process.env.GOOGLE_CLIENT_SECRET;
    else process.env.GOOGLE_CLIENT_SECRET = previousClientSecret;
    if (previousAppUrl === undefined) delete process.env.NEXT_PUBLIC_APP_URL;
    else process.env.NEXT_PUBLIC_APP_URL = previousAppUrl;
    if (previousRedirectUri === undefined)
      delete process.env.GOOGLE_REDIRECT_URI;
    else process.env.GOOGLE_REDIRECT_URI = previousRedirectUri;
  }
});


test("Public sign-in repairs copied localhost callback and app URL without allowing foreign callbacks",()=>{
 const site="https://vantory-v2.vercel.app";
 assert.equal(getGoogleRedirectUri("http://localhost:3000/api/auth/google/callback","http://localhost:3000",site),site+"/api/auth/google/callback");
 assert.equal(getGoogleRedirectUri(undefined,"http://localhost:3000",site),site+"/api/auth/google/callback");
 for(const bad of ["https://evil.example/api/auth/google/callback","https://user:pass@vantory-v2.vercel.app/api/auth/google/callback","ftp://localhost/api/auth/google/callback"])assert.throws(()=>getGoogleRedirectUri(bad,site,site));
});
test("Authentication email links cannot fall back to localhost on a deployed production app",async()=>{
 const {getAuthAppOrigin}=await import("../lib/auth/app-origin");
 const keys=["NODE_ENV","NEXT_PUBLIC_APP_URL","VERCEL_ENV","VERCEL_PROJECT_PRODUCTION_URL","VERCEL_URL"];
 const values=keys.map(k=>process.env[k]);
 try{
 (process.env as Record<string,string|undefined>).NODE_ENV="production";process.env.NEXT_PUBLIC_APP_URL="http://localhost:3000";process.env.VERCEL_ENV="production";process.env.VERCEL_PROJECT_PRODUCTION_URL="vantory-v2.vercel.app";
 assert.equal(getAuthAppOrigin(),"https://vantory-v2.vercel.app");
 assert.equal(getAuthAppOrigin("https://vantory-v2.vercel.app"),"https://vantory-v2.vercel.app");
 delete process.env.VERCEL_PROJECT_PRODUCTION_URL;delete process.env.VERCEL_URL;
 assert.throws(()=>getAuthAppOrigin(),/public HTTPS/);
 process.env.NEXT_PUBLIC_APP_URL="https://vantory.example";assert.equal(getAuthAppOrigin(),"https://vantory.example");
 process.env.NEXT_PUBLIC_APP_URL="https://user:password@vantory.example";assert.throws(()=>getAuthAppOrigin());
 }finally{keys.forEach((k,i)=>{if(values[i]===undefined)delete process.env[k];else process.env[k]=values[i];});}
});
test("Public Google authorization uses a public callback despite stale development environment values",async()=>{
 const keys=["GOOGLE_CLIENT_ID","GOOGLE_CLIENT_SECRET","GOOGLE_REDIRECT_URI","NEXT_PUBLIC_APP_URL"];const values=keys.map(k=>process.env[k]);
 try{process.env.GOOGLE_CLIENT_ID="fixture";process.env.GOOGLE_CLIENT_SECRET="fixture";process.env.GOOGLE_REDIRECT_URI="http://localhost:3000/api/auth/google/callback";process.env.NEXT_PUBLIC_APP_URL="http://localhost:3000";
 const response=await startGoogleAuth(new NextRequest("https://vantory-v2.vercel.app/api/auth/google?role=CANDIDATE&mode=signup"));
 const url=new URL(response.headers.get("location")!);assert.equal(url.origin,"https://accounts.google.com");assert.equal(url.searchParams.get("redirect_uri"),"https://vantory-v2.vercel.app/api/auth/google/callback");assert.ok(response.cookies.get("vantory_google_oauth_state"));
 }finally{keys.forEach((k,i)=>{if(values[i]===undefined)delete process.env[k];else process.env[k]=values[i];});}
});

test("Server-side authentication origin overrides the legacy public variable",async()=>{
 const {getAuthAppOrigin}=await import("../lib/auth/app-origin");const old=process.env.AUTH_APP_URL;
 try{process.env.AUTH_APP_URL="https://vantory-v2.vercel.app";assert.equal(getAuthAppOrigin("https://vantory-v2.vercel.app"),"https://vantory-v2.vercel.app");}finally{if(old===undefined)delete process.env.AUTH_APP_URL;else process.env.AUTH_APP_URL=old;}
});


test("Production Google callback signup creates each role and uses the public dashboard",async()=>{
 const {createRequire}=await import("node:module");const require=createRequire(import.meta.url);
 const {db}=await import("../lib/db");const {stubMethod}=await import("./fixtures");const {GET:callback}=await import("../app/api/auth/google/callback/route");
 const keys=["AUTH_APP_URL","GOOGLE_CLIENT_ID","GOOGLE_CLIENT_SECRET","GOOGLE_REDIRECT_URI"];const values=keys.map(k=>process.env[k]);const originalFetch=globalThis.fetch;
 process.env.AUTH_APP_URL="https://vantory-v2.vercel.app";process.env.GOOGLE_CLIENT_ID="fixture";process.env.GOOGLE_CLIENT_SECRET="fixture";process.env.GOOGLE_REDIRECT_URI="http://localhost:3000/api/auth/google/callback";
 try{for(const role of ["CANDIDATE","COMPANY_ADMIN","INSTITUTE_ADMIN"] as const){
 const cookiesWritten:Array<{name:string;options:any}>=[];let createdRole="",profileCreated=false,companyCreated=false,instituteCreated=false;
 const context=encodeGoogleAuthContext({state:"fixture-state",role,mode:"signup",organizationName:role==="CANDIDATE"?null:"Synthetic organization"});
 const restores=[stubMethod(require("next/headers"),"cookies",async()=>({get:(name:string)=>({value:name==="vantory_google_oauth_state"?"fixture-state":context}),set:(name:string,_value:string,options:any)=>cookiesWritten.push({name,options})})),
 stubMethod(db.user,"findUnique",async()=>null),stubMethod(db,"$transaction",async(fn:any)=>fn({user:{create:async({data}:any)=>{createdRole=data.role;return {id:"111111111111111111111111",...data};},update:async()=>({})},profile:{create:async()=>{profileCreated=true;}},companyProfile:{create:async()=>{companyCreated=true;}},institute:{create:async()=>{instituteCreated=true;return {id:"222222222222222222222222"};}},activityLog:{create:async()=>({})}})),stubMethod(db.authSession,"deleteMany",async()=>({count:0})),stubMethod(db.authSession,"create",async()=>({}))];
 globalThis.fetch=async(url,init)=>{if(String(url).includes("/token")){assert.equal(new URLSearchParams(String(init?.body)).get("redirect_uri"),"https://vantory-v2.vercel.app/api/auth/google/callback");return new Response(JSON.stringify({access_token:"fixture-token"}));}return new Response(JSON.stringify({sub:"fixture",email:"fixture@example.test",email_verified:true,name:"Synthetic QA"}));};
 try{const res=await callback(new NextRequest("https://vantory-v2.vercel.app/api/auth/google/callback?state=fixture-state&code=fixture-code"));assert.equal(new URL(res.headers.get("location")!).origin,"https://vantory-v2.vercel.app");assert.equal(new URL(res.headers.get("location")!).pathname,role==="CANDIDATE"?"/dashboard":role==="COMPANY_ADMIN"?"/company/dashboard":"/institute/dashboard");assert.equal(createdRole,role);assert.equal(profileCreated,role==="CANDIDATE");assert.equal(companyCreated,role==="COMPANY_ADMIN");assert.equal(instituteCreated,role==="INSTITUTE_ADMIN");assert.ok(cookiesWritten.some(c=>c.name==="vantory_session" && c.options.httpOnly));assert.ok(cookiesWritten.filter(c=>c.name!=="vantory_session").every(c=>c.options.path==="/api/auth/google/callback" && c.options.maxAge===0));}finally{restores.reverse().forEach(r=>r());}
 }}finally{globalThis.fetch=originalFetch;keys.forEach((k,i)=>{if(values[i]===undefined)delete process.env[k];else process.env[k]=values[i];});}
});
