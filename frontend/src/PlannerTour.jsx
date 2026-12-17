import {useEffect,useLayoutEffect,useRef,useState} from 'react';
import {placeTourPanel} from './plannerTourPosition.js';
import {plannerTourSteps,radarTourSteps,karbonTourSteps,studioTourSteps,tourPhases,adjacentTourPhase,tourPhaseLabel} from './plannerTourSteps.js';
import './plannerTour.css';

export default function PlannerTour({active,karbonView,karbonEnabled,studioView,studioEnabled,plannedView,info,onViewChange,onFinish}) {
  const [index,setIndex]=useState(0),[rect,setRect]=useState(null),[position,setPosition]=useState(null);
  const dialog=useRef(null),panel=useRef(null),wasActive=useRef(false);
  const phases=tourPhases({karbonEnabled,studioEnabled});
  const phase=studioView?'studio':karbonView?'karbon':plannedView?'radar':'planner';
  const nextPhase=adjacentTourPhase(phases,phase,1),previousPhase=adjacentTourPhase(phases,phase,-1);
  const plannerSteps=plannerTourSteps({karbonEnabled,studioEnabled,plannedView});
  const pending={target:'.kw-header',title:info?.error?'Karbon work unavailable':'Opening Karbon work',body:info?.error?'Karbon work could not be loaded. '+(nextPhase?'Continue to Plan Studio or go back to Planner.':'You can finish the tour or go back to Planner.'):'Your assigned work is loading. The tour will continue when the available controls are ready.'};
  const waiting=phase==='karbon'&&!info?.ready;
  const runSteps=phase==='studio'?studioTourSteps():phase==='karbon'?(waiting?[pending]:karbonTourSteps(info)):phase==='radar'?radarTourSteps():plannerSteps;
  // A null index means resume the last step of the previous section, even
  // when that section first needs to finish loading (and its permissions vary).
  const currentIndex=waiting?0:index===null?runSteps.length-1:Math.min(index,runSteps.length-1);
  const step=runSteps[currentIndex];
  const last=currentIndex>=runSteps.length-1;
  function advancePhase(){if(nextPhase){setIndex(0);onViewChange(nextPhase);}else onFinish();}
  function next(){if(waiting){if(info?.error)advancePhase();return;}if(!last){setIndex(currentIndex+1);return;}advancePhase();}
  function back(){if(currentIndex>0){setIndex(currentIndex-1);return;}if(previousPhase){setIndex(null);onViewChange(previousPhase);}}
  useLayoutEffect(()=>{
    const el=dialog.current;
    if(active&&el&&!el.open){el.showModal();wasActive.current=true;}
    if(!active&&wasActive.current){wasActive.current=false;el?.close();setIndex(0);setRect(null);setPosition(null);document.querySelector('.ww-page [data-tour-launch]')?.focus({preventScroll:true});}
  },[active]);
  useEffect(()=>{if(active&&!phases.includes(phase))onFinish();},[active,phase,karbonEnabled,studioEnabled,onFinish]);
  useLayoutEffect(()=>{
    if(!active||!step)return;
    const root=dialog.current?.closest('.ww-page');
    const measure=()=>{
      const target=root?.querySelector(step.target),p=panel.current;
      if(!p)return;
      const w=window.innerWidth,h=window.innerHeight;
      const r=target?.getBoundingClientRect();
      const left=Math.max(4,(r?.left??0)-5),top=Math.max(4,(r?.top??0)-5),right=Math.min(w-4,(r?.right??0)+5),bottom=Math.min(h-4,(r?.bottom??0)+5);
      const spot=r&&r.width>0&&r.height>0&&right>left&&bottom>top?{left,top,width:right-left,height:bottom-top}:null;
      const bounds=p.getBoundingClientRect(),nextPosition=placeTourPanel(spot,bounds.width,bounds.height,w,h);
      setRect(old=>JSON.stringify(old)===JSON.stringify(spot)?old:spot);
      setPosition(old=>JSON.stringify(old)===JSON.stringify(nextPosition)?old:nextPosition);
    };
    measure();window.addEventListener('resize',measure);window.addEventListener('scroll',measure,true);
    const observer=typeof ResizeObserver!=='undefined'?new ResizeObserver(measure):null;
    const target=root?.querySelector(step.target);if(target)observer?.observe(target);if(panel.current)observer?.observe(panel.current);
    return()=>{window.removeEventListener('resize',measure);window.removeEventListener('scroll',measure,true);observer?.disconnect();};
  },[active,step?.target,step?.title,phase,waiting]);
  const phaseLabel=tourPhaseLabel(phase);
  const advanceLabel=nextPhase?`Continue to ${tourPhaseLabel(nextPhase)}`:'Finish';
  return <dialog ref={dialog} className="pt-dialog" aria-label="Guided tour" onCancel={e=>{e.preventDefault();onFinish();}}>{active&&step&&<><div aria-hidden="true" className="pt-shade"/>{rect&&<div aria-hidden="true" className="pt-spot" style={rect}/>}<section ref={panel} className="pt-panel" style={position?{left:position.left,top:position.top}:{visibility:'hidden'}}>{position?.arrow&&<span aria-hidden="true" className={`pt-arrow pt-arrow-${position.side}`} style={position.arrow}/>}<div className="pt-meta"><span>{phaseLabel} guided tour</span><span>{waiting?(info?.error?'Unavailable':'Loading'):`${currentIndex+1} of ${runSteps.length}`}</span></div><div className="pt-progress" aria-hidden="true"><span style={{width:`${waiting?0:(currentIndex+1)/runSteps.length*100}%`}}/></div><div aria-live="polite"><h2>{step.title}</h2><p>{step.body}</p></div><div className="pt-actions"><button type="button" className="cb-btn" onClick={onFinish}>Skip tour</button><span/><button type="button" className="cb-btn" disabled={currentIndex===0&&!previousPhase} onClick={back}>Back</button><button type="button" className="cb-btn cb-btn-primary" disabled={waiting&&!info?.error} onClick={next}>{waiting?(info?.error?advanceLabel:'Loading…'):last?advanceLabel:'Next'}</button></div></section></>}</dialog>;
}
