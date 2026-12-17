// Pure browser list helpers. A row index is meaningful only with its proposal digest.
import {weekDays,shiftDay} from './workweekDates.js';

export function isReviewWeekend(day){
  if(!day)return false;
  const weekday=new Date(day+'T12:00:00Z').getUTCDay();
  return weekday===0||weekday===6;
}

// A display filter only; the complete calendar range is retained so that
// weekend work isn't confused with work on a different week.
export function reviewCalendar(week,following=false,weekends=false){
  const current=weekDays(week),next=weekDays(shiftDay(week,7));
  const calendarDays=following?[...current,...next]:current;
  const visible=days=>weekends?days:days.slice(0,5);
  const currentDays=visible(current),followingDays=visible(next);
  return {currentDays,followingDays,calendarDays,
    shownDays:following?[...currentDays,...followingDays]:currentDays,
    hiddenWeekendDays:weekends?[]:calendarDays.filter(isReviewWeekend)};
}

export function reviewDraftCounts(rows,selected){
  const keys=new Set(selected);
  return {tasks:rows.length,selectedTasks:rows.filter(r=>keys.has(r.key)).length,
    proposals:new Set(rows.map(r=>r.proposal.proposal_id)).size};
}

export const rowKey=(id,index)=>id+':'+index;
export function flattenDrafts(proposals){
  return proposals.flatMap(p=>(p.items||[]).map((item,index)=>({
    ...item,index,key:rowKey(p.proposal_id,index),proposal:p,
    group:rowKey(p.proposal_id,p.groups?.[index]??index)
  })));
}
export function expandSelection(rows,keys){
  const chosen=new Set(keys), groups=new Set(rows.filter(r=>chosen.has(r.key)).map(r=>r.group));
  return rows.filter(r=>groups.has(r.group)).map(r=>r.key);
}
export function affectedProposals(rows,keys){
  const selected=new Set(expandSelection(rows,keys));
  return [...new Set(rows.filter(r=>selected.has(r.key)).map(r=>r.proposal))].map(p=>({
    proposal:p, selected:rows.filter(r=>r.proposal===p&&selected.has(r.key)),
    all:rows.filter(r=>r.proposal===p)
  }));
}
export const selectionItems=rows=>rows.map(r=>({index:r.index,planned_date:r.planned_date??null}));


// Closure is a separate normal Karbon action. Use only a freshly retrieved
// current status and the employee's existing browser permission.
export function karbonCloseRequest(fresh,key){
  const row=fresh?.items?.find(r=>r.work_key===key);
  if(!fresh?.available||!fresh.allow_status_changes||!row||!row.status)return null;
  return {work_key:key,status:'Completed',expected_status:row.status,
    expected_secondary:row.secondary_status??null,secondary_status:null,confirm_clear_secondary:true};
}

// The normal Planner's queued backlog remains the source of existing work.
// Only actual work-item links may group rows; names/periods are not identities.
// This is a presentation aid, not authorization: the draft endpoint rechecks
// ownership, every queued sibling, status, linked Karbon work and dates.
const excludedExistingType=t=>['helping/training','helping','learning & development','non-billable: colleague meeting'].includes(String(t.task_type||'').trim().toLowerCase());
const isEligibleExisting=t=>t.status==='todo'&&!t.submitted_at&&!t.submitted_by_id&&!t.segments?.some(s=>!s.end)&&!t.helped_member_id&&!t.source_calendar_event_id&&!excludedExistingType(t);
export function existingWorkGroups(tasks,index,ownerId,drafts,groupingReady=true){
  const queued=new Map(tasks.filter(t=>t.owner_id===ownerId&&t.status==='todo').map(t=>[t.id,t]));
  const pending=new Set(drafts.filter(r=>r.operation==='move').map(r=>r.task_id));
  const found=new Map();
  for(const t of queued.values()){
    if(pending.has(t.id))continue;
    const parent=index.get(t.id), validParent=parent?.clientId===t.client_id?parent:null;
    const key=validParent?'work:'+validParent.id:'task:'+t.id;
    if(found.has(key))continue;
    const members=validParent?[...new Map([t,...validParent.links.map(l=>queued.get(l.id)).filter(Boolean)].map(x=>[x.id,x])).values()]:[t];
    const available=members.filter(x=>!x.execution_date&&!pending.has(x.id));
    // A partial/ambiguous relationship must not be treated as standalone.
    let reason='';
    if(!groupingReady)reason='Loading Planner work links';
    else if(index.has(t.id)&&!validParent)reason='Unverified work link. Use My work.';
    else if(validParent&&(validParent.links.some(l=>l.status==='todo'&&!queued.has(l.id))||members.some(x=>x.client_id!==t.client_id||index.get(x.id)?.id!==validParent.id)))reason='Incomplete work group. Use My work.';
    else if(members.some(x=>pending.has(x.id)))reason='Linked work already has a pending draft.';
    else if(members.some(x=>!isEligibleExisting(x)))reason='Not eligible for proposal planning. Use My work.';
    else if(members.length>10)reason='More than ten linked tasks. Use My work.';
    found.set(key,{key,parent:validParent,clientName:t.client_name,name:validParent?.name||t.name,members,available,
      scheduled:members.filter(x=>x.execution_date),deadline:validParent?.dueDate||null,reason});
  }
  return [...found.values()].sort((a,b)=>(a.clientName||'').localeCompare(b.clientName||'')||(a.name||'').localeCompare(b.name||'')||a.key.localeCompare(b.key));
}

