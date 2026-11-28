"use client";
import {useState,useEffect} from "react";
export function useManagedAccess(){const [managed,setManaged]=useState(false);useEffect(()=>{const controller=new AbortController();fetch("/api/auth/access-mode",{cache:"no-store",signal:controller.signal}).then(r=>r.ok?r.json():null).then(j=>setManaged(j?.managed===true)).catch(()=>{});return ()=>controller.abort();},[]);return managed;}
