// In-memory synthetic fixture, bound exclusively to loopback. Not an identity provider.
import {createServer} from 'node:http';
import {randomUUID} from 'node:crypto';
const html=(title,body)=>`<!doctype html><html lang="en"><meta charset="utf-8"><title>${title}</title><style>body{font:24px sans-serif;background:#eef2ff;color:#17213b;padding:60px}main{background:white;padding:40px;max-width:850px;margin:auto;border-radius:20px}button,a{font:inherit}button{padding:12px;background:#4f46e5;color:white;border:0;border-radius:8px}</style><main><h1>${title}</h1>${body}</main></html>`;
export async function startFixture(){
 let created=false,verified=false,logged=false,registrations=0,mode='standard',emailRequired=false;
 const nonce=randomUUID(); let app,mail,sso;
 const listen=async handler=>{const server=createServer((req,res)=>{res.setHeader('Cache-Control','no-store');res.setHeader('Content-Security-Policy',"default-src 'none'; style-src 'unsafe-inline'; form-action http://127.0.0.1:*; base-uri 'none'");const u=new URL(req.url,'http://127.0.0.1'); if(req.headers.host!==`127.0.0.1:${server.address().port}`){res.writeHead(400).end();return;}const send=(t,b)=>{res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'});res.end(html(t,b));};const redirect=path=>{res.writeHead(303,{Location:path});res.end();};handler(req,u,send,redirect,res);});await new Promise((ok,fail)=>{server.once('error',fail);server.listen(0,'127.0.0.1',ok);});return {server,origin:`http://127.0.0.1:${server.address().port}`};};
 const form=(path,label)=>`<form method="post" action="${path}"><button>${label}</button></form>`;
 const missing=res=>res.writeHead(404).end();
 const write=(req,u,path)=>req.method==='POST'&&u.pathname===`/${nonce}/${path}`;
 const get=(req,u,path)=>req.method==='GET'&&u.pathname===`/${path}`;
 app=await listen((req,u,send,redirect,res)=>{
 if(get(req,u,''))return send('Independent demo','<a href="/signup">Create demo account</a>');
 if(get(req,u,'signup'))return send('Create demo account',form(`/${nonce}/register`,'Create synthetic account'));
 if(write(req,u,'register')){if(created)return res.writeHead(409).end();created=true;registrations++;logged=true;verified=!emailRequired;return redirect('/created');}
 if(get(req,u,'created')&&created)return send('Account created','<p data-testid="created">Synthetic account created</p>'+form(`/${nonce}/logout`,'Sign out'));
 if(get(req,u,'verified')&&verified)return send('Email verified','<p data-testid="verified">Demo email confirmed</p>'+form(`/${nonce}/logout`,'Sign out'));
 if(write(req,u,'logout')){logged=false;return redirect('/signin');}
 if(get(req,u,'signin'))return send('Sign in',`<section data-testid="login-form">${form(`/${nonce}/login`,'Standard demo login')}<a data-testid="sso" href="${sso.origin}/login">Demo SSO</a></section>`);
 if(write(req,u,'login')&&created&&verified&&mode==='standard'){logged=true;return redirect('/workspace');}
 if(get(req,u,'workspace'))return logged?send('Demo workspace','<p data-testid="workspace">Synthetic dashboard</p>'):redirect('/signin');
 missing(res);});
 mail=await listen((req,u,send,redirect,res)=>{if(get(req,u,'inbox'))return send('Synthetic inbox',created?form(`/${nonce}/confirm`,'Confirm demo email'):'No messages');if(write(req,u,'confirm')&&created){verified=true;return redirect(`${app.origin}/verified`);}missing(res);});
 sso=await listen((req,u,send,redirect,res)=>{if(get(req,u,'login'))return send('Simulated SSO',form(`/${nonce}/sso`,'Approve demo SSO'));if(write(req,u,'sso')&&created&&verified&&mode==='sso'){logged=true;return redirect(`${app.origin}/workspace`);}missing(res);});
 return {origins:[app.origin,mail.origin,sso.origin],app:app.origin,mail:mail.origin,sso:sso.origin,reset(m,e){if(!['standard','sso'].includes(m)||typeof e!=='boolean')throw Error('FIXTURE_MODE');created=verified=logged=false;registrations=0;mode=m;emailRequired=e;},state:()=>({created,verified,logged,registrations}),async close(){await Promise.all([app,mail,sso].map(({server})=>new Promise(ok=>server.close(ok))));}};
}
export function fixtureProfiles(f,mode,email){const origins=f.origins;return {auth:{environment:'isolated-test',mode,emailVerification:email?'required':'disabled',origins,allowLoopbackHttp:true,urls:{register:f.app+'/signup',login:f.app+'/signin',protected:f.app+'/workspace'},markers:{registrationSuccess:'[data-testid="created"]',loginForm:'[data-testid="login-form"]',protectedMarker:'[data-testid="workspace"]',ssoButton:'[data-testid="sso"]'}},email:{provider:'webmail',dedicatedMailbox:true,origins,allowLoopbackHttp:true,mailboxUrl:f.mail+'/inbox',verifiedUrl:f.app+'/verified',verifiedMarker:'[data-testid="verified"]'}};}
