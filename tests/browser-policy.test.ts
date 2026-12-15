import test from 'node:test';
import assert from 'node:assert/strict';
import {allowed,protectedHome,modeOf,APP,AUTH,API} from '../src/browser/policy.mjs';
test('origines staging exactes',()=>{for(const x of [APP,AUTH,API]) assert.equal(allowed(x+'/test'),true);});
test('refus production, domaine lookalike et port non approuvé',()=>{for(const x of ['https://pedagora.locaguest.com',APP+'.evil.test',APP+':8443','http://pedagora.staging.locaguest.com','https://user@pedagora.staging.locaguest.com','file:///tmp/x']) assert.equal(allowed(x),false);});
test('accueil protégé uniquement',()=>{assert.equal(protectedHome(APP+'/accueil'),true); for(const x of [APP+'/connexion',APP+'/choisir-espace',AUTH+'/accueil',APP+'/accueil/x']) assert.equal(protectedHome(x),false);});
test('modes explicites',()=>{assert.equal(modeOf('standard'),'standard');assert.equal(modeOf('sso'),'sso');assert.throws(()=>modeOf('auto'));});
