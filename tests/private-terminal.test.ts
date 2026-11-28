import {EventEmitter} from "node:events";
import {test} from "node:test";
import assert from "node:assert/strict";
import {readPrivateLine} from "../scripts/private-terminal";
import {ownerAuthenticatorUri,renderOwnerAuthenticatorQr} from "../scripts/owner-authenticator";
class Input extends EventEmitter{
 isTTY=true;isRaw=false;paused=false;
 setRawMode(mode:boolean){this.isRaw=mode;return this;}
 resume(){return this;}
 pause(){this.paused=true;return this;}
}
function fixture(){const input=new Input();let printed="";return {input,output:{isTTY:true,write(text:string){printed+=text;}},printed:()=>printed};}
test("private terminal handles corrections and split UTF-8 without echoing secrets",async()=>{
 for(const backspace of ["\b","\u007f"]){
  const f=fixture();const result=readPrivateLine("Private: ",f);
  f.input.emit("data",Buffer.from("syntheticX"+backspace));
  const unicode=Buffer.from("é");f.input.emit("data",unicode.subarray(0,1));f.input.emit("data",unicode.subarray(1));
  f.input.emit("data",Buffer.from("\r"));
  assert.equal(await result,"syntheticé");assert.equal(f.printed(),"Private: \n");assert.equal(f.input.isRaw,false);assert.equal(f.input.paused,true);
 }
});
test("private terminal cancellation restores the terminal and removes its listener",async()=>{
 const f=fixture();const result=readPrivateLine("Private: ",f);
 f.input.emit("data",Buffer.from("synthetic\u0003"));
 await assert.rejects(result,/Cancelled/);assert.equal(f.input.isRaw,false);assert.equal(f.input.listenerCount("data"),0);assert.equal(f.printed(),"Private: \n");
});
test("private terminal refuses noninteractive input before requesting a secret",async()=>{
 const f=fixture();f.input.isTTY=false;
 await assert.rejects(readPrivateLine("Private: ",f),/interactive terminal/);assert.equal(f.printed(),"");
});
test("masked private input gives correction feedback without revealing characters",async()=>{
 const f=fixture();const result=readPrivateLine("Private: ",f,{masked:true});
 f.input.emit("data",Buffer.from("abcX\bD\r"));
 assert.equal(await result,"abcD");assert.equal(f.printed(),"Private: ****\b \b*\n");
 assert.equal(f.printed().includes("abc"),false);
});
test("owner QR uses the same issuer, account and TOTP parameters as verification",async()=>{
 const secret="ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
 const uri=new URL(ownerAuthenticatorUri(secret));
 assert.equal(uri.protocol,"otpauth:");assert.equal(uri.hostname,"totp");
 assert.equal(decodeURIComponent(uri.pathname.slice(1)),"Vantory:vantory-owner");
 assert.deepEqual(Object.fromEntries(uri.searchParams),{secret,issuer:"Vantory",algorithm:"SHA1",digits:"6",period:"30"});
 assert.ok((await renderOwnerAuthenticatorQr(secret)).length>100);
 assert.throws(()=>ownerAuthenticatorUri("invalid\nkey"),/Invalid/);
});
