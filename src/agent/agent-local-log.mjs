import {appendFileSync,mkdirSync,statSync} from 'node:fs';
import {isAbsolute,join} from 'node:path';
// Log only curated worker diagnostics. Do not pipe stdin, child output, request bodies,
// remote content, credentials, or the interactive prompts into the file.
export function createAgentLogger(localAppData,{output=console.log,warn=console.warn,now=()=>new Date(),pid=process.pid,maxBytes=2*1024*1024}={}){
 const dir=typeof localAppData==='string'&&isAbsolute(localAppData)?join(localAppData,'Itech.VideoStudio','Agent','logs'):null;
 let warnedDay='';
 return message=>{
  const date=now().toISOString(),day=date.slice(0,10);
  const line=`[${date}] [PID ${pid}] ${String(message).replace(/[\x00-\x1f\x7f]/g,' ').slice(0,2048)}`;
  output(line);
  if(!dir)return;
  try{
   mkdirSync(dir,{recursive:true});
   const file=join(dir,`agent-${day}.log`);
   let size=0;
   try{size=statSync(file).size;}catch(e){if(e?.code!=='ENOENT')throw e;}
   if(size+Buffer.byteLength(line+'\n','utf8')>maxBytes)throw Error('LOG_LIMIT');
   appendFileSync(file,line+'\n',{encoding:'utf8',mode:0o600});
  }catch{if(warnedDay!==day){warnedDay=day;warn('Journal agent indisponible ou limite quotidienne atteinte ; console conservée.');}}
 };
}
