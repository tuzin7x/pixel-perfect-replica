import {useEffect,useState} from "react";

/**
 * Client-only clock. Returns null during SSR/first paint so server and client
 * markup match; never triggers any network request.
 */
export function useNow(intervalMs:number):number|null{
  const [now,setNow]=useState<number|null>(null);
  useEffect(()=>{
    setNow(Date.now());
    const id=setInterval(()=>setNow(Date.now()),intervalMs);
    return ()=>clearInterval(id);
  },[intervalMs]);
  return now;
}
