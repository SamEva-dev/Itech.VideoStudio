import test from 'node:test';
import assert from 'node:assert/strict';
import {safePath,candidates,choose} from '../src/browser/explore-policy.mjs';
test('routes observables autorisées',()=>{assert.equal(safePath('/promotions'),'/promotions');});
test('refus des routes externes et actions non approuvées',()=>{for(const x of ['https://evil.test/promotions','/administration','/promotions?delete=1','/promotions/123','javascript:alert(1)','/connexion']) assert.equal(safePath(x),null);});
test('filtrage et dédoublonnage des menus',()=>{assert.deepEqual(candidates([{href:'/promotions',label:'Promotions'},{href:'/promotions',label:'Duplicate'},{href:'/connexion',label:'Login'}]),[{id:'promotions',path:'/promotions',label:'Promotions'}]);});
test('choix observé compatible',()=>{const opts=candidates([{href:'/promotions',label:'Promotions'}]);assert.equal(choose({id:'promotions'},opts,'/promotions').path,'/promotions');});
test('refus hallucination ou autre module',()=>{const opts=candidates([{href:'/planning',label:'Planning'}]);for(const x of [null,{id:'invented'},{id:'planning'}]) assert.throws(()=>choose(x,opts,'/promotions'));});
