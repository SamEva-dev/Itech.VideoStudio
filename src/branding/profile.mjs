import {readFile,realpath,stat} from 'node:fs/promises';
import {resolve,dirname,relative,isAbsolute,sep} from 'node:path';
import {pathToFileURL} from 'node:url';
const fail=m=>{throw Error('Profil graphique : '+m);};
const text=(v,max)=>typeof v==='string'&&v.trim()===v&&v.length>0&&v.length<=max&&!/[\x00-\x1f\x7f]/u.test(v);
const color=v=>typeof v==='string'&&/^#[0-9a-f]{6}$/i.test(v);
function luminance(c){const a=c.slice(1).match(/../g).map(x=>parseInt(x,16)/255).map(x=>x<=.04045?x/12.92:((x+.055)/1.055)**2.4);return a[0]*.2126+a[1]*.7152+a[2]*.0722;}
export function contrast(a,b){const x=luminance(a),y=luminance(b);return (Math.max(x,y)+.05)/(Math.min(x,y)+.05);}
export function validateProfile(p,expectedId){
 if(p?.version!==1||typeof p.id!=='string'||!/^[a-z0-9-]{1,64}$/.test(p.id)||expectedId!==undefined&&p.id!==expectedId||!text(p.name,80))fail('identité invalide');
 if(p.publicationApproved!==false)fail('profil non approuvé obligatoire');
 for(const k of ['background','foreground','accent'])if(!color(p.palette?.[k]))fail('couleur '+k);
 if(contrast(p.palette.background,p.palette.foreground)<4.5)fail('contraste texte insuffisant');
 if(p.logo!==null&&!(typeof p.logo==='string'&&/^assets\/(?:[a-zA-Z0-9_-]+\/)*[a-zA-Z0-9_-]+\.png$/.test(p.logo)))fail('logo PNG local uniquement');
 if(!['top-left','top-right','bottom-left','bottom-right'].includes(p.watermark?.position)||typeof p.watermark.enabled!=='boolean'||!Number.isFinite(p.watermark.opacity)||p.watermark.opacity<0||p.watermark.opacity>1)fail('filigrane invalide');
 for(const l of ['fr','en'])for(const k of ['tagline','outro','chapterLabel'])if(!text(p.copy?.[l]?.[k],120))fail('texte '+l+'/'+k);
 if(!Number.isFinite(p.animation?.fadeSeconds)||p.animation.fadeSeconds<0||p.animation.fadeSeconds>1||!Number.isFinite(p.animation?.maxZoom)||p.animation.maxZoom<1||p.animation.maxZoom>1.05)fail('animation invalide');
 return structuredClone(p);
}
export async function loadProfile(file,expectedId){
 const full=resolve(file),p=validateProfile(JSON.parse((await readFile(full,'utf8')).replace(/^\uFEFF/,'')),expectedId);
 if(p.logo!==null){const base=await realpath(dirname(full)),target=await realpath(resolve(base,p.logo)),r=relative(base,target);if(!r||r==='..'||r.startsWith('..'+sep)||isAbsolute(r))fail('logo hors dossier');const s=await stat(target);if(!s.isFile()||s.size>10*1024*1024||s.size<24)fail('taille logo invalide');const b=await readFile(target);if(!b.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]))||b.toString('ascii',12,16)!=='IHDR'||b.readUInt32BE(16)<1||b.readUInt32BE(20)<1||b.readUInt32BE(16)>4096||b.readUInt32BE(20)>4096)fail('en-tête PNG invalide');}
 return p;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){try{const id=process.argv[2]??'pedagora';if(!/^[a-z0-9-]{1,64}$/.test(id))fail('identifiant invalide');const p=await loadProfile(resolve('config/branding',id+'.json'),id);console.log(JSON.stringify({status:'branding-valid',profile:p,contrast:contrast(p.palette.background,p.palette.foreground)},null,2));}catch(e){console.error(e.message);process.exitCode=1;}}
