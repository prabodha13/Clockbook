import {useLayoutEffect,useRef} from 'react';
import {createPortal} from 'react-dom';

// Native modal top layer makes the rest of the app inert, including navigation.
export default function PlannerDialog({title,subtitle,busy,restoreFocusTo,onDismiss,children}){
 const ref=useRef(null),closeRef=useRef(null);
 useLayoutEffect(()=>{
  const dialog=ref.current,previous=restoreFocusTo||document.activeElement;
  const scrollNodes=[...new Set([document.documentElement,document.body,...dialogAncestorScrollNodes(dialog),...dialogAncestorScrollNodes(previous),...document.querySelectorAll('.cb-content')])];
  const saved=scrollNodes.map(node=>[node,node.style.overflow]);
  dialog.showModal();
  for(const node of scrollNodes)node.style.overflow='hidden';
  closeRef.current?.focus({preventScroll:true});
  return()=>{dialog.close();for(const [node,overflow] of saved)node.style.overflow=overflow;if(previous?.isConnected&&!previous.disabled)previous.focus({preventScroll:true});else requestAnimationFrame(()=>{if(previous?.isConnected&&!previous.disabled)previous.focus({preventScroll:true})});};
 },[]);
 return createPortal(<dialog ref={ref} className="planner-dialog" aria-labelledby="planner-dialog-title" onCancel={e=>{e.preventDefault();if(!busy)onDismiss()}}>
  <header className="planner-dialog-header"><div><h3 id="planner-dialog-title">{title}</h3><small>{subtitle}</small></div><button type="button" ref={closeRef} className="cb-btn planner-dialog-close" disabled={busy} aria-label="Close planning dialog" onClick={onDismiss}>×</button></header>
  {children}
 </dialog>,document.querySelector('.cb-root')||document.body)
}
function dialogAncestorScrollNodes(dialog){const nodes=[];for(let p=dialog?.parentElement;p&&p!==document.body;p=p.parentElement){if(/auto|scroll/.test(getComputedStyle(p).overflowY))nodes.push(p)}return nodes;}
