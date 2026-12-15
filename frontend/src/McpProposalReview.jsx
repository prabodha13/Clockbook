import {useEffect, useRef, useState} from 'react';
import {api, getToken} from './api.js';
import './mcpProposalReview.css';

const CODE=/^mcp_[a-f0-9]{32}$/;
const LABELS={create:'Create task',import:'Import Karbon task',continue:'Continue linked work',move:'Reschedule task'};
const dateLabel=value=>value||'Available work';
function periodLabel(p){return p?[p.type,p.year,p.number!=null?`Period ${p.number}`:null,p.start,p.end].filter(x=>x!=null).join(' / '):'Not selected';}

export default function McpProposalReview({onApplied}){
  const [available,setAvailable]=useState(false),[opened,setOpened]=useState(false);
  const [code,setCode]=useState(''),[proposal,setProposal]=useState(null),[busy,setBusy]=useState(false),[error,setError]=useState('');
  const [outstanding,setOutstanding]=useState(false),[late,setLate]=useState(false);
  const dialog=useRef(null), alive=useRef(true), processing=useRef(false);
  useEffect(()=>{alive.current=true;const token=getToken();api.getMcpProposalAccess().then(d=>{if(alive.current&&token===getToken())setAvailable(d?.available===true);}).catch(()=>{});return()=>{alive.current=false;};},[]);
  useEffect(()=>{const el=dialog.current;if(opened&&el&&!el.open)el.showModal();else if(!opened&&el?.open)el.close();},[opened,available]);
  const requiresOutstanding=proposal?.items?.some(i=>i.requires_outstanding_confirmation)===true;
  const requiresLate=proposal?.items?.some(i=>i.after_deadline)===true;
  function reset(){setProposal(null);setOutstanding(false);setLate(false);setError('');}
  function close(){if(!processing.current){setOpened(false);reset();}}
  async function load(){
    const id=code.trim();if(!CODE.test(id)||processing.current)return;
    processing.current=true;setBusy(true);reset();const token=getToken();
    try{const data=await api.getMcpProposal(id);if(alive.current&&token===getToken())setProposal(data);}
    catch(e){if(alive.current&&token===getToken())setError(e.message||'Proposal unavailable.');}
    finally{processing.current=false;if(alive.current)setBusy(false);}
  }
  async function approve(){
    if(processing.current||proposal?.status!=='awaiting_confirmation'||(requiresOutstanding&&!outstanding)||(requiresLate&&!late))return;
    processing.current=true;setBusy(true);setError('');const token=getToken();
    try{
      const data=await api.approveMcpProposal(proposal.proposal_id,{digest:proposal.digest,confirm:true,confirm_outstanding:outstanding,confirm_late:late});
      if(!alive.current||token!==getToken())return;
      setProposal(data);
      try{await onApplied?.();}catch{if(alive.current)setError('Proposal executed. Refresh Planner to see the latest work.');}
    }catch(e){if(alive.current&&token===getToken())setError(e?.code==='REQUEST_TIMEOUT'?'Response timed out. Load the same proposal again to check its result before preparing another.':e.message||'Proposal could not be executed.');}
    finally{processing.current=false;if(alive.current)setBusy(false);}
  }
  if(!available)return null;
  return <>
    <button type="button" className="cb-btn cb-btn-sm" onClick={()=>{reset();setOpened(true);}}>Review proposal</button>
    <dialog ref={dialog} className="mcp-proposal-dialog" aria-labelledby="mcp-proposal-heading" onCancel={e=>{e.preventDefault();close();}}>
      <header className="mcp-proposal-header"><div><h2 id="mcp-proposal-heading">Review work proposal</h2><p>Only approve work you intend to create or plan. Nothing changes before approval.</p></div><button type="button" className="cb-btn" disabled={busy} onClick={close}>Close</button></header>
      <form className="mcp-proposal-load" onSubmit={e=>{e.preventDefault();load();}}>
        <label htmlFor="mcp-proposal-code">Proposal code from Claude</label><div><input id="mcp-proposal-code" autoComplete="off" value={code} disabled={busy} maxLength={36} onChange={e=>{setCode(e.target.value);reset();}} placeholder="mcp_..."/><button className="cb-btn" type="submit" disabled={busy||!CODE.test(code.trim())}>Load proposal</button></div>
      </form>
      {error&&<p role="alert" className="mcp-proposal-error">{error}</p>}
      {proposal?.status==='expired'&&<p role="status">This proposal has expired. Ask Claude to prepare a new one.</p>}
      {proposal?.status==='executed'&&<p role="status" className="mcp-proposal-success">Proposal executed. {proposal.results?.length||0} task(s) created or planned. You can check the result in Claude.</p>}
      {!!proposal?.items?.length&&<div className="mcp-proposal-items">{proposal.items.map((item,index)=><article key={index} className="mcp-proposal-item">
        <div className="mcp-proposal-item-heading"><strong>{item.name}</strong><span>{LABELS[item.operation]}</span></div>
        <p>{item.client_name}</p>
        <dl><dt>Planned date</dt><dd>{item.operation==='move'?`${dateLabel(item.previous_planned_date)} → `:''}{dateLabel(item.planned_date)}</dd>
        <dt>Role / task type</dt><dd>{item.work_role} / {item.task_type}</dd>
        {item.template_name&&<><dt>Template</dt><dd>{item.template_name}{item.template_policy==='mandatory'?' (mandatory)':''}</dd></>}
        {item.bank_account_id&&<><dt>Bank account</dt><dd>{item.bank_account_label} <small>({item.bank_account_id})</small></dd></>}
        <dt>Work period</dt><dd>{periodLabel(item.period)}{item.period_required_at_completion&&!item.period?' (required at completion)':''}</dd>
        {item.metric_label&&<><dt>Completion count</dt><dd>{item.metric_label} (required by task)</dd></>}
        {item.karbon_title&&<><dt>Karbon work</dt><dd>{item.karbon_title} · {item.karbon_status} · {item.karbon_work_type}</dd></>}
        {item.deadline&&<><dt>Deadline</dt><dd>{item.deadline}{item.after_deadline?' (planned after deadline)':''}</dd></>}
        {item.original_deadline&&item.original_deadline!==item.deadline&&<><dt>Original linked deadline</dt><dd>{item.original_deadline} (unchanged)</dd></>}
        {item.previous_task_id&&<><dt>Previous task</dt><dd>{item.previous_task_id} · submitted time retained</dd></>}
        </dl>
      </article>)}</div>}
      {proposal?.status==='awaiting_confirmation'&&<footer className="mcp-proposal-footer">
        <p>ClockBook will recheck permissions, requirements and current work before applying the complete proposal.</p>
        {requiresOutstanding&&<label><input type="checkbox" checked={outstanding} disabled={busy} onChange={e=>setOutstanding(e.target.checked)}/> I confirm the listed Karbon work still needs to be performed.</label>}
        {requiresLate&&<label><input type="checkbox" checked={late} disabled={busy} onChange={e=>setLate(e.target.checked)}/> I accept the planned dates that are after their deadlines.</label>}
        <button type="button" className="cb-btn cb-btn-primary" disabled={busy||(requiresOutstanding&&!outstanding)||(requiresLate&&!late)} onClick={approve}>{busy?'Checking and applying…':`Approve ${proposal.items.length} action(s)`}</button>
      </footer>}
    </dialog>
  </>;
}
