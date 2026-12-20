// Geometry-only evidence, tied to the exact reviewed two-second action segment.
export const validRegion=r=>r&&Object.keys(r).length===4&&[r.x,r.y,r.width,r.height].every(Number.isInteger)&&r.x>=0&&r.y>=0&&r.width>=1&&r.height>=1&&r.x+r.width<=100&&r.y+r.height<=100;
export const validObservation=(f,count)=>f&&Object.keys(f).length===2&&Number.isInteger(f.actionIndex)&&f.actionIndex>=0&&f.actionIndex<count&&validRegion(f.region);
export const focusAction=a=>a?.phase==='when'&&['fill','select'].includes(a.kind)||a?.phase==='then'&&a.kind==='verify';
export const validCue=(f,duration)=>f&&Object.keys(f).length===5&&Number.isInteger(f.startSeconds)&&f.startSeconds>=0&&Number.isInteger(f.durationSeconds)&&f.durationSeconds>=1&&f.startSeconds+f.durationSeconds<=duration&&validRegion(f.region)&&Number.isInteger(f.zoom)&&f.zoom>=100&&f.zoom<=150&&typeof f.highlight==='boolean'&&(f.zoom>100||f.highlight);
// Executed against the chosen handle after the action succeeded, not a model-proposed box.
export function observeRegion(el){
 if(!el.isConnected||el.closest('[hidden],[inert],[aria-hidden="true"],[data-private],[data-sensitive],input[type="password"],[contenteditable]')||getComputedStyle(el).visibility!=='visible')return null;
 const r=el.getBoundingClientRect(),w=innerWidth,h=innerHeight;
 if(w!==1920||h!==1080||r.width<12||r.height<12||r.left<0||r.top<0||r.right>w||r.bottom>h)return null;
 const top=document.elementFromPoint(r.left+r.width/2,r.top+r.height/2);
 if(!top||!el.contains(top))return null;
 const x=Math.floor(r.left*100/w),y=Math.floor(r.top*100/h),width=Math.ceil(r.right*100/w)-x,height=Math.ceil(r.bottom*100/h)-y;
 return width>90||height>90?null:{x,y,width,height};
}
// Source-space timed overlay and center-of-interest zoom. Applied BEFORE output format padding.
export function focusFilter(f,duration){
 if(!validCue(f,duration))throw Error('GENERIC_FOCUS_INVALID');
 const r=f.region,start=f.startSeconds,end=start+f.durationSeconds,filters=[];
 if(f.highlight)filters.push(`drawbox=x=iw*${r.x}/100:y=ih*${r.y}/100:w=iw*${r.width}/100:h=ih*${r.height}/100:color=0xFFCC00:t=8:enable='gte(t,${start})*lt(t,${end})'`);
 if(f.zoom>100){
  const cx=r.x+r.width/2,cy=r.y+r.height/2;
  // Ease in and out over up to 300 ms, staying strictly inside the reviewed interval.
  const first=start*30,last=end*30-1,ramp=Math.min(9,Math.floor((last-first)/2));
  const progress=`max(0,min(1,min((on-${first})/${ramp},(${last}-on)/${ramp})))`;
  const z=`if(between(on,${first},${last}),1+(${f.zoom/100-1})*(0.5-0.5*cos(PI*${progress})),1)`;
  filters.push(`zoompan=z='${z}':x='max(0,min(iw-iw/zoom,iw*${cx}/100-iw/zoom/2))':y='max(0,min(ih-ih/zoom,ih*${cy}/100-ih/zoom/2))':d=1:s=1920x1080:fps=30`);
 }
 return filters.join(',');
}
