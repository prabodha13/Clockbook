import {useState,useRef,useLayoutEffect} from 'react';
import {bulkDraft,expandBankSlots,bulkIssues,matchesWords} from './plannerPresets.js';
import {friendlyName,missedOccurrenceCount,occurrencePreview} from './plannerPreview.js';

// The common plan is a draft. Each selected client receives its own copy,
// with assignments and bank accounts validated independently before commit.
export default function PlannerBulkReview({form,clients,members,templates,bankAccounts,currentUser,eligible,today,busy,onBack,onCancel,onSave}){
 const [query,setQuery]=useState(''),[drafts,setDrafts]=useState({}),[expanded,setExpanded]=useState({}),[allBanks,setAllBanks]=useState(false);
 const [step,setStep]=useState(2),bodyRef=useRef(null);
 useLayoutEffect(()=>{if(bodyRef.current)bodyRef.current.scrollTop=0;bodyRef.current?.focus({preventScroll:true})},[step]);
 const selected=Object.values(drafts),templateTasks=templates.find(t=>t.id===form.template_id)?.tasks||[];
 const taskFor=s=>templateTasks.find(t=>t.id===s.template_task_id);
 const requiresBank=s=>!!taskFor(s)?.requires_bank_account;
 const people=[currentUser,...members.filter(m=>m.id!==currentUser.id)];
 const eligibleOwner=(id,cid)=>people.some(m=>m.id===id&&eligible(m,cid));
 const accounts=cid=>bankAccounts.filter(b=>b.client_id===cid);
 const available=clients.filter(c=>eligible(currentUser,c.id));
 const filtered=available.filter(c=>matchesWords(query,`${c.name} ${c.code||''}`));
 const build=c=>{let draft=bulkDraft(form,c.id,eligibleOwner,accounts(c.id),requiresBank);return allBanks?expandBankSlots(draft,accounts(c.id),requiresBank):draft};
 const toggle=c=>setDrafts(old=>{const next={...old};if(next[c.id])delete next[c.id];else if(Object.keys(next).length<50)next[c.id]=build(c);return next;});
 const selectMatching=()=>setDrafts(old=>{const next={...old};for(const c of filtered){if(Object.keys(next).length>=50)break;if(!next[c.id])next[c.id]=build(c);}return next;});
 const update=(cid,fn)=>setDrafts(old=>({...old,[cid]:fn(old[cid])}));
 const updateSlot=(cid,i,key,value)=>update(cid,p=>({...p,slots:p.slots.map((s,j)=>i===j?{...s,[key]:value}:s)}));
 const errors=Object.fromEntries(selected.map(p=>{const issues=bulkIssues(p,eligibleOwner,accounts(p.client_id),requiresBank);if(!available.some(c=>c.id===p.client_id))issues.push('Client unavailable');if(!occurrencePreview(p,'',today,1).length)issues.push('No remaining occurrence before end date');return [p.client_id,issues];}));
 const taskCount=selected.reduce((n,p)=>n+p.slots.length,0),blocked=selected.filter(p=>errors[p.client_id].length).length;
 const missing=selected.reduce((n,p)=>n+(p.past_policy==='catch_up'?missedOccurrenceCount(p,today):0),0);
 const missedTasks=selected.reduce((n,p)=>n+(p.past_policy==='catch_up'?missedOccurrenceCount(p,today)*p.slots.length:0),0);
 const enableAll=()=>{if(selected.length&&!window.confirm('Include all currently registered bank accounts for selected clients? Review and remove accounts that are not required.'))return;setAllBanks(true);setDrafts(old=>Object.fromEntries(Object.entries(old).map(([cid,p])=>[cid,expandBankSlots(p,accounts(cid),requiresBank)])));};
 const submit=()=>{if(blocked||selected.length<2||taskCount>1000||busy)return;if(window.confirm(`Create ${selected.length} separate client schedules (${taskCount} task rows across their releases)?${missing?` This includes ${missing} missed work items and ${missedTasks} historical tasks.`:''}`))onSave(selected);};
 return <section className="planner-bulk-review planner-dialog-form">
 <div className="planner-steps" aria-label="Bulk planning steps"><span>1. Configure</span>{step===2?<strong aria-current="step">2. Select clients</strong>:<span>2. Select clients</span>}{step===3?<strong aria-current="step">3. Review</strong>:<span>3. Review</span>}</div>
 <div className="planner-dialog-body" ref={bodyRef} tabIndex={-1}>
 <div className="planner-bulk-title"><div><h3>{step===2?'Select clients':'Review assignments and accounts'}</h3><small>{friendlyName(form.name)} · Shared recurrence and deadline settings</small></div></div>
 {step===2&&<> <div className="planner-section"><h4>Choose clients</h4><div className="planner-toolbar planner-bulk-toolbar"><input className="cb-input" value={query} onChange={e=>setQuery(e.target.value)} placeholder="Search client or code" aria-label="Search clients for bulk planning"/><button className="cb-btn" disabled={busy||selected.length>=50||!filtered.some(c=>!drafts[c.id])} onClick={selectMatching}>Select matching (up to 50)</button><button className="cb-btn" disabled={busy||!selected.length} onClick={()=>setDrafts({})}>Clear selection</button><span>{selected.length}/50 selected</span></div>
 <div className="planner-bulk-clients">{filtered.map(c=><label key={c.id}><input type="checkbox" disabled={busy||(!drafts[c.id]&&selected.length>=50)} checked={!!drafts[c.id]} onChange={()=>toggle(c)}/><span>{c.name}{c.code&&<small> · {c.code}</small>}</span></label>)}{!filtered.length&&<small>No matching clients.</small>}</div></div>
</>}
 {step===3&&<div className="planner-section"><h4>Client-specific tasks</h4><p className="planner-field-hint">Default assignments are copied only where the employee is eligible for that client. A sole bank account is selected automatically. Select or remove other accounts as needed; each bank account gets its own task.</p>
 {templateTasks.some(t=>t.requires_bank_account)&&form.slots.some(requiresBank)&&<div className="planner-toolbar planner-bulk-toolbar"><button className="cb-btn" disabled={busy} onClick={enableAll}>Include all registered bank accounts</button>{allBanks&&<small>All accounts selected by default for additional clients.</small>}</div>}
 {selected.map(p=>{const c=available.find(x=>x.id===p.client_id),banks=accounts(p.client_id),issues=errors[p.client_id],preview=occurrencePreview(p,c?.name,today,1)[0];const open=!!expanded[p.client_id];return <div className="planner-bulk-client" key={p.client_id}><button type="button" className="planner-bulk-client-head" aria-expanded={open} onClick={()=>setExpanded(x=>({...x,[p.client_id]:!open}))}><span>{open?'▾':'▸'} <strong>{c?.name||'Unavailable client'}</strong><small>{preview?.name||'No remaining occurrence'} · {p.slots.length} tasks</small></span><span className={issues.length?'planner-bulk-warning':'planner-bulk-ready'}>{issues.length?`${issues.length} to resolve`:'Ready'}</span></button>{open&&<div className="planner-bulk-client-body">
 <label className="planner-field planner-bulk-date"><span>First release date (optional override)</span><input className="cb-input" type="date" min="1901-01-01" max="2098-12-31" value={p.start_date||''} disabled={busy} onChange={e=>update(p.client_id,x=>({...x,start_date:e.target.value}))}/></label>
 {issues.length>0&&<div role="status" className="planner-bulk-warning">{issues.join(' · ')}</div>}
 <div className="planner-bulk-columns"><span>Task</span><span>Assignee</span><span>Bank account</span><span/></div>
 {p.slots.map((s,i)=>{const t=taskFor(s),required=requiresBank(s);return <div className="planner-bulk-task" key={i}><span className="planner-bulk-task-name">{t?.name||friendlyName(s.name)}</span><label className="planner-field"><span>Assignee</span><select className="cb-input" aria-label={`Assignee for ${t?.name||s.name}`} disabled={busy} value={s.owner_id} onChange={e=>updateSlot(p.client_id,i,'owner_id',e.target.value)}><option value="">Select staff</option>{people.filter(m=>eligible(m,p.client_id)).map(m=><option key={m.id} value={m.id}>{m.name}</option>)}</select></label>
 {(required||(!t&&banks.length))?<label className="planner-field"><span>Bank account{required?' (required)':''}</span><select className="cb-input" aria-label={`Bank account for ${t?.name||s.name}`} disabled={busy} value={s.bank_account_id||''} onChange={e=>updateSlot(p.client_id,i,'bank_account_id',e.target.value||null)}><option value="">{required?'Select account':'Not applicable'}</option>{banks.map(b=><option key={b.id} value={b.id}>{b.name}</option>)}</select></label>:<span className="planner-bulk-na">—</span>}
 <button className="cb-btn cb-btn-sm" disabled={busy||p.slots.length===1} aria-label={`Remove ${t?.name||s.name} for this client`} title="Remove for this client" onClick={()=>update(p.client_id,x=>({...x,slots:x.slots.filter((_,j)=>j!==i)}))}>×</button></div>})}
 {p.slots.some(requiresBank)&&<button className="cb-btn cb-btn-sm" disabled={busy||!banks.length} onClick={()=>update(p.client_id,x=>expandBankSlots(x,banks,requiresBank))}>Include all bank accounts for this client</button>}
 {p.slots.some(requiresBank)&&!banks.length&&<small className="planner-bulk-warning">No bank account is registered. Add one through Clients, or remove the bank task if it does not apply.</small>}
 </div>}</div>})}
 {!selected.length&&<p>No clients selected.</p>}</div>}
 </div>
 <div className="planner-dialog-footer planner-bulk-footer"><div><strong>{selected.length} schedules · {taskCount} task rows</strong><small>{step===3&&blocked?`${blocked} client(s) need attention. `:''}{missing?`${missing} missed work items (${missedTasks} tasks). `:''}{taskCount>1000?'Maximum 1000 task rows per batch. ':''}{selected.length<2?'Select at least two clients for bulk planning.':''}</small></div><div className="planner-modal-buttons"><button type="button" className="cb-btn cb-btn-ghost" disabled={busy} onClick={onCancel}>Cancel</button><button type="button" className="cb-btn" disabled={busy} onClick={()=>{if(step===3)setStep(2);else if(!selected.length||window.confirm('Return to common settings? Client-specific choices will be reset.'))onBack()}}>Back</button>{step===2?<button type="button" className="cb-btn cb-btn-primary" disabled={busy||selected.length<2} onClick={()=>{setExpanded(old=>({...old,...Object.fromEntries(selected.filter(p=>errors[p.client_id].length).map(p=>[p.client_id,true]))}));setStep(3)}}>Review clients</button>:<button type="button" className="cb-btn cb-btn-primary" disabled={busy||blocked>0||selected.length<2||taskCount>1000} onClick={submit}>{busy?'Saving…':`Save ${selected.length} schedules`}</button>}</div></div>
 </section>
}
