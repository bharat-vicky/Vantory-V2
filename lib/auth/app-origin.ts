function loopback(url:URL) {
  return ["localhost","127.0.0.1","[::1]"].includes(url.hostname) || url.hostname.endsWith(".localhost");
}
export function authOrigin(value:string):string {
  const url=new URL(value);
  if(url.username || url.password || url.search || url.hash || url.pathname!=="/" || !["https:","http:"].includes(url.protocol) || (url.protocol!=="https:" && !loopback(url)))throw new Error("Authentication requires an HTTPS app origin.");
  return url.origin;
}
export function isLocalAuthOrigin(value:string):boolean {return loopback(new URL(value));}
// Ignore copied development URLs on a public deployment; never trust forwarded host headers.
export function getAuthAppOrigin(requestOrigin?:string):string {
  const configured=process.env.AUTH_APP_URL?.trim() || process.env.NEXT_PUBLIC_APP_URL?.trim();
  const request=requestOrigin?authOrigin(requestOrigin):undefined;
  const deploymentHost=process.env.VERCEL_ENV==="production"?process.env.VERCEL_PROJECT_PRODUCTION_URL:process.env.VERCEL_URL;
  if(configured) {
    const origin=authOrigin(configured);
    if(!isLocalAuthOrigin(origin))return origin;
    if(request && !isLocalAuthOrigin(request))return request;
    if(deploymentHost)return authOrigin(`https://${deploymentHost}`);
    if(process.env.NODE_ENV!=="production")return origin;
  }
  if(deploymentHost)return authOrigin(`https://${deploymentHost}`);
  if(request && (!isLocalAuthOrigin(request) || process.env.NODE_ENV!=="production"))return request;
  if(process.env.NODE_ENV!=="production")return "http://localhost:3000";
  throw new Error("Configure a public HTTPS application URL before enabling authentication emails.");
}
