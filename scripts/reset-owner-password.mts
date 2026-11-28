// One-time, operator-only recovery before initial owner authenticator enrollment.
// Run interactively; never pass a password through arguments or environment.
import nextEnv from "@next/env";
import {StringDecoder} from "node:string_decoder";

if(process.argv.includes("--help")){
 console.log("Privately reset the approved Vantory owner's password before first enrollment. Requires --reset-approved-owner and an interactive terminal.");
 process.exit(0);
}
if(!process.argv.includes("--reset-approved-owner") || !process.stdin.isTTY || !process.stdout.isTTY){
 console.error("Run interactively with --reset-approved-owner after explicit owner authorization.");
 process.exit(1);
}
nextEnv.loadEnvConfig(process.cwd());
const {db}=await import("../lib/db");
const {hashPassword}=await import("../lib/auth/password");

async function hidden(prompt:string):Promise<string>{
 return new Promise((resolve,reject)=>{
  process.stdout.write(prompt);
  const decoder=new StringDecoder("utf8");let value="";
  const cleanup=()=>{process.stdin.off("data",onData);process.stdin.setRawMode(false);process.stdin.pause();process.stdout.write("\n");};
  const onData=(bytes:Buffer)=>{
   for(const char of decoder.write(bytes)){
    if(char==="\r" || char==="\n"){cleanup();resolve(value);return;}
    if(char==="\u0003"){cleanup();reject(new Error("Cancelled."));return;}
    if(char==="\u007f" || char==="\b")value=[...value].slice(0,-1).join("");else value+=char;
   }
  };
  process.stdin.setRawMode(true);process.stdin.on("data",onData);process.stdin.resume();
 });
}

try{
 if(process.env.OWNER_USER_ID || process.env.OWNER_TOTP_SECRET)throw new Error("Owner already configured. This initial-setup utility cannot replace authenticator-protected recovery.");
 const user=await db.user.findUnique({where:{email:"bharatvicky90@gmail.com"}});
 if(!user || user.isActive===false || !user.emailVerifiedAt || user.role==="SUPER_ADMIN")throw new Error("Approved owner account is not eligible for initial setup.");
 if(await db.managedCredential.findUnique({where:{userId:user.id}}))throw new Error("Owner already enrolled. Use authenticator-protected recovery.");
 console.log("Choose a private password of at least 12 characters, maximum 72 UTF-8 bytes. Nothing will be echoed.");
 const password=await hidden("New owner password (hidden): ");
 const confirmation=await hidden("Confirm new owner password (hidden): ");
 if(password.length<12 || Buffer.byteLength(password)>72)throw new Error("Password must contain at least 12 characters and fit within 72 UTF-8 bytes. No changes made.");
 if(password!==confirmation)throw new Error("Passwords do not match. No changes made.");
 const passwordHash=await hashPassword(password);
 await db.$transaction(async tx=>{
  await tx.user.update({where:{id:user.id},data:{passwordHash}});
  await tx.authSession.updateMany({where:{userId:user.id,revokedAt:null},data:{revokedAt:new Date()}});
  await tx.authToken.deleteMany({where:{userId:user.id}});
  await tx.activityLog.create({data:{userId:user.id,type:"OWNER_PASSWORD_RESET",title:"Owner password reset",detail:"Reset privately by the authorized deployment operator before first authenticator enrollment."}});
 });
 console.log("Owner password reset on the AWS deployment. Old sessions and outstanding authentication links were revoked. Continue authenticator enrollment using this new password.");
}catch(error){
 console.error(error instanceof Error && error.constructor===Error ? error.message : "Private password reset failed. No password or database details were printed.");
 process.exitCode=1;
}finally{if(process.stdin.isRaw)process.stdin.setRawMode(false);await db.$disconnect();}
