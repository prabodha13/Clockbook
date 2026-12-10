export const placeholders={client:'Client',period:'Period',month:'Month',year:'Year',quarter:'Quarter',week:'Week',period_start:'Period start',period_end:'Period end',financial_year:'Financial year'};
export const friendlyName=s=>(s||'').replace(/\{\{([a-z_]+)\}\}/g,(m,k)=>placeholders[k]?`⟦${placeholders[k]}⟧`:m);
export const storedName=s=>Object.entries(placeholders).reduce((v,[k,label])=>v.replaceAll(`⟦${label}⟧`,`{{${k}}}`),s);
export function periodDefaults(f,unit='days',interval=1){
 const months={monthly:1,bi_monthly:2,quarterly:3,half_yearly:6,annual:12};
 if(months[f])return {period_unit:'months',period_months:months[f],period_count:1};
 if(f==='daily'||f==='weekly'||f==='fortnightly')return {period_unit:f==='daily'?'days':'weeks',period_count:f==='fortnightly'?2:1,period_months:1};
 if(f==='custom')return {period_unit:unit,period_count:Math.min(366,Math.max(1,interval)),period_months:Math.min(12,Math.max(1,interval))};
 return {period_unit:'months',period_months:1,period_count:1};
}
const iso=d=>d.toISOString().slice(0,10);
const addDays=(d,n)=>new Date(d.getTime()+n*86400000);
const addMonths=(d,n)=>new Date(Date.UTC(d.getUTCFullYear(),d.getUTCMonth()+n,1));
const fmt=(d,month)=>new Intl.DateTimeFormat('en-US',{month,year:'numeric',timeZone:'UTC'}).format(d);
export function previewName(name,p,client){
 const d=new Date(`${p.start_date}T00:00:00Z`);if(!Number.isFinite(d.getTime()))return '';
 let a,b;const unit=p.period_unit||'months';
 if(unit==='months') {const n=p.period_months||1;a=addMonths(d,p.period==='previous'?-n:0);b=addDays(addMonths(a,n),-1);}
 else {const n=(p.period_count||1)*(unit==='weeks'?7:1);a=unit==='weeks'?addDays(d,-((d.getUTCDay()+6)%7)):d;if(p.period==='previous')a=addDays(a,-n);b=addDays(a,n-1);}
 const year=b.getUTCFullYear();const thursday=addDays(d,3-((d.getUTCDay()+6)%7));const week=Math.ceil(((thursday-new Date(Date.UTC(thursday.getUTCFullYear(),0,1)))/86400000+1)/7);
 const label=unit!=='months'?(iso(a)===iso(b)?iso(a):`${iso(a)} – ${iso(b)}`):a.getUTCMonth()===b.getUTCMonth()&&a.getUTCFullYear()===year?fmt(a,'long'):a.getUTCMonth()===0&&b.getUTCMonth()===11&&a.getUTCFullYear()===year?String(year):`${fmt(a,'short')} – ${fmt(b,'short')}`;
 const vals={client:client||'Client',period:label,month:new Intl.DateTimeFormat('en-US',{month:'long',timeZone:'UTC'}).format(a),year:String(year),quarter:String(Math.floor(a.getUTCMonth()/3)+1),week:String(week),period_start:iso(a),period_end:iso(b),financial_year:String(year)};
 return (name||'').replace(/\{\{([a-z_]+)\}\}/g,(m,k)=>vals[k]??m).trim();
}

// Add a separator only when a token would otherwise touch ordinary text.
// Existing whitespace, punctuation and user-supplied separators are preserved.
export function insertPlaceholder(value,key,start,end=start){
 start=Math.max(0,Math.min(value.length,start));end=Math.max(start,Math.min(value.length,end));
 const left=value.slice(0,start),right=value.slice(end);
 const token=`⟦${placeholders[key]}⟧`;
 const prefix=/[\p{L}\p{N}⟧]$/u.test(left)?' - ':'';
 const suffix=/^[\p{L}\p{N}⟦]/u.test(right)?' - ':'';
 const inserted=prefix+token+suffix;
 return {value:left+inserted+right,caret:left.length+inserted.length};
}
export function periodSummary(p){
 const unit=p.period_unit||'months',count=unit==='months'?p.period_months:p.period_count;
 return `${count} ${count===1?unit.replace(/s$/,''):unit}`;
}
export function deadlinePreview(p){
 const d=new Date(`${p.start_date}T00:00:00Z`),n=Number(p.due_days);
 if(!Number.isFinite(d.getTime())||!Number.isInteger(n)||n<0||n>730)return '';
 return new Intl.DateTimeFormat('en-GB',{day:'numeric',month:'short',year:'numeric',timeZone:'UTC'}).format(addDays(d,n));
}

// Keep the original recurrence anchor even when February clips the release day.
function* recurrenceDates(p){
 let d=new Date(`${p.start_date}T00:00:00Z`);
 if(!Number.isFinite(d.getTime())||p.start_date<'1901-01-01'||p.start_date>'2098-12-31')return;
 const anchor=p.anchor_day||d.getUTCDate(),months={monthly:1,bi_monthly:2,quarterly:3,half_yearly:6,annual:12},days={daily:1,weekly:7,fortnightly:14};
 if(p.frequency==='custom'&&(!Number.isInteger(Number(p.interval))||Number(p.interval)<1||Number(p.interval)>365))return;
 while(d&&Number.isFinite(d.getTime())&&(!p.end_date||iso(d)<=p.end_date)){
  yield d;
  if(p.frequency==='once')return;
  const n=months[p.frequency]||(p.frequency==='custom'&&p.unit==='months'?Number(p.interval):0);
  if(n>0){const m=addMonths(d,n);d=addDays(m,Math.min(anchor,addDays(addMonths(m,1),-1).getUTCDate())-1);}
  else {const k=days[p.frequency]||(p.frequency==='custom'?Number(p.interval)*(p.unit==='weeks'?7:1):0);d=k>0?addDays(d,k):null;}
 }
}
export function occurrencePreview(p,client,today,limit=5){
 if(!p.name?.trim())return [];
 const rows=[];
 for(const d of recurrenceDates(p)){
  if(p.frequency!=='once'&&p.past_policy!=='catch_up'&&iso(d)<today)continue;
  const spec={...p,start_date:iso(d)};
  rows.push({date:iso(d),name:previewName(p.name,spec,client),deadline:deadlinePreview(spec)});
  if(rows.length>=limit)break;
 }
 return rows;
}
export function missedOccurrenceCount(p,today){
 let count=0;
 for(const d of recurrenceDates(p)){
  if(iso(d)>=today)break;
  count++;
 }
 return count;
}
