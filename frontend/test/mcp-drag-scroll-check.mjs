import assert from 'node:assert/strict';
import {canDropOnDay,dayFromTarget,edgeScrollSpeed,visibleDragArea,scrollDragFrame,createDragScroller} from '../src/mcpDragScroll.js';

const today='2026-12-16';
assert.equal(canDropOnDay('2026-12-14',today,'draft'),false);
assert.equal(canDropOnDay('2026-12-16',today,'draft'),true);
assert.equal(canDropOnDay('2026-12-28',today,'existing'),true);
assert.equal(canDropOnDay('available',today,'draft'),true);
assert.equal(canDropOnDay('available',today,'existing'),false);
assert.equal(canDropOnDay('',today,'draft'),false);
assert.equal(canDropOnDay('2026-12-17',today,''),false);

assert.equal(edgeScrollSpeed(250,100,400),0);
assert(edgeScrollSpeed(103,100,400)<0);
assert(edgeScrollSpeed(180,100,400)<0); // well inside the upper scroll band
assert(edgeScrollSpeed(320,100,400)>0); // well inside the lower scroll band
assert.equal(edgeScrollSpeed(400,100,700),0); // central area stays stable
assert(edgeScrollSpeed(395,100,400)>edgeScrollSpeed(340,100,400));
assert.equal(edgeScrollSpeed(400,100,400),24);
assert.equal(edgeScrollSpeed(435,100,400),0);
assert.equal(edgeScrollSpeed(100,100,100),0);

const listeners=new Map(),frames=new Map();
let nextId=1,hit=null;
const node=(rect,scrollHeight,clientHeight,overflowY,parentElement=null)=>({
  rect,scrollHeight,clientHeight,scrollTop:0,parentElement,style:{overflowY,overflowX:'visible'},
  getBoundingClientRect(){return this.rect;},
});
const outer=node({top:50,bottom:450,left:0,right:800},1200,400,'auto');
const list=node({top:100,bottom:400,left:20,right:780},1000,300,'auto',outer);
const past={dataset:{mcpDay:'2026-12-14'}},future={dataset:{mcpDay:today}},foreign={dataset:{mcpDay:'2026-12-25'}};
list.contains=x=>x===past||x===future;
let hovered=[],cancelled=0;
const host={
  innerWidth:800,innerHeight:500,document:{scrollingElement:null,elementFromPoint(){return hit;}},
  getComputedStyle(el){return el.style;},
  requestAnimationFrame(fn){const id=nextId++;frames.set(id,fn);return id;},
  cancelAnimationFrame(id){frames.delete(id);},
  addEventListener(name,fn){listeners.set(name,fn);},
  removeEventListener(name,fn){assert.equal(listeners.get(name),fn);listeners.delete(name);},
};
const target=day=>({closest:()=>day});
assert.equal(dayFromTarget(list,target(past)),'2026-12-14');
assert.equal(dayFromTarget(list,target(foreign)),'');
assert.equal(dayFromTarget(list,null),'');
assert.deepEqual(visibleDragArea(list,host),{top:100,bottom:400,left:20,right:780});
assert.equal(scrollDragFrame(list,{x:5,y:395},host),0);
assert.equal(scrollDragFrame(list,{x:500,y:250},host),0);
assert(scrollDragFrame(list,{x:500,y:395},host)>0);
assert(scrollDragFrame(list,{x:500,y:105},host)<0);
list.scrollTop=700;
assert(scrollDragFrame(list,{x:500,y:395},host)>0); // list exhausted, outer scrolls
assert(outer.scrollTop>0);

list.scrollTop=0;outer.scrollTop=0;
const scroller=createDragScroller({getList:()=>list,onHover:d=>hovered.push(d),onCancel:()=>cancelled++,host});
listeners.get('dragover')({clientX:500,clientY:395});assert.equal(frames.size,0); // no local drag
scroller.start();hit=target(past);
listeners.get('dragover')({clientX:500,clientY:395});
assert.deepEqual(hovered,['2026-12-14']);
function step(time){assert.equal(frames.size,1);const [id,fn]=frames.entries().next().value;frames.delete(id);fn(time);}
step(16);assert(list.scrollTop>0);
const afterFirst=list.scrollTop;
hit=target(future);step(33);
assert(list.scrollTop>afterFirst); // pointer stayed still, scroll continues
assert.deepEqual(hovered,['2026-12-14',today]); // new visible day is re-hit-tested
listeners.get('dragend')();assert.equal(cancelled,1);assert.equal(frames.size,0);assert.equal(hovered.at(-1),'');
scroller.start();scroller.track(500,395);assert.equal(frames.size,1);
listeners.get('dragleave')({clientX:801,clientY:395});assert.equal(frames.size,0);
scroller.track(500,395);assert.equal(frames.size,1);
scroller.dispose();assert.equal(frames.size,0);assert.equal(listeners.size,0);
console.log('PASS: preserve past dates, reject invalid drops, auto-scroll through past days, highlight newly visible targets, nested scrolling and cleanup');
assert.equal(canDropOnDay(today,today,'mixed'),true);
assert.equal(canDropOnDay('2026-12-15',today,'mixed'),false);
assert.equal(canDropOnDay('available',today,'mixed'),false);

assert.equal(canDropOnDay('available',today,'existing',true),true);
assert.equal(canDropOnDay('available',today,'mixed',true),true);
assert.equal(canDropOnDay('2026-12-15',today,'existing',true),false);
assert.equal(canDropOnDay('2026-12-15',today,'mixed',true),false);
console.log('PASS: dated queued work may return to available, but past dates remain invalid destinations');

// Calendar can supply a slot-aware hit test while the default Plan Studio
// hit tester and all scrolling/cleanup behaviour stay unchanged.
let resolvedPoint=null;
const custom=createDragScroller({getList:()=>list,host,onHover:d=>hovered.push(d),onCancel:()=>{},resolveTarget:(l,node,point)=>{
  assert.equal(l,list);
  resolvedPoint=point;
  return today+':630';
}});
custom.start();
custom.track(500,250);
assert.deepEqual(resolvedPoint,{x:500,y:250});
assert.equal(hovered.at(-1),today+':630');
custom.dispose();
assert.equal(frames.size,0);
assert.equal(listeners.size,0);
console.log('PASS: optional slot-aware hit testing keeps original scroller contract intact');
