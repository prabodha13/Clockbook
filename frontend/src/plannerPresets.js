import {occurrencePreview} from './plannerPreview.js';
// Only reusable settings enter a schedule template. Client, assignee, account,
// end date, and stored hours are deliberately omitted. The example release date is reusable.
const patternKeys=['name','due_days','frequency','interval','unit','period','period_months','period_unit','period_count','template_id'];
export function reusableSpec(plan,includeTasks=true){
 const spec=Object.fromEntries(patternKeys.filter(k=>plan[k]!==undefined).map(k=>[k,plan[k]]));
 spec.example_release_date=plan.start_date||plan.example_release_date||null;
 const seen=new Set();
 spec.slots=includeTasks?(plan.slots||[]).filter(s=>{
  if(s.template_task_id){if(seen.has(s.template_task_id))return false;seen.add(s.template_task_id);return true;}
  return !!(s.name?.trim()||s.role||s.task_type);
 }).map(s=>({name:s.name||'',template_task_id:s.template_task_id||null,role:s.role||'',task_type:s.task_type||''})):[];
 if(!includeTasks)spec.template_id=null;
 return spec;
}
export function instantiatePreset(spec,blank,owner){
 const {example_release_date,...pattern}=reusableSpec(spec);
 return {...blank,...pattern,start_date:example_release_date||blank.start_date,slots:spec.slots?.length?reusableSpec(spec).slots.map(s=>({...s,owner_id:owner,bank_account_id:null,hours:0})):blank.slots};
}
export function restartDate(schedule,today){
 // Advance along the original recurrence rather than recreating a released
 // monthly period. The chosen new first release will become the new anchor.
 const spec={...schedule.spec,end_date:null,past_policy:'catch_up',start_date:schedule.next_date};
 if(schedule.last_generated_date&&spec.start_date<=schedule.last_generated_date){
  if(spec.frequency!=='once'){
   const rows=occurrencePreview({...spec,start_date:schedule.last_generated_date},'',today,2);
   spec.start_date=rows[1]?.date||schedule.next_date;
  }
  if(spec.start_date<=schedule.last_generated_date){const d=new Date(schedule.last_generated_date+'T00:00:00Z');d.setUTCDate(d.getUTCDate()+1);spec.start_date=d.toISOString().slice(0,10);}
 }
 if(spec.frequency==='once')return spec.start_date>today?spec.start_date:today;
 return occurrencePreview({...spec,past_policy:'upcoming'},'',today,1)[0]?.date||(spec.start_date>today?spec.start_date:today);
}
export function scheduleMatches(state,filter){
 if(filter==='open')return state==='active'||state==='paused';
 if(filter==='all')return state!=='archived';
 return state===filter;
}
export function bulkDraft(base,clientId,eligibleOwner,banks,requiresBank){
 const spec={...base,client_id:clientId,anchor_day:null,slots:[]};
 const seen=new Set();
 for(const slot of base.slots){
  const required=requiresBank(slot);
  if(required&&slot.template_task_id){if(seen.has(slot.template_task_id))continue;seen.add(slot.template_task_id);}
  spec.slots.push({...slot,owner_id:eligibleOwner(slot.owner_id,clientId)?slot.owner_id:'',hours:0,
   bank_account_id:required&&banks.length===1?banks[0].id:null});
 }
 return spec;
}
export function expandBankSlots(plan,banks,requiresBank){
 // Preserve previously chosen assignees for individual bank rows. Use the
 // first existing row as the default for any newly selected bank account.
 const seen=new Set(),slots=[];
 for(const slot of plan.slots){
  if(!requiresBank(slot)||!slot.template_task_id){slots.push({...slot});continue;}
  const key=slot.template_task_id;if(seen.has(key))continue;seen.add(key);
  if(!banks.length){slots.push({...slot,bank_account_id:null});continue;}
  for(const bank of banks){const existing=plan.slots.find(s=>s.template_task_id===key&&s.bank_account_id===bank.id);slots.push({...(existing||slot),bank_account_id:bank.id});}
 }
 return {...plan,slots};
}
export function bulkIssues(plan,eligibleOwner,banks,requiresBank){
 const issues=[],seen=new Set(),ids=new Set(banks.map(b=>b.id));
 if(!plan.start_date||plan.start_date<'1901-01-01'||plan.start_date>'2098-12-31'||(plan.end_date&&plan.end_date<plan.start_date))issues.push('Invalid release or end date');
 if(!plan.slots.length||plan.slots.length>100)issues.push('Use between 1 and 100 tasks');
 for(const s of plan.slots){
  if(!eligibleOwner(s.owner_id,plan.client_id))issues.push('Select an eligible assignee');
  if(requiresBank(s)&&!s.bank_account_id)issues.push('Select required bank accounts');
  if(s.bank_account_id&&!ids.has(s.bank_account_id))issues.push('Bank account unavailable');
  if(s.template_task_id){const key=s.template_task_id+':'+(requiresBank(s)?s.bank_account_id||'':'');if(seen.has(key))issues.push('Duplicate template task or bank account');seen.add(key);}
 }
 return [...new Set(issues)];
}
export const matchesWords=(query,value)=>query.trim().toLowerCase().split(/\s+/).every(term=>value.toLowerCase().includes(term));

// Schedule labels are presentation only; keep the original recurrence pattern.
export function scheduleLabel(spec, fallback='Planned work'){
 const label=String(spec.name||'').replace(/\{\{[^{}]+\}\}|⟦[^⟧]+⟧|\[(?:Client|Period|Month|Year|Quarter|Week|Period start|Period end|Financial year)\]/gi,'').replace(/(?:\s*[-–—|:]\s*)+$/,'').replace(/^\s*[-–—|:]+\s*/,'').replace(/\s*[-–—|:]\s*[-–—|:]\s*/g,' - ').replace(/\s+/g,' ').trim()||fallback;
 const freq={daily:'Daily',weekly:'Weekly',fortnightly:'Fortnightly',monthly:'Monthly',bi_monthly:'Bi-monthly',quarterly:'Quarterly',half_yearly:'Half-yearly',annual:'Annual'}[spec.frequency];
 if(!freq)return label;
 const base=label.replace(/^(?:daily|weekly|fortnightly|monthly|bi[- ]monthly|quarterly|half[- ]yearly|annual(?:ly)?|yearly)\s+/i,'');
 return `${freq} ${base.charAt(0).toUpperCase()}${base.slice(1)}`;
}
export function groupSchedules(schedules,clientName){
 const groups=new Map();
 for(const s of schedules){const id=s.spec.client_id;if(!groups.has(id))groups.set(id,{id,name:clientName(id),schedules:[]});groups.get(id).schedules.push(s);}
 return [...groups.values()].sort((a,b)=>a.name.localeCompare(b.name)||String(a.id).localeCompare(String(b.id)));
}
