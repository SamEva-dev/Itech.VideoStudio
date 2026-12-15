import {performance} from 'node:perf_hooks';
export function createTimeline(clock=()=>performance.now()){
 const zero=clock(), events=[];
 return {mark(id){if(typeof id!=='string'||!id||events.some(e=>e.id===id))throw Error('Marqueur invalide');const seconds=(clock()-zero)/1000;if(!Number.isFinite(seconds)||seconds<0||(events.length&&seconds<events.at(-1).seconds))throw Error('Horloge invalide');events.push({id,seconds});},snapshot(){return events.map(e=>({...e}));}};
}
export function buildTimeline(events,duration){
 if(!Number.isFinite(duration)||duration<=0)throw Error('Durée invalide');
 const ids=['home-ready','navigation-start','promotions-ready','content-end'];
 if(events.length!==ids.length||events.some((e,i)=>e.id!==ids[i]||!Number.isFinite(e.seconds)||e.seconds<0||(i&&e.seconds<=events[i-1].seconds)))throw Error('Chronologie invalide');
 const [a,b,c,d]=events.map(e=>e.seconds);
 // Playwright does not expose a frame-level recording origin. Do not silently clamp bad timestamps.
 if(d>duration)throw Error('Chronologie hors vidéo');
 return {version:1,timebase:'seconds',alignment:'estimated-monotonic-clock',publicationApproved:false,durationSeconds:duration,events,scenes:[{id:'home',start:a,end:b},{id:'navigation',start:b,end:c},{id:'promotions',start:c,end:d}],excluded:[{start:0,end:a,reason:'startup'},{start:d,end:duration,reason:'operator-confirmation-and-close'}]};
}
