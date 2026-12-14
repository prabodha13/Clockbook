// Place the tour beside its target, preferring vertical space. All coordinates
// are viewport-relative; on very small screens fall back to a clamped panel.
export function placeTourPanel(rect,width,height,viewportWidth,viewportHeight){
  const margin=12,gap=14;
  const clamp=(v,min,max)=>Math.max(min,Math.min(Math.max(min,max),v));
  const maxX=viewportWidth-width-margin,maxY=viewportHeight-height-margin;
  if(!rect)return {left:clamp((viewportWidth-width)/2,margin,maxX),top:clamp((viewportHeight-height)/2,margin,maxY)};
  const {left,top,width:rw,height:rh}=rect,right=left+rw,bottom=top+rh,cx=left+rw/2,cy=top+rh/2;
  const x=clamp(cx-width/2,margin,maxX),y=clamp(cy-height/2,margin,maxY);
  const candidates=[{side:'below',left:x,top:bottom+gap},{side:'above',left:x,top:top-height-gap},{side:'right',left:right+gap,top:y},{side:'left',left:left-width-gap,top:y}];
  const fitting=candidates.find(c=>c.left>=margin&&c.top>=margin&&c.left<=maxX&&c.top<=maxY);
  if(fitting){const vertical=fitting.side==='below'||fitting.side==='above';return {...fitting,arrow:vertical?{left:clamp(cx-fitting.left,16,width-16)}:{top:clamp(cy-fitting.top,16,height-16)}};}
  const overlap=c=>Math.max(0,Math.min(right,c.left+width)-Math.max(left,c.left))*Math.max(0,Math.min(bottom,c.top+height)-Math.max(top,c.top));
  const fallback=candidates.map(c=>({left:clamp(c.left,margin,maxX),top:clamp(c.top,margin,maxY)})).sort((a,b)=>overlap(a)-overlap(b))[0];
  return fallback;
}
