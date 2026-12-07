import { printLabelLayout } from './activityTrendExport.js';
import { workloadHours } from './clientWorkloadReport.js';
const formatter=(value,unit)=>value==null?'N/A':unit==='hours'?workloadHours(value*3600):unit==='minutes'?`${Number(value).toFixed(2)} min`:Number(value).toLocaleString(undefined,{maximumFractionDigits:2});
export function printClientWorkload(report, metadata) {
  const frame=document.createElement('iframe');
  frame.title='Client Workload & Efficiency print preview';
  frame.style.cssText='position:fixed;left:-10000px;top:0;width:1100px;height:800px;border:0;';
  document.body.appendChild(frame);
  const doc=frame.contentDocument,win=frame.contentWindow;
  const cleanup=()=>frame.remove();
  try {
    doc.title='ClockBook Client Workload & Efficiency';
    const style=doc.createElement('style');
    style.textContent=`@page{size:A4 landscape;margin:10mm} *{box-sizing:border-box;print-color-adjust:exact;-webkit-print-color-adjust:exact} body{font:10px Arial,sans-serif;color:#182621;margin:0;--line:#d8dfda;--ink-soft:#576660;--ink:#182621;--paper:#f5f7f5;--surface:white;--green:#245b48} h1{font-size:18px;color:#245b48} h2,.cb-page-title{font-size:15px;font-weight:bold} h3{font-size:13px;break-after:avoid} .cb-hint,.cb-page-sub{color:#576660;font-size:9px;margin:5px 0} .cb-workload-report>*{margin-bottom:10px} .cb-trends-summary{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px;break-inside:avoid} .cb-trends-metric-group{border:1px solid #d8dfda;border-radius:5px;padding:8px} .cb-trends-stats{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:5px} .cb-trends-stat{border:1px solid #d8dfda;border-radius:4px;padding:6px} .cb-stat-num{display:block;font-size:13px;margin-top:3px} table{width:100%;border-collapse:collapse;font-size:9px} th,td{padding:5px 4px;border-bottom:1px solid #d8dfda;text-align:left;vertical-align:top;overflow-wrap:break-word} th{background:#f5f7f5} .num{text-align:right} thead{display:table-header-group} tr{break-inside:avoid} .cb-workload-print-chart{break-before:page} .cb-workload-print-chart svg{display:block;width:100%;height:auto;margin-bottom:12px} .cb-workload-print-chart h2{margin:0 0 8px} .cb-workload-print-legend{display:flex;flex-wrap:wrap;gap:10px;margin:8px 0} .cb-workload-print-legend span{font-weight:bold} .cb-workload-table{overflow:visible!important} .cb-tmpl-card{border:0!important} .cb-workload-title-link{font-weight:600}`;
    doc.head.appendChild(style);
    const el=(tag,text,parent)=>{const n=doc.createElement(tag);if(text!=null)n.textContent=text;if(parent)parent.appendChild(n);return n;};
    el('h1','ClockBook',doc.body);el('p',metadata,doc.body);
    const clone=report.cloneNode(true);
    const charts=[...clone.querySelectorAll('[data-workload-chart]')].map(n=>JSON.parse(n.dataset.workloadChart));
    clone.querySelectorAll('[data-workload-chart],.cb-workload-controls,.cb-trends-filter-panel,.cb-trends-export,.cb-workload-sort,.cb-workload-scroll-top').forEach(n=>n.remove());
    clone.querySelectorAll('button,input,select').forEach(n=>{if(n.classList.contains('cb-workload-title-link')){const span=doc.createElement('span');span.textContent=n.textContent;n.replaceWith(span);}else n.remove();});
    doc.body.appendChild(doc.importNode(clone,true));
    const ns='http://www.w3.org/2000/svg';
    const svgEl=(tag,attrs,parent,text)=>{const n=doc.createElementNS(ns,tag);for(const [k,v] of Object.entries(attrs))n.setAttribute(k,String(v));if(text!=null)n.textContent=text;parent.appendChild(n);return n;};
    for(const chart of charts){
      if(!chart.periods.length)continue;
      const values=chart.series.flatMap(s=>s.values).filter(v=>v!=null&&Number.isFinite(v));
      const lo=Math.min(0,...values),hi=Math.max(1,...values),span=hi-lo||1;
      for(let start=0;start<chart.periods.length;start+=7){
        const periods=chart.periods.slice(start,start+7),series=chart.series.map(s=>({...s,values:s.values.slice(start,start+7)}));
        const section=el('section',null,doc.body);section.className='cb-workload-print-chart';
        el('h2',`${chart.title} (${Math.floor(start/7)+1}/${Math.ceil(chart.periods.length/7)})`,section);
        el('p','Exact values below; N/A indicates unavailable data.',section);
        const legend=el('div',null,section);legend.className='cb-workload-print-legend';for(const s of series){const n=el('span',s.label,legend);n.style.color=s.color;}
        const svg=svgEl('svg',{viewBox:'0 0 1040 320',role:'img','aria-label':chart.title},section);
        const x=i=>90+(periods.length===1?430:i*860/(periods.length-1)),y=v=>65+(hi-v)/span*175;
        for(let i=0;i<=4;i++){const v=lo+span*i/4;svgEl('line',{x1:65,x2:980,y1:y(v),y2:y(v),stroke:'#d8dfda'},svg);svgEl('text',{x:56,y:y(v)+4,'text-anchor':'end','font-size':10,fill:'#576660'},svg,formatter(v,chart.unit));}
        const points=[];
        series.forEach(s=>{let path='',open=false;s.values.forEach((v,i)=>{if(v==null||!Number.isFinite(v)){open=false;return;}path+=`${open?' L':' M'}${x(i)},${y(v)}`;open=true;points.push({x:x(i),y:y(v),label:formatter(v,chart.unit),color:s.color});});svgEl('path',{d:path,fill:'none',stroke:s.color,'stroke-width':2},svg);});
        points.forEach(p=>svgEl('circle',{cx:p.x,cy:p.y,r:3,fill:p.color},svg));
        printLabelLayout(points,1040,320).filter(Boolean).forEach(p=>{svgEl('line',{x1:p.x,y1:p.y,x2:p.x,y2:p.y+p.dy,stroke:p.color,'stroke-width':.6},svg);svgEl('rect',{x:p.box.x,y:p.box.y,width:p.w,height:p.h,fill:'white','fill-opacity':.95},svg);svgEl('text',{x:p.x,y:p.y+p.dy+4,'text-anchor':'middle','font-size':11,'font-weight':600,fill:p.color},svg,p.label);});
        periods.forEach((p,i)=>svgEl('text',{x:x(i),y:303,'text-anchor':'middle','font-size':11,fill:'#576660'},svg,p));
        const table=el('table',null,section),head=el('thead',null,table),hr=el('tr',null,head);
        // Wide account sets use a long-form table instead of squeezing columns.
        const wide=series.length>6;
        (wide?['Period','Series','Value']:['Period',...series.map(s=>s.label)]).forEach(label=>el('th',label,hr));
        const tbody=el('tbody',null,table);periods.forEach((p,i)=>{if(wide){series.forEach(s=>{const tr=el('tr',null,tbody);el('td',p,tr);el('td',s.label,tr);el('td',formatter(s.values[i],chart.unit),tr);});}else{const tr=el('tr',null,tbody);el('td',p,tr);series.forEach(s=>el('td',formatter(s.values[i],chart.unit),tr));}});
      }
    }
    win.addEventListener('afterprint',cleanup,{once:true});win.focus();win.print();
  }catch(err){cleanup();throw err;}
}
