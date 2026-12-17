import {useEffect,useRef,useState} from 'react';
import {api,getToken} from './api.js';

export default function McpTemplateSetup({row,onClose,onSaved}){
  const dialog=useRef(null),session=useRef(getToken()),live=useRef(true),lock=useRef(false);
  const [context,setContext]=useState(null),[templateId,setTemplateId]=useState(''),[selected,setSelected]=useState({});
  const [busy,setBusy]=useState(true),[error,setError]=useState(''),[bankForm,setBankForm]=useState(false),[bankName,setBankName]=useState('');
  const proposal=row.proposal, valid=()=>live.current&&session.current===getToken();
  useEffect(()=>{
    live.current=true;dialog.current?.showModal();
    api.getMcpTemplateSetup(proposal.proposal_id,proposal.digest).then(data=>{
      if(!valid())return;
      setContext(data);if(data.templates.length===1)setTemplateId(data.templates[0].template_id);
    }).catch(e=>{if(valid())setError(e.message||'Could not load template settings.');}).finally(()=>{if(valid())setBusy(false);});
    return()=>{live.current=false;};
  },[proposal.proposal_id,proposal.digest]);
  const template=context?.templates.find(t=>t.template_id===templateId);
  const tasks=template?.tasks||[];
  const chosen=tasks.filter(t=>selected[t.template_task_id]);
  const update=(id,patch)=>setSelected(old=>({...old,[id]:{...old[id],...patch}}));
  const selectTask=(t)=>setSelected(old=>{
    const next={...old},id=t.template_task_id;
    if(next[id])delete next[id];
    else next[id]={work_role:context.roles.includes(t.work_role)?t.work_role:'',task_type:context.task_types.includes(t.task_type)?t.task_type:'',accounts:[]};
    return next;
  });
  const count=chosen.reduce((n,t)=>n+(t.bank_account_required?selected[t.template_task_id].accounts.length:1),0);
  const complete=chosen.length>0&&count>0&&count<=10&&chosen.every(t=>{
    const v=selected[t.template_task_id];return v.work_role&&v.task_type&&(!t.bank_account_required||v.accounts.length>0);
  });
  async function perform(action){
    if(lock.current||!valid())return;
    lock.current=true;setBusy(true);setError('');
    try{await action();}catch(e){if(valid())setError(e.message||'Could not save. Refresh Plan Studio before retrying.');}
    finally{lock.current=false;if(valid())setBusy(false);}
  }
  function addBank(){
    const name=bankName.trim();
    if(!name||!window.confirm(`Add "${name}" as a bank account label for ${context.client_name}? This creates a ClockBook client record immediately, even if the draft is later discarded.`))return;
    perform(async()=>{
      const account=await api.addMcpSetupBankAccount(proposal.proposal_id,{digest:proposal.digest,name,confirm:true});
      if(!valid())return;
      setContext(old=>({...old,bank_accounts:[...old.bank_accounts.filter(a=>a.account_id!==account.account_id),account]}));
      setBankName('');setBankForm(false);
    });
  }
  function save(e){
    e.preventDefault();if(!complete)return;
    perform(async()=>{
      const items=chosen.flatMap(t=>{
        const v=selected[t.template_task_id];
        return (t.bank_account_required?v.accounts:[null]).map(bank_account_id=>({template_task_id:t.template_task_id,work_role:v.work_role,task_type:v.task_type,bank_account_id}));
      });
      await api.completeMcpTemplateSetup(proposal.proposal_id,{digest:proposal.digest,template_id:templateId,tasks:items});
      if(valid())onSaved();
    });
  }
  return <dialog ref={dialog} className="mcp-setup-dialog" aria-labelledby="mcp-setup-title" onCancel={e=>{e.preventDefault();if(!busy)onClose();}}>
    <form onSubmit={save}>
      <header><h2 id="mcp-setup-title">Configure work</h2><p>{row.client_name} · {row.name}</p></header>
      <div className="mcp-setup-body">
        {error&&<p role="alert" className="mcp-proposal-error">{error}</p>}
        {!context&&busy&&<p role="status">Loading permitted templates…</p>}
        {context&&<>
          <label className="mcp-setup-field">Template<select className="cb-input" value={templateId} disabled={busy} onChange={e=>{setTemplateId(e.target.value);setSelected({});setBankForm(false);}} required>
            <option value="">Select a mapped template</option>{context.templates.map(t=><option value={t.template_id} key={t.template_id}>{t.name}</option>)}
          </select></label>
          {template&&<><div className="mcp-setup-task-heading"><strong>Select tasks</strong><button type="button" className="cb-btn cb-btn-sm" disabled={busy} onClick={()=>setSelected(Object.fromEntries(tasks.map(t=>[t.template_task_id,{work_role:context.roles.includes(t.work_role)?t.work_role:'',task_type:context.task_types.includes(t.task_type)?t.task_type:'',accounts:[]}])))}>Select all</button></div>
            {tasks.map(t=>{const v=selected[t.template_task_id];return <div key={t.template_task_id} className="mcp-setup-task">
              <label className="mcp-setup-check"><input type="checkbox" checked={!!v} onChange={()=>selectTask(t)} disabled={busy}/><strong>{t.name}</strong></label>
              {v&&<div className="mcp-setup-task-fields">
                <label>Role<select className="cb-input" value={v.work_role} disabled={busy} onChange={e=>update(t.template_task_id,{work_role:e.target.value})}><option value="">Choose role</option>{context.roles.map(r=><option key={r}>{r}</option>)}</select></label>
                <label>Task type<select className="cb-input" value={v.task_type} disabled={busy} onChange={e=>update(t.template_task_id,{task_type:e.target.value})}><option value="">Choose task type</option>{context.task_types.map(r=><option key={r}>{r}</option>)}</select></label>
                {t.bank_account_required&&<fieldset className="mcp-setup-bank"><legend>Bank accounts (required)</legend>{context.bank_accounts.map(a=><label className="mcp-setup-check" key={a.account_id}><input type="checkbox" disabled={busy} checked={v.accounts.includes(a.account_id)} onChange={e=>update(t.template_task_id,{accounts:e.target.checked?[...v.accounts,a.account_id]:v.accounts.filter(id=>id!==a.account_id)})}/>{a.label}</label>)}{!context.bank_accounts.length&&<small>No bank accounts for this client.</small>}<button type="button" className="cb-btn cb-btn-sm" disabled={busy} onClick={()=>setBankForm(true)}>+ Add bank account</button></fieldset>}
                {t.period_required_at_completion&&<small>Period required at task completion.</small>}
              </div>}
            </div>;})}
            {bankForm&&chosen.some(t=>t.bank_account_required)&&<div className="mcp-setup-bank-form"><label className="mcp-setup-field">New account label<input className="cb-input" disabled={busy} maxLength={120} value={bankName} onChange={e=>setBankName(e.target.value)} placeholder="e.g. Main current account"/></label><small>Use a descriptive name only, not an IBAN or account number. Adding it saves the client record immediately.</small><div className="mcp-setup-task-heading"><button type="button" className="cb-btn" disabled={busy} onClick={()=>setBankForm(false)}>Cancel</button><button type="button" className="cb-btn cb-btn-primary" disabled={busy||!bankName.trim()} onClick={addBank}>Add account</button></div></div>}
          </>}
          {count>10&&<p role="alert" className="mcp-proposal-error">Select no more than 10 tasks, including each bank account selection.</p>}
        </>}
      </div>
      <footer><span>{count} task{count===1?'':'s'} · draft only</span><button type="button" className="cb-btn" disabled={busy} onClick={onClose}>Cancel</button><button className="cb-btn cb-btn-primary" disabled={busy||!complete} type="submit">{busy?'Please wait…':'Save setup'}</button></footer>
    </form>
  </dialog>;
}
