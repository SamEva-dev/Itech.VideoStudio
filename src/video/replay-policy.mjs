export function replayMode(value='dry-run'){if(!['dry-run','commit'].includes(value))throw Error('Mode invalide');return value;}
export function uniqueOption(options,value){const matches=options.filter(o=>o.value===value&&!o.disabled&&o.value);if(matches.length!==1)throw Error('Option absente ou ambiguë');return matches[0].value;}
export function replayTimeline(events,duration,mode){
 replayMode(mode);const ids=mode==='commit'?['navigation','form','submit','result','end']:['navigation','form','review','end'];
 if(!Number.isFinite(duration)||duration<=0||events.length!==ids.length||events.some((e,i)=>e.id!==ids[i]||!Number.isFinite(e.seconds)||e.seconds<0||e.seconds>duration||(i&&e.seconds<=events[i-1].seconds)))throw Error('Chronologie invalide');
 return {version:1,alignment:'estimated-monotonic-clock',timebase:'seconds',durationSeconds:duration,publicationApproved:false,events,scenes:events.slice(0,-1).map((e,i)=>({id:e.id,start:e.seconds,end:events[i+1].seconds})),excluded:[{start:0,end:events[0].seconds,reason:'startup'},{start:events.at(-1).seconds,end:duration,reason:'close'}]};
}
export function replayStatus(mode,submitted,persisted,completed){if(submitted)return persisted&&completed?'captured-verified-assisted':'unconfirmed-write';return completed&&mode==='dry-run'?'captured-dry-run':'blocked';}
