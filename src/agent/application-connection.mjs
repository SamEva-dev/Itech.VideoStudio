import {lookup} from 'node:dns/promises';
import {request} from 'node:https';
import {isIP} from 'node:net';
// Conservative IPv4-only public destination policy. No redirects, cookies or credentials.
export function publicIpv4(ip){
 if(isIP(ip)!==4)return false;
 const [a,b,c]=ip.split('.').map(Number);
 return a>0&&a<224&&a!==10&&a!==127&&!(a===100&&b>=64&&b<=127)&&!(a===169&&b===254)&&!(a===172&&b>=16&&b<=31)&&!(a===192&&(b===0||b===168||(b===88&&c===99)))&&!(a===198&&(b===18||b===19||(b===51&&c===100)))&&!(a===203&&b===0&&c===113);
}
function head(url,ip,signal){return new Promise((resolve,reject)=>{
 const req=request({hostname:ip,port:443,servername:url.hostname,headers:{Host:url.hostname},path:url.pathname,method:'HEAD',agent:false,rejectUnauthorized:true,signal},res=>{const code=res.statusCode;res.destroy();resolve(code);});
 req.on('error',reject);req.end();
});}
export async function checkApplicationConnection(target,signal,{resolve=lookup,probe=head,allowedOrigins=[]}={}){
 const blocked={outcome:'blocked',httpStatus:null},failed={outcome:'network_error',httpStatus:null};
 let url;try{url=new URL(target);}catch{return blocked;}
 if(!allowedOrigins.includes(url.origin)||typeof target!=='string'||target.length>2048||url.protocol!=='https:'||url.port||url.username||url.password||url.search||url.hash||isIP(url.hostname)||!url.hostname.includes('.')||url.hostname.endsWith('.')||/\.(local|localhost|internal|test|invalid|onion)$/i.test(url.hostname))return blocked;
 const bounded=AbortSignal.any([signal,AbortSignal.timeout(10000)]);
 let cancel;try{
  const stop=new Promise((_,reject)=>{cancel=()=>reject(Error('aborted'));if(bounded.aborted)cancel();else bounded.addEventListener('abort',cancel,{once:true});});
  const addresses=await Promise.race([resolve(url.hostname,{all:true,family:4}),stop]);
  if(!Array.isArray(addresses)||!addresses.length||addresses.some(x=>x.family!==4||!publicIpv4(x.address)))return blocked;
  const code=await Promise.race([probe(url,addresses[0].address,bounded),stop]);
  return Number.isInteger(code)&&code>=100&&code<=599?{outcome:'http',httpStatus:code}:failed;
 }catch{return failed;}finally{if(cancel)bounded.removeEventListener('abort',cancel);}
}

// Managed jobs carry a server-validated origin for the exact saved application URL.
// No grant means no network access; the existing public-address policy is unchanged.
export async function checkRegisteredApplicationConnection(target,origin,signal,options={}){
 if(typeof origin!=='string'||origin.length>253)return {outcome:'blocked',httpStatus:null};
 try{if(new URL(origin).origin!==origin||new URL(target).origin!==origin)return {outcome:'blocked',httpStatus:null};}
 catch{return {outcome:'blocked',httpStatus:null};}
 return checkApplicationConnection(target,signal,{...options,allowedOrigins:[origin]});
}
