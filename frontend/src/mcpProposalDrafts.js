// Pure browser list helpers. A row index is meaningful only with its proposal digest.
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