// Maintain the available-work subset for the backlog; dated queued tasks
// use the same validated grouping and proposal preparation.
export function availableWorkGroups(tasks,index,ownerId,drafts,groupingReady=true){
  return existingWorkGroups(tasks,index,ownerId,drafts,groupingReady).filter(g=>g.available.length);
}
export function indexExistingMoveGroups(groups){
  const byTask=new Map();
  for(const g of groups)for(const task of g.members){
    if(byTask.has(task.id)&&byTask.get(task.id)?.key!==g.key)byTask.set(task.id,null);
    else if(!byTask.has(task.id))byTask.set(task.id,g);
  }
  return byTask;
}

// Never split a linked group across proposals. Bulk drag packs up to ten
// individual tasks per server proposal, using their exact original dates.
export function packAvailableMoves(groups,keys,day){
  const chosen=new Set(keys), selected=groups.filter(g=>chosen.has(g.key));
  if(!day||selected.length!==chosen.size||selected.some(g=>g.reason||!g.members.length||g.members.length>10))return [];
  const target=day==='available'?null:day;
  const batches=[], ids=new Set();
  let batch=[];
  for(const g of selected){
    if(g.members.some(t=>ids.has(t.id)))return [];
    // An unchanged group needs no proposal, but if any sibling changes,
    // include the entire queued group so the server can validate the move.
    if(g.members.every(t=>(t.execution_date||null)===target)){for(const t of g.members)ids.add(t.id);continue;}
    if(batch.length+g.members.length>10){batches.push(batch);batch=[];}
    for(const t of g.members){ids.add(t.id);batch.push({task_id:t.id,expected_planned_date:t.execution_date||null,new_planned_date:target});}
  }
  if(batch.length)batches.push(batch);
  return batches;
}

// Returning a draft of originally unplanned work to Available work cancels
// that move rather than creating a no-op approval or hiding the original task.
export function returnedAvailableKeys(rows,keys,destination){
  if(destination!=='available')return new Set();
  const chosen=new Set(expandSelection(rows,keys)), groups=new Map();
  for(const row of rows){if(chosen.has(row.key)){if(!groups.has(row.group))groups.set(row.group,[]);groups.get(row.group).push(row);}}
  return new Set([...groups.values()].filter(g=>g.every(r=>r.operation==='move'&&!r.previous_planned_date)).flatMap(g=>g.map(r=>r.key)));
}

// Client grouping is presentation only. Keep the original proposal row keys
// and the real available-work group keys, and never merge clients by name.
export function groupReviewClients(drafts,available=[],existing=[]){
  const clients=new Map();
  function add(kind,row,id,name,fallback){
    const key=JSON.stringify(id?['client',id]:['unassigned',kind,fallback]);
    if(!clients.has(key))clients.set(key,{key,name:name||'Unassigned client',drafts:[],available:[],existing:[]});
    clients.get(key)[kind].push(row);
  }
  for(const row of drafts)add('drafts',row,row.client_id,row.client_name,row.key);
  for(const row of available)add('available',row,row.available[0]?.client_id||row.members[0]?.client_id,row.clientName,row.key);
  for(const row of existing)add('existing',row,row.client_id,row.client_name,row.id);
  return [...clients.values()].sort((a,b)=>a.name.localeCompare(b.name)||a.key.localeCompare(b.key));
}
export function reviewClientSelection(client,allRows,selected,availableSelected,existingMoveByTask=new Map()){
  const draftKeys=expandSelection(allRows,client.drafts.map(r=>r.key));
  const availableKeys=[...new Set([...client.available,...client.existing.map(t=>existingMoveByTask.get(t.id))]
    .filter(g=>g&&!g.reason).map(g=>g.key))];
  const total=draftKeys.length+availableKeys.length;
  const checked=draftKeys.filter(k=>selected.includes(k)).length+availableKeys.filter(k=>availableSelected.includes(k)).length;
  return {draftKeys,availableKeys,allChecked:total>0&&checked===total,partial:checked>0&&checked<total,eligible:total>0};
}

// Display groups within the current client/date only, without altering the
// proposal or existing-work group identities used by selection and approval.
export function groupReviewWorkRows(items,linkedKey){
  const groups=new Map();
  for(const item of items){
    const link=linkedKey(item);
    const key=JSON.stringify(link?['linked',link]:['task',item.key??item.id]);
    if(!groups.has(key))groups.set(key,{key,linked:!!link,items:[]});
    groups.get(key).items.push(item);
  }
  return [...groups.values()];
}
