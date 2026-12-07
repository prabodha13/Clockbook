const columns = [
  ['capacity_seconds','Working capacity (hours)'],['target_seconds','Recorded target (hours)'],
  ['recorded_seconds','Recorded (hours)'],['automatic_seconds','Automatic (hours)'],
  ['recovered_seconds','Recovered (hours)'],['manual_seconds','Manual (hours)'],
  ['active_seconds','Active presence (hours)'],['unallocated_seconds','Unallocated (hours)'],
  ['inactivity_seconds','Inactivity (hours)'],['locked_seconds','Locked (hours)'],
  ['billable_seconds','Billable (hours)'],['non_billable_seconds','Non-billable (hours)'],['unclassified_seconds','Unclassified (hours)'],
];
const quote = value => '"'+String(value??'').replace(/^[\s\u0000-\u001f]*[=+@-]/,"'$&").replace(/"/g,'""')+'"';
export function activityTrendCsv(rows,people) {
  const names=new Map(people.map(p=>[p.id,p.name]));
  const header=['Employee','Date','Expected utilisation (%)',...columns.map(c=>c[1]),'Presence observed','Partial leave','Day scope','Overall utilisation (%)','Billable utilisation (%)','Expected billable utilisation (%)','Billable target (hours)'];
  const lines=rows.map(r=>{
    const day=new Date(`${r.date}T00:00:00Z`).getUTCDay();
    return [quote(names.get(r.member_id)||''),quote(r.date),r.utilisation==null?'':Number(r.utilisation).toFixed(1),...columns.map(([k])=>r[k]==null?'':Number(r[k]/3600).toFixed(2)),r.observed==null?'':r.observed?'Yes':'No',r.partial_leave==null?'':r.partial_leave?'Yes':'No',quote(day>=1&&day<=5&&r.capacity_seconds>0?'Scheduled working day':'Non-working day'),...['recorded_seconds','billable_seconds'].map(k=>r.capacity_seconds>0&&r[k]!=null?(100*r[k]/r.capacity_seconds).toFixed(1):''),r.billable_utilisation_target==null?'':Number(r.billable_utilisation_target).toFixed(1),r.billable_target_seconds==null?'':Number(r.billable_target_seconds/3600).toFixed(2)].join(',');
  });
  return '\uFEFF'+[header.map(quote).join(','),...lines].join('\r\n');
}
// Print only the authorised, currently rendered report. No new fetch, server storage or external service.
export function printActivityReport(report, filters) {
  if (!report) return;
  const frame=document.createElement('iframe');
  frame.title='Activity and Time Trends print preview';
  frame.style.cssText='position:fixed;left:-10000px;top:0;width:1100px;height:800px;border:0;';
  document.body.appendChild(frame);
  const doc=frame.contentDocument, win=frame.contentWindow;
  const cleanup=()=>frame.remove();
  try {
    doc.title='ClockBook Activity & Time Trends';
    const style=doc.createElement('style');
    style.textContent=`@page { size:A4 landscape; margin:10mm; }
      * {box-sizing:border-box;} body {margin:0;color:#182621;background:white;font:10px Arial,sans-serif;--line:#d8dfda;--ink-soft:#576660;--paper:#f5f7f5;--surface:#fff;--green:#245b48;}
      h1{font-size:18px;margin:0 0 8px;color:#245b48;} .cb-page-title{font-size:16px;font-weight:bold;} .cb-hint{font-size:9px;color:#576660;line-height:1.4;margin:5px 0;} .cb-trends-report{display:block;} .cb-trends-report>*{margin-bottom:10px;} h3{font-size:13px;margin:8px 0;break-after:avoid;}
      .cb-trends-stats{display:grid;grid-template-columns:repeat(6,minmax(0,1fr));gap:6px;break-inside:avoid;} .cb-trends-stat{padding:7px;border:1px solid #d8dfda;border-radius:4px;} .cb-stat-num{display:block;font-size:13px;margin-top:3px;}
      .cb-trends-summary{display:grid;grid-template-columns:1fr 1.4fr 1fr;align-items:start;gap:8px;break-inside:avoid;} .cb-trends-metric-group{border:1px solid #d8dfda;padding:8px;border-radius:5px;} .cb-trends-metric-group .cb-trends-stats{grid-template-columns:repeat(2,minmax(0,1fr));} .cb-trends-metric-group h3{margin-top:0;} .cb-trends-stat-primary .cb-stat-num{color:#245b48;} .cb-trends-billing-mix{display:flex;height:6px;overflow:hidden;margin-top:5px;} .cb-trends-billing-legend{display:flex;flex-wrap:wrap;gap:4px 8px;margin-top:5px;font-size:9px;color:#576660;} .cb-trends-billing-legend>span{display:inline-flex;align-items:center;gap:4px;} .cb-trends-billing-legend i{display:inline-block;width:7px;height:7px;border-radius:2px;flex-shrink:0;} .cb-trends-mix-billable{background:#348365;} .cb-trends-mix-nonbillable{background:#91a7b8;} .cb-trends-mix-unclassified{background:#c7c9cc;} .cb-trends-table-frame,.cb-trends-table-scroll,.cb-trends-plot{overflow:visible!important;width:100%!important;max-width:100%!important;} table{width:100%!important;min-width:0!important;table-layout:fixed;border-collapse:collapse;font-size:8px;} thead{display:table-header-group;} tr{break-inside:avoid;} th,td{padding:4px 3px!important;border-bottom:1px solid #d8dfda;text-align:left;white-space:normal!important;overflow-wrap:anywhere;position:static!important;min-width:0!important;max-width:none!important;} th{background:#f5f7f5;} th:first-child{width:10%;} th:last-child{width:9%;}
      .cb-trends-bars{display:grid;gap:4px;} .cb-trends-bar-row{display:grid;grid-template-columns:95px minmax(0,1fr) 100px;gap:8px;align-items:center;break-inside:avoid;} .cb-trends-bar-date small{display:block;} .cb-trends-bar-hours{width:76px;text-align:right;white-space:nowrap;} .cb-trends-bar-percent,.cb-trends-bar-header>span:last-child{text-align:right;} .cb-trends-bar-header{font-weight:bold;} .cb-trends-legend{display:flex;gap:15px;margin:6px 0;} .cb-trends-legend span{display:inline-flex;align-items:center;gap:5px;} .cb-trends-plot svg{width:100%!important;height:auto!important;max-width:100%!important;} .cb-trends-plot{break-inside:avoid;} .cb-trends-tooltip{display:none;} .cb-trends-graph-mode{font-weight:bold;} .cb-trends-bars-heading{display:block;} *{-webkit-print-color-adjust:exact;print-color-adjust:exact;}`;
    doc.head.appendChild(style);
    const title=doc.createElement('h1');title.textContent='ClockBook';doc.body.appendChild(title);
    const metadata=doc.createElement('p');metadata.textContent=`${filters.from} to ${filters.to} | ${filters.pod} | ${filters.employee} | ${filters.group}`;doc.body.appendChild(metadata);
    const clone=report.cloneNode(true);
    clone.querySelectorAll('.cb-trends-filter-panel,.cb-trends-export,.cb-trends-filters,.cb-trends-sort,.cb-trends-scroll-top,.cb-trends-tooltip').forEach(n=>n.remove());
    clone.querySelectorAll('.cb-trends-graph-mode button,.cb-trends-legend button').forEach(n=>{
      if(n.getAttribute('aria-pressed')!=='true'){n.remove();return;}
      const label=clone.ownerDocument.createElement('span');while(n.firstChild)label.appendChild(n.firstChild);n.replaceWith(label);
    });
    clone.querySelectorAll('button,input,select,svg rect[role="button"],svg line[stroke-dasharray]').forEach(n=>n.remove());
    doc.body.appendChild(doc.importNode(clone,true));
    win.addEventListener('afterprint',cleanup,{once:true});
    win.focus();win.print();
  } catch(error) {cleanup();throw error;}
}
