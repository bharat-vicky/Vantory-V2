import {meteredRoute} from "@/lib/credits/meter";
import {POST as unmeteredPOST} from "@/lib/preparation/route-handlers";
export {GET,PATCH} from "@/lib/preparation/route-handlers";
export const POST=meteredRoute(unmeteredPOST,async r=>(await r.json()).action==="execute"?"execution":null);
export const maxDuration=60;
