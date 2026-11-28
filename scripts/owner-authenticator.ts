import {createRequire} from "node:module";

export function ownerAuthenticatorUri(secret:string){
 if(!/^[A-Z2-7]{32,128}$/.test(secret))throw new Error("Invalid authenticator setup key.");
 const query=new URLSearchParams({secret,issuer:"Vantory",algorithm:"SHA1",digits:"6",period:"30"});
 return `otpauth://totp/${encodeURIComponent("Vantory:vantory-owner")}?${query}`;
}

// Call only from the private, interactive enrollment terminal.
export async function renderOwnerAuthenticatorQr(secret:string){
 const qr=createRequire(import.meta.url)("qrcode") as typeof import("qrcode");
 return qr.toString(ownerAuthenticatorUri(secret),{type:"terminal",small:true,errorCorrectionLevel:"M",margin:4});
}
