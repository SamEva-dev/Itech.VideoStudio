import {randomUUID} from 'node:crypto';
export function pointerOptions(o={}) {
 const result={moveMs:o.moveMs??650,holdMs:o.holdMs??450};
 for(const v of Object.values(result)) if(!Number.isInteger(v)||v<0||v>5000)throw Error('Durée invalide');
 return result;
}
export async function installPointer(page,id='ivs-pointer'){
 await page.evaluate(id=>{
  if(document.getElementById(id)){if(id==='ivs-pointer')return;throw Error('POINTER_COLLISION');}
  const root=document.createElement('div');root.id=id;root.setAttribute('aria-hidden','true');root.style.cssText='position:fixed;inset:0;pointer-events:none;z-index:2147483647;';
  const shadow=root.attachShadow({mode:'open'});shadow.innerHTML=`<style>.cursor{position:absolute;width:26px;height:32px;left:0;top:0;filter:drop-shadow(0 2px 3px #0008);transform:translate(80px,80px)}.ring{position:absolute;width:38px;height:38px;border:3px solid #ff7900;border-radius:50%;box-sizing:border-box;opacity:0}.target{position:absolute;border:3px solid #ff7900;border-radius:6px;box-sizing:border-box;opacity:0;box-shadow:0 0 0 4px #ff790033}</style><div class="target"></div><div class="ring"></div><svg class="cursor" viewBox="0 0 26 32"><path d="M2 2 L2 25 L9 18 L14 29 L19 26 L14 16 L24 16 Z" fill="white" stroke="#172b46" stroke-width="2"/></svg>`;document.documentElement.append(root);
 },id);
}
export async function animatedClick(page,locator,options={}){
 const {moveMs,holdMs}=pointerOptions(options);await locator.waitFor({state:'visible',timeout:15000});await locator.scrollIntoViewIfNeeded();await locator.click({trial:true,timeout:15000});await installPointer(page);
 const b=await locator.boundingBox();if(!b)throw Error('Cible invisible');const x=b.x+b.width/2,y=b.y+b.height/2;
 await page.evaluate(({x,y,b,moveMs})=>{const s=document.getElementById('ivs-pointer').shadowRoot;const c=s.querySelector('.cursor');const t=s.querySelector('.target');c.style.transition=`transform ${moveMs}ms ease-in-out`;c.style.transform=`translate(${x}px,${y}px)`;Object.assign(t.style,{left:`${b.x}px`,top:`${b.y}px`,width:`${b.width}px`,height:`${b.height}px`,opacity:'1'});},{x,y,b,moveMs});
 await page.waitForTimeout(moveMs+holdMs);await locator.click({trial:true,timeout:15000});const now=await locator.boundingBox();if(!now||Math.abs(now.x-b.x)>3||Math.abs(now.y-b.y)>3||Math.abs(now.width-b.width)>3||Math.abs(now.height-b.height)>3)throw Error('Cible déplacée');
 await page.evaluate(({x,y})=>{const s=document.getElementById('ivs-pointer').shadowRoot;const r=s.querySelector('.ring');r.style.left=`${x-19}px`;r.style.top=`${y-19}px`;r.animate([{opacity:1,transform:'scale(.5)'},{opacity:0,transform:'scale(1.7)'}],{duration:500});s.querySelector('.target').style.opacity='0';},{x,y});
 await locator.click({timeout:15000});await page.waitForTimeout(500);
}

// Visual-only pointer for a separately authorized click. Never executes an action.
export async function createCapturePointer(page,b){
 const id='ivs-pointer-'+randomUUID(),x=b.x+b.width/2,y=b.y+b.height/2;
 await installPointer(page,id);
 try{
  await page.evaluate(({id,x,y,b})=>{
   const s=document.getElementById(id).shadowRoot,c=s.querySelector('.cursor'),t=s.querySelector('.target');
   c.style.transition='transform 300ms ease-in-out';c.style.transform='translate('+x+'px,'+y+'px)';
   Object.assign(t.style,{left:b.x+'px',top:b.y+'px',width:b.width+'px',height:b.height+'px',opacity:'1'});
  },{id,x,y,b});
 }catch(e){await page.evaluate(id=>document.getElementById(id)?.remove(),id).catch(()=>{});throw e;}
 return {pulse:()=>page.evaluate(({id,x,y})=>{
  const s=document.getElementById(id)?.shadowRoot;if(!s)return;
  const r=s.querySelector('.ring');r.style.left=(x-19)+'px';r.style.top=(y-19)+'px';
  r.animate([{opacity:1,transform:'scale(.5)'},{opacity:0,transform:'scale(1.7)'}],{duration:500});
  s.querySelector('.target').style.opacity='0';
 },{id,x,y}),close:()=>page.evaluate(id=>document.getElementById(id)?.remove(),id).catch(()=>{})};
}
