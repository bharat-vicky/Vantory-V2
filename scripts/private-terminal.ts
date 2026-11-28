import {StringDecoder} from "node:string_decoder";
type Input={isTTY?:boolean;isRaw?:boolean;setRawMode(mode:boolean):unknown;pause():unknown;resume():unknown;on(event:"data",listener:(bytes:Buffer)=>void):unknown;off(event:"data",listener:(bytes:Buffer)=>void):unknown};
type Output={isTTY?:boolean;write(text:string):unknown};
export function readPrivateLine(prompt:string,streams:{input:Input;output:Output}={input:process.stdin,output:process.stdout},options:{masked?:boolean}={}):Promise<string>{
 const {input,output}=streams;
 if(!input.isTTY || !output.isTTY)return Promise.reject(new Error("Private input requires an interactive terminal."));
 return new Promise((resolve,reject)=>{
  const decoder=new StringDecoder("utf8");let value="";const previousRaw=!!input.isRaw;
  const cleanup=()=>{input.off("data",onData);input.setRawMode(previousRaw);input.pause();output.write("\n");};
  const onData=(bytes:Buffer)=>{
   for(const char of decoder.write(bytes)){
    if(char==="\r" || char==="\n"){cleanup();resolve(value);return;}
    if(char==="\u0003" || char==="\u0004"){cleanup();reject(new Error("Cancelled."));return;}
    if(char==="\u007f" || char==="\b"){
     if(value && options.masked)output.write("\b \b");
     value=[...value].slice(0,-1).join("");
    }else{value+=char;if(options.masked)output.write("*");}
    if(Buffer.byteLength(value)>1024){cleanup();reject(new Error("Private input is too long."));return;}
   }
  };
  output.write(prompt);input.setRawMode(true);input.on("data",onData);input.resume();
 });
}
