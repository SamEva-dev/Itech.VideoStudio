// One shared contract for generated scripts and offline rendering.
export const spokenBlocks=text=>text.replace(/\r\n/g,'\n').split('\n').map(s=>s.trim()).filter(Boolean);
export const validSpokenText=text=>typeof text==='string'&&text.trim().length>0&&text.length<=350&&!/[\x00-\x09\x0b-\x1f\x7f-\x9f<>]/.test(text.replace(/\r\n/g,'\n'))&&spokenBlocks(text).length<=8&&text.split(/\s+/).every(w=>w.length<=42);
export function subtitleGroups(text){
 const groups=[];
 for(const block of spokenBlocks(text)){
  const lines=[];let line='';
  for(const w of block.split(/\s+/)){if(line&&line.length+w.length+1>42){lines.push(line);line='';}line+=(line?' ':'')+w;}
  if(line)lines.push(line);
  for(let i=0;i<lines.length;i+=2)groups.push(lines.slice(i,i+2).join('\n'));
 }
 return groups;
}
