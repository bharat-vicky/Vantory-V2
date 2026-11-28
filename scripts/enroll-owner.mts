// Operator-only enrollment. Credentials and authenticator entry stay private.
import nextEnv from "@next/env";
import {randomBytes} from "node:crypto";
import {writeFile,access} from "node:fs/promises";
import {readPrivateLine} from "./private-terminal";
import {renderOwnerAuthenticatorQr} from "./owner-authenticator";
if(!process.stdin.isTTY || !process.stdout.isTTY)throw new Error("Owner enrollment requires a private interactive terminal.");
nextEnv.loadEnvConfig(process.cwd());
const {db}=await import("../lib/db");
const {verifyPassword,hashPassword}=await import("../lib/auth/password");
const {matchingTotpStep}=await import("../lib/auth/managed");
const resetApproved=process.argv.includes("--reset-approved-owner-password");
let wrotePrivateFile=false;
try{
 const user=await db.user.findUnique({where:{email:"bharatvicky90@gmail.com"}});
 if(!user || !user.isActive || !user.emailVerifiedAt || !user.passwordHash)throw new Error("The approved owner account must be active, verified and have a password.");
 const existing=await db.managedCredential.findUnique({where:{userId:user.id}});
 if(existing || user.role==="SUPER_ADMIN" || process.env.OWNER_USER_ID || process.env.OWNER_TOTP_SECRET)throw new Error("Owner already enrolled or configured. Use authenticator-protected recovery.");
 const output=process.env.OWNER_ENROLLMENT_OUTPUT || ".env.owner";
 if(await access(output).then(()=>true,()=>false))throw new Error("Private enrollment file already exists. Do not overwrite it; use operator recovery.");
 let replacementHash:string|undefined;
 if(resetApproved){
  console.log("Choose a private owner password with at least 12 characters (maximum 72 UTF-8 bytes). Stars show typing; Backspace corrects it. Words and spaces are allowed.");
  let password="",confirmed=false;
  for(let attempt=0;attempt<5;attempt++){
   password=await readPrivateLine("Owner password (masked): ",undefined,{masked:true});
   if(password.length<12){console.log("Too short: at least 12 characters are required. Please enter a longer password.");continue;}
   if(Buffer.byteLength(password)>72){console.log("Too long: maximum 72 UTF-8 bytes. Please choose a shorter password.");continue;}
   for(let confirmationAttempt=0;confirmationAttempt<3;confirmationAttempt++){
    const confirmation=await readPrivateLine("Type the SAME password again (masked): ",undefined,{masked:true});
    if(password===confirmation){confirmed=true;break;}
    console.log("Confirmation did not match. Re-enter the first password; it has not been changed.");
   }
   if(confirmed)break;
   console.log("Start again with a password you can type consistently.");
  }
  if(!confirmed)throw new Error("Password confirmation not completed. No changes made.");
  replacementHash=await hashPassword(password);
  if(!await verifyPassword(password,replacementHash))throw new Error("Password verification failed. No changes made.");
 }else{
  const password=await readPrivateLine("Existing Vantory owner password (hidden): ");
  if(!await verifyPassword(password,user.passwordHash))throw new Error("Owner authentication failed. No changes made.");
 }
 const alphabet="ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
 const secret=[...randomBytes(32)].map(n=>alphabet[n%32]).join("");
 const qr=await renderOwnerAuthenticatorQr(secret);
 console.log("In your authenticator choose Add account, then Scan QR code. Scan this PRIVATE QR for Vantory / vantory-owner. Maximize this window if needed. Do not copy its output into chat.");
 console.log(qr);
 let valid=false;
 for(let attempt=0;attempt<3;attempt++){
  const code=await readPrivateLine("Current six-digit authenticator code (masked): ",undefined,{masked:true});
  if(matchingTotpStep(secret,code)!==null){valid=true;break;}
  console.log("Code did not match. Check your phone clock and enter its current six-digit code.");
 }
 if(!valid)throw new Error("Authenticator check failed. No changes made.");
 await writeFile(output,`OWNER_USER_ID=${user.id}\nOWNER_TOTP_SECRET=${secret}\nMANAGED_ACCESS_ENABLED=false\n`,{flag:"wx",mode:0o600});
 wrotePrivateFile=true;
 await db.$transaction(async tx=>{
  if(replacementHash){
   await tx.user.update({where:{id:user.id},data:{passwordHash:replacementHash}});
   await tx.authToken.deleteMany({where:{userId:user.id}});
   await tx.activityLog.create({data:{userId:user.id,type:"OWNER_PASSWORD_RESET",title:"Owner password reset",detail:"Reset privately during the explicitly authorized initial owner enrollment."}});
  }
  await tx.managedCredential.create({data:{userId:user.id,loginId:"vantory-owner"}});
  await tx.authSession.updateMany({where:{userId:user.id,revokedAt:null},data:{revokedAt:new Date()}});
 });
 console.log("Owner enrolled successfully. Private configuration saved; deployment can activate managed access without viewing the setup key.");
}catch(error){
 console.error(wrotePrivateFile ? "Enrollment needs operator recovery. Private configuration was preserved; do not overwrite it." : error instanceof Error && error.constructor===Error ? error.message : "Owner enrollment failed. No private values were printed in this error.");
 process.exitCode=1;
}finally{if(process.stdin.isRaw)process.stdin.setRawMode(false);await db.$disconnect();}
