export const APP = 'https://pedagora.staging.locaguest.com';
export const AUTH = 'https://auth.staging.locaguest.com';
export const API = 'https://pedagora.api.staging.locaguest.com';
export function allowed(raw) {
 try { const u=new URL(raw); return ['https:'].includes(u.protocol) && !u.username && !u.password && [APP,AUTH,API].includes(u.origin); } catch {return false;}
}
export function protectedHome(raw) {
 try {const u=new URL(raw); return u.origin===APP && u.pathname.replace(/\/$/,'')==='/accueil';} catch {return false;}
}
export function modeOf(value) { if (!['standard','sso'].includes(value)) throw Error('Mode attendu : standard ou sso'); return value; }
