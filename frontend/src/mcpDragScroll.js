// Native drag events only carry work already in the employee's local drag
// session. All write/approval checks remain in McpProposalReview and the API.
const DATE=/^\d{4}-\d{2}-\d{2}$/;
export function canDropOnDay(day,today,kind,existingCanReturn=false){
  return (kind==='draft'||kind==='existing'||kind==='mixed')&&
    (day==='available'?kind==='draft'||existingCanReturn:!!day&&DATE.test(day)&&day>=today);
}
export function dayFromTarget(list,target){
  const lane=target?.closest?.('[data-mcp-day]');
  return lane&&list?.contains(lane)?lane.dataset.mcpDay:'';
}

// Scroll faster as the pointer nears the edge. A small region just outside
// the list is included so the pointer can sit on the edge while dragging.
export function edgeScrollSpeed(y,top,bottom,max=24){
  if(!Number.isFinite(y)||bottom<=top||y<top-28||y>bottom+28)return 0;
  // A generous activation band avoids requiring pixel-perfect edge hovering.
  const edge=Math.min(150,(bottom-top)*0.35);
  const upper=top+edge,lower=bottom-edge;
  if(y<upper)return -Math.ceil(max*Math.min(1,(upper-y)/edge)**2);
  if(y>lower)return Math.ceil(max*Math.min(1,(y-lower)/edge)**2);
  return 0;
}
const clips=value=>/^(auto|scroll|overlay|hidden|clip)$/.test(value);
const canScroll=value=>/^(auto|scroll|overlay)$/.test(value);

// The review list is normally the scrolling element. At short viewport sizes
// the existing Planner layout may instead scroll one of its parent containers.
export function visibleDragArea(list,host){
  const rect=list.getBoundingClientRect();
  const area={top:Math.max(0,rect.top),bottom:Math.min(host.innerHeight,rect.bottom),
    left:Math.max(0,rect.left),right:Math.min(host.innerWidth,rect.right)};
  for(let el=list.parentElement;el;el=el.parentElement){
    const style=host.getComputedStyle(el),r=el.getBoundingClientRect();
    if(clips(style.overflowY)){area.top=Math.max(area.top,r.top);area.bottom=Math.min(area.bottom,r.bottom);}
    if(clips(style.overflowX)){area.left=Math.max(area.left,r.left);area.right=Math.min(area.right,r.right);}
  }
  return area;
}
export function scrollDragFrame(list,point,host,scale=1){
  if(!list||!point)return 0;
  const area=visibleDragArea(list,host);
  if(point.x<area.left||point.x>area.right)return 0;
  const speed=edgeScrollSpeed(point.y,area.top,area.bottom);
  if(!speed)return 0;
  const root=host.document.scrollingElement;
  const candidates=[];
  for(let el=list;el;el=el.parentElement){
    if(canScroll(host.getComputedStyle(el).overflowY)||el===root)candidates.push(el);
  }
  if(root&&!candidates.includes(root))candidates.push(root);
  for(const el of candidates){
    const before=el.scrollTop,limit=Math.max(0,el.scrollHeight-el.clientHeight);
    const desired=Math.max(0,Math.min(limit,before+speed*scale));
    if(desired===before)continue;
    el.scrollTop=desired;
    // Some outer elements cannot actually scroll. Continue to the next one.
    if(el.scrollTop!==before)return el.scrollTop-before;
  }
  return 0;
}

// Re-hit-test every animation frame while dragging, including when the
// pointer is still. Newly revealed day sections become highlighted instantly.
export function createDragScroller({getList,onHover,onCancel,resolveTarget=dayFromTarget,host=window}){
  let active=false,point=null,frame=null,lastTime=null,hover='';
  const publish=day=>{if(day!==hover){hover=day;onHover(day);}};
  const hit=()=>{
    if(!point){publish('');return;}
    publish(resolveTarget(getList(),host.document.elementFromPoint(point.x,point.y),point));
  };
  function tick(time){
    frame=null;
    if(!active||!point)return;
    const scale=lastTime===null?1:Math.max(.25,Math.min(2,(time-lastTime)/16.67));
    lastTime=time;
    scrollDragFrame(getList(),point,host,scale);
    hit();
    frame=host.requestAnimationFrame(tick);
  }
  function track(x,y){
    if(!active||!Number.isFinite(x)||!Number.isFinite(y))return;
    point={x,y};hit();
    if(frame===null)frame=host.requestAnimationFrame(tick);
  }
  function clearPoint(){
    point=null;lastTime=null;
    if(frame!==null){host.cancelAnimationFrame(frame);frame=null;}
    publish('');
  }
  function stop(){active=false;clearPoint();}
  function start(){stop();active=true;}
  const onDragOver=e=>track(e.clientX,e.clientY);
  const onDragLeave=e=>{
    if(active&&(e.clientX<0||e.clientY<0||e.clientX>=host.innerWidth||e.clientY>=host.innerHeight))clearPoint();
  };
  const onEnd=()=>{if(active){stop();onCancel();}};
  host.addEventListener('dragover',onDragOver,true);
  host.addEventListener('dragleave',onDragLeave,true);
  host.addEventListener('dragend',onEnd,true);
  host.addEventListener('blur',onEnd);
  return {start,stop,track,dispose(){stop();host.removeEventListener('dragover',onDragOver,true);
    host.removeEventListener('dragleave',onDragLeave,true);host.removeEventListener('dragend',onEnd,true);
    host.removeEventListener('blur',onEnd);}};
}
