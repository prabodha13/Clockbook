export function karbonStatus(raw){
 const key=String(raw||'').replace(/\s/g,'').toLowerCase();
 return ({planned:'Planned',readytostart:'Ready to Start',inprogress:'In Progress',waiting:'Waiting'})[key]||'Unknown';
}
const shift=(day,n)=>{const d=new Date(`${day}T12:00:00Z`);d.setUTCDate(d.getUTCDate()+n);return d.toISOString().slice(0,10);};
export function matchesKarbonFilters(row,f,today,query=''){
 const q=query.trim().toLowerCase();
 if(q&&!`${row.client_name||''} ${row.title||''} ${row.client_code||''}`.toLowerCase().includes(q))return false;
 if(f.status!=='All work'&&karbonStatus(row.status)!==f.status)return false;
 if(f.type!=='all'&&(f.type==='none'?!!row.work_type:`type:${row.work_type}`!==f.type))return false;
 const upcoming=!!row.start_date&&row.start_date>today;
 if(f.start!=='all'&&(f.start==='upcoming'?!upcoming:upcoming))return false;
 if(f.mapping!=='all'&&(f.mapping==='linked'?!row.client_linked:row.client_linked))return false;
 const d=row.deadline_date;if(f.deadline==='all')return true;if(f.deadline==='none')return !d;if(!d)return false;
 const weekday=new Date(`${today}T12:00:00Z`).getUTCDay(),end=shift(today,(7-weekday)%7);
 switch(f.deadline){case 'overdue':return d<today;case 'today':return d===today;case 'tomorrow':return d===shift(today,1);case 'week':return d>=today&&d<=end;case 'next':return d>end&&d<=shift(end,7);case 'future':return d>shift(end,7);default:return true;}
}
export function refreshDue(state,now,resume=false,lastLoaded){
 if(!state.lastAttempt)return true;
 if(state.failures){const wait=Math.min(30,5*2**Math.min(state.failures-1,3))*60000;return now-state.lastAttempt>=wait;}
 if(resume)return now-(lastLoaded||state.lastSuccess||state.lastAttempt)>=300000&&now-state.lastAttempt>=60000;
 return now-state.lastAttempt>=900000;
}
