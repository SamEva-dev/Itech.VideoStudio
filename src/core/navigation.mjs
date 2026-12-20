// CORE-001: navigation session. No credentials, recording or business actions.
const fail = code => { throw new Error(code); };
export function createOriginPolicy(origins, { allowLoopbackHttp = false } = {}) {
  if (!Array.isArray(origins) || !origins.length) fail('ORIGINS_REQUIRED');
  function parse(raw) {
    try {
      const u = new URL(raw);
      if (u.username || u.password) return null;
      if (u.protocol !== 'https:' && !(allowLoopbackHttp && u.protocol === 'http:' && ['localhost','127.0.0.1','[::1]'].includes(u.hostname))) return null;
      return u;
    } catch { return null; }
  }
  const set = new Set(origins.map(raw => {
    const u = parse(raw);
    if (!u || u.pathname !== '/' || u.search || u.hash) fail('INVALID_ORIGIN');
    return u.origin;
  }));
  return Object.freeze({ allows(raw) { const u = parse(raw); return !!u && set.has(u.origin); }, assert(raw) { const u = parse(raw); if (!u || !set.has(u.origin)) fail('ORIGIN_DENIED'); return u.href; } });
}
export async function createNavigationSession(browser, { origins, navigationOrigins = origins, allowLoopbackHttp = false, viewport = {width:1920,height:1080}, locale = 'fr-FR' } = {}) {
  const policy = createOriginPolicy(origins, {allowLoopbackHttp});
  const navigationPolicy = createOriginPolicy(navigationOrigins, {allowLoopbackHttp});
  const context = await browser.newContext({viewport,locale,serviceWorkers:'block',acceptDownloads:false});
  const tabs = new Map(), reverse = new Map();
  // Only origin, category and bounded counts; no path, query, credentials, payload.
  const denied=new Map();
  function note(raw,kind){
    let origin;try{const u=new URL(raw);if(!['http:','https:'].includes(u.protocol)||u.username||u.password)return;origin=u.origin;}catch{return;}
    const key=kind+' '+origin,entry=denied.get(key);
    if(entry){entry.count=Math.min(999,entry.count+1);return;}
    if(denied.size<20)denied.set(key,{kind,origin,count:1});
  }
  let active = null, violation = false, closed = false, sequence = 0;
  const usable = () => { if (closed) fail('SESSION_CLOSED'); if (violation) fail('NAVIGATION_BLOCKED'); };
  function register(page) {
    if (reverse.has(page)) return reverse.get(page);
    const id = `tab-${++sequence}`;
    tabs.set(id,page); reverse.set(page,id);
    page.on('close',()=>{ tabs.delete(id); reverse.delete(page); if(active===id) active=null; });
    const inspect = () => {
      const raw = page.url();
      if (raw !== 'about:blank' && !navigationPolicy.allows(raw)) { note(raw,'committed-navigation');violation=true; void page.close().catch(()=>{}); }
    };
    page.on('framenavigated',frame=>{if(frame===page.mainFrame()) inspect();});
    inspect();
    return id;
  }
  function get(id) { usable(); const p=tabs.get(id); if(!p || p.isClosed()) fail('TAB_NOT_FOUND'); return p; }
  try {
    await context.route('**/*',async route=>{
      if(!policy.allows(route.request().url())||(route.request().isNavigationRequest()&&!navigationPolicy.allows(route.request().url()))) { note(route.request().url(),route.request().isNavigationRequest()?'navigation':'resource');if(route.request().isNavigationRequest()) violation=true; await route.abort(); }
      else await route.continue();
    });
    // Playwright routing may only intercept the initial request in a redirect
    // chain. Detect forbidden redirected requests even when no main frame commits.
    // This is detection, NOT prevention of network egress.
    context.on('request',request=>{
      if(request.redirectedFrom()&&(!policy.allows(request.url())||(!navigationPolicy.allows(request.url())&&request.isNavigationRequest()))){note(request.url(),'redirect-detected');violation=true;}
    });
    await context.routeWebSocket('**/*',ws=>ws.close());
    context.on('page',register);
  } catch(e) { await context.close(); throw e; }
  async function activate(id) { const p=get(id); await p.bringToFront(); usable(); active=id; return id; }
  async function navigate(id,url,timeout=45000) {
    const p=get(id); const target=navigationPolicy.assert(url);
    try { await p.goto(target,{waitUntil:'domcontentloaded',timeout}); } catch { fail('NAVIGATION_FAILED'); }
    usable(); navigationPolicy.assert(p.url()); return id;
  }
  return Object.freeze({
    async open(url) { usable(); if(url!==undefined) navigationPolicy.assert(url); const p=await context.newPage(); const id=register(p); try { if(url!==undefined) await navigate(id,url); return await activate(id); } catch(e) { await p.close().catch(()=>{}); throw e; } },
    navigate, activate,
    navigationBlocked(){return violation;},
    blockedOrigins(){return [...denied.values()].map(x=>({...x}));},
    adoptActive(id) { get(id);active=id;return id; },
    async closeTab(id) { await get(id).close(); },
    list() { usable(); return [...tabs].map(([id,p])=>({id,active:id===active,origin:p.url()==='about:blank'?null:new URL(policy.assert(p.url())).origin})); },
    activeId() { usable(); return active; },
    // Caller can use page for approved actions; this is not a security sandbox.
    page(id=active) { return get(id); },
    async close() { if(!closed) {closed=true; await context.close();} }
  });
}
