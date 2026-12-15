import { APP } from './policy.mjs';
// Reviewed navigation-only routes; no mutation controls or arbitrary URLs.
export const routes = new Set(['/accueil','/promotions','/stagiaires','/planning']);
export function safePath(raw) {
 try { const u=new URL(raw,APP); return u.origin===APP && !u.username && !u.password && !u.search && !u.hash && routes.has(u.pathname) ? u.pathname : null; } catch {return null;}
}
export function candidates(entries) {
 const seen=new Set(); return entries.flatMap(e=>{const path=safePath(e.href); if(!path || seen.has(path) || typeof e.label!=='string' || !e.label.trim()) return []; seen.add(path); return [{id: path.slice(1),path,label:e.label.trim().slice(0,100)}];});
}
export function choose(response, options, target) {
 if(!response || typeof response.id!=='string') throw Error('Choix IA invalide');
 const selected=options.find(x=>x.id===response.id);
 if(!selected || selected.path!==target) throw Error('Choix IA absent ou incompatible avec le scénario');
 return selected;
}
export const schema={type:'object',properties:{id:{type:'string'}},required:['id'],additionalProperties:false};
