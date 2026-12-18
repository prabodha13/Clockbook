import {useEffect,useState} from 'react';
import {getToken} from './api.js';

// Read-only, scoped snapshots. Keep the last successful week visible while
// refreshing; never render the previous employee/week after a navigation change.
export function useWorkweekSnapshot({key,enabled,changeKey='',load,interval=60000}){
  const [state,setState]=useState(null);
  useEffect(()=>{
    if(!enabled)return;
    let live=true,inflight=false;const token=getToken();
    const refresh=async()=>{
      if(inflight||!live||getToken()!==token)return;
      inflight=true;
      setState(prev=>prev?.key===key?{...prev,loading:true}:{key,data:null,loading:true,error:false});
      try{
        const data=await load();
        if(!live||getToken()!==token)return;
        if(data?.error)throw Error(data.error);
        setState({key,data,loading:false,error:false});
      }catch{
        if(live&&getToken()===token)setState(prev=>({key,data:prev?.key===key?prev.data:null,loading:false,error:true}));
      }finally{inflight=false;}
    };
    refresh();
    const tick=()=>{if(document.visibilityState!=='hidden')refresh();};
    const timer=setInterval(tick,interval);
    window.addEventListener('focus',tick);document.addEventListener('visibilitychange',tick);
    return()=>{live=false;clearInterval(timer);window.removeEventListener('focus',tick);document.removeEventListener('visibilitychange',tick);};
    // load is intentionally a closure over the scoped key; a newly allocated
    // function on each timer tick must not restart the request.
  },[key,enabled,changeKey,interval]);
  return enabled&&state?.key===key?state:{key,data:null,loading:enabled,error:false};
}
