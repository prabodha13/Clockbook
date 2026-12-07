const columns = [
  ['capacity_seconds','Working capacity (hours)'],['target_seconds','Recorded target (hours)'],
  ['recorded_seconds','Recorded (hours)'],['automatic_seconds','Automatic (hours)'],
  ['recovered_seconds','Recovered (hours)'],['manual_seconds','Manual (hours)'],
  ['active_seconds','Net working presence (hours)'],['unallocated_seconds','Unallocated (hours)'],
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
export function printActivityReport(report, filters, buckets, grouping, value, format, periodLabel) {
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
      .cb-trends-bars{display:grid;gap:4px;} .cb-trends-bar-row{display:grid;grid-template-columns:95px minmax(0,1fr) 100px;gap:8px;align-items:center;break-inside:avoid;} .cb-trends-bar-date small{display:block;} .cb-trends-bar-hours{width:76px;text-align:right;white-space:nowrap;} .cb-trends-bar-percent,.cb-trends-bar-header>span:last-child{text-align:right;} .cb-trends-bar-header{font-weight:bold;} .cb-trends-legend{display:flex;gap:15px;margin:6px 0;} .cb-trends-legend span{display:inline-flex;align-items:center;gap:5px;} .cb-trends-plot svg{width:100%!important;height:auto!important;max-width:100%!important;} .cb-trends-plot{break-inside:avoid;} .cb-trends-tooltip{display:none;} .cb-trends-graph-mode{font-weight:bold;} .cb-trends-bars-heading{display:block;} .cb-print-chart{break-before:page;break-inside:avoid;} .cb-print-chart svg{display:block;width:100%;height:auto;} .cb-print-chart table{font-size:10px;margin-top:10px;} .cb-print-chart th:first-child{width:25%;} .cb-print-chart th:last-child{width:auto;} .cb-print-chart h2{font-size:16px;margin:0 0 6px;} *{-webkit-print-color-adjust:exact;print-color-adjust:exact;}`;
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
    clone.querySelectorAll('[data-print-trend-graph]').forEach(n=>n.remove());
    doc.body.appendChild(doc.importNode(clone,true));
    appendPrintGraphs(doc, buckets, grouping, value, format, periodLabel);
    win.addEventListener('afterprint',cleanup,{once:true});
    win.focus();win.print();
  } catch(error) {cleanup();throw error;}
}

// Fixed print geometry, with at most seven periods per landscape page.
// Labels occupy disjoint rectangles and never obscure another marker.
export function printLabelLayout(points, width=1040, height=290) {
  const boxes=[];
  return points.map(p=>{
    const w=p.label.length*7.5+10, h=18;
    for(const dy of [-18,18,-36,36,-54,54,-72,72,-90,90]) {
      const x=p.x-w/2, y=p.y+dy-h/2;
      if(x<2||x+w>width-2||y<2||y+h>height-32) continue;
      if(boxes.some(b=>x<b.x+b.w+3&&x+w+3>b.x&&y<b.y+b.h+3&&y+h+3>b.y)) continue;
      if(points.some(q=>q.x>x-5&&q.x<x+w+5&&q.y>y-5&&q.y<y+h+5)) continue;
      const box={x,y,w,h};boxes.push(box);return {...p,w,h,dy,box};
    }
    return null; // Exact value remains in the table below the graph.
  });
}
const printSeries={
  hours:[['Target','target_seconds','#8092a3'],['Recorded','recorded_seconds','#348563'],['Inactivity','inactivity_seconds','#b47732']],
  percentage:[['Target','target_seconds','#8092a3'],['Target achieved','recorded_seconds','#348563']],
  utilisation:[['Expected overall','target_seconds','#8092a3'],['Overall utilisation','recorded_seconds','#348563'],['Expected billable','billable_target_seconds','#a76c9c'],['Billable utilisation','billable_seconds','#4779ae']]
};
export function appendPrintGraphs(doc,buckets,grouping,value,format,periodLabel) {
  if(!buckets?.length) return;
  const ns='http://www.w3.org/2000/svg';
  const el=(tag,text,parent)=>{const n=doc.createElement(tag);if(text!=null)n.textContent=text;if(parent)parent.appendChild(n);return n;};
  const svgEl=(tag,attrs,parent,text)=>{const n=doc.createElementNS(ns,tag);for(const [k,v] of Object.entries(attrs))n.setAttribute(k,String(v));if(text!=null)n.textContent=text;parent.appendChild(n);return n;};
  for(const [mode,series] of Object.entries(printSeries)) {
    const max=Math.max(mode==='hours'?3600:100,...buckets.flatMap(r=>series.map(([,k])=>value(r,k,mode)??0)));
    for(let start=0;start<buckets.length;start+=7) {
      const rows=buckets.slice(start,start+7), section=el('section',null,doc.body);section.className='cb-print-chart';
      el('h2',`Historical trend - ${mode[0].toUpperCase()+mode.slice(1)} (${Math.floor(start/7)+1}/${Math.ceil(buckets.length/7)})`,section);
      el('p',`${periodLabel(rows[0].key,grouping)} to ${periodLabel(rows.at(-1).key,grouping)}. Missing values are gaps; exact values are listed below.`,section);
      const legend=el('div',null,section);legend.className='cb-trends-legend';
      for(const [label,,color] of series){const n=el('span',label,legend);n.style.color=color;}
      const svg=svgEl('svg',{viewBox:'0 0 1040 290',role:'img','aria-label':`Historical trend ${mode}`},section);
      const x=i=>rows.length===1?550:95+i*865/(rows.length-1), y=v=>220-v/max*155;
      for(let i=0;i<=4;i++){const v=max*i/4;svgEl('line',{x1:65,x2:985,y1:y(v),y2:y(v),stroke:'#d8dfda'},svg);svgEl('text',{x:58,y:y(v)+4,'text-anchor':'end','font-size':11,fill:'#576660'},svg,mode==='hours'?`${(v/3600).toFixed(1)}h`:`${v.toFixed(1)}%`);}
      rows.forEach((r,i)=>svgEl('text',{x:x(i),y:280,'text-anchor':'middle','font-size':11,fill:'#576660'},svg,periodLabel(r.key,grouping)));
      const points=[];
      for(const [label,k,color] of series){let drawing=false,d='';rows.forEach((r,i)=>{const v=value(r,k,mode);if(v==null||!Number.isFinite(v)){drawing=false;return;}d+=`${drawing?'L':'M'}${x(i)} ${y(v)} `;drawing=true;points.push({x:x(i),y:y(v),label:format(v,mode),color});});svgEl('path',{d,fill:'none',stroke:color,'stroke-width':2},svg);}
      for(const p of points)svgEl('circle',{cx:p.x,cy:p.y,r:3,fill:p.color},svg);
      for(const p of printLabelLayout(points)){if(!p)continue;svgEl('line',{x1:p.x,x2:p.x,y1:p.y,y2:p.y+p.dy-(p.dy>0?9:-9),stroke:p.color,'stroke-width':0.7},svg);svgEl('rect',{x:p.x-p.w/2,y:p.y+p.dy-9,width:p.w,height:18,rx:3,fill:'white'},svg);svgEl('text',{x:p.x,y:p.y+p.dy+4,'text-anchor':'middle','font-size':12,fill:p.color,'font-weight':600},svg,p.label);}
      const table=el('table',null,section), head=el('thead',null,table), tr=el('tr',null,head);el('th','Period',tr);series.forEach(([label])=>el('th',label,tr));const body=el('tbody',null,table);
      for(const r of rows){const row=el('tr',null,body);el('td',periodLabel(r.key,grouping),row);for(const [,k] of series){const v=value(r,k,mode);el('td',v==null&&k==='inactivity_seconds'&&r.unassessedPartial?'Not assessed - partial-day leave':format(v,mode),row);}}
    }
  }
}
