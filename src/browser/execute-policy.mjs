export function validateDraft(d,b){
 if(d?.id!=='VID-013'||d.status!=='draft'||d.role!==b.role||d.given!==b.given||!Array.isArray(d.scenes)||d.scenes.length!==b.steps.length||!d.scenes.every((s,i)=>s.step===i+1&&s.action===b.steps[i].action&&s.expected===b.steps[i].expected&&['fr','en'].every(l=>typeof s.narration?.[l]==='string'&&s.narration[l].trim()&&s.narration[l].length<=1200))) throw Error('Brouillon incompatible avec VID-013');
 return d;
}
export function fixture(now=new Date(), id){
 if(!/^[a-f0-9-]{36}$/.test(id)) throw Error('ID invalide');
 const date=n=>new Date(now.getTime()+n*86400000).toISOString().slice(0,10);
 return {name:'DEMO VideoStudio '+id,startDate:date(30),endDate:date(120),capacity:12};
}
export function optionIndex(answer,count){if(!/^[1-9]\d*$/.test(answer)||Number(answer)>count) throw Error('Choix invalide');return Number(answer)-1;}
export function verdict(submitted,visible,persisted){return visible&&persisted&&submitted?'passed-assisted':submitted?'unconfirmed-write':'blocked';}
