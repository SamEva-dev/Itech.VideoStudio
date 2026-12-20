import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {takeAgentEnvironment,withoutAgentSecrets} from '../src/core/child-environment.mjs';
test('agent snapshot preserves credentials; child environment excludes all secret names case-insensitively',()=>{
 const env={PATH:'x',IVS_AGENT_KEY:'test-key',ivs_demo_secret_example:'test-demo',IVS_DEMO_SECRET_PASS:'test-password',IVS_FUNCTIONAL_LOCAL_AUTH_PROFILE:'profile.json'};
 const snapshot=takeAgentEnvironment(env);
 assert.equal(snapshot.IVS_DEMO_SECRET_PASS,'test-password');
 assert.deepEqual(env,{PATH:'x',IVS_FUNCTIONAL_LOCAL_AUTH_PROFILE:'profile.json'});
 assert.deepEqual(withoutAgentSecrets(snapshot),env);
});
test('a real subprocess receives no agent credentials',()=>{
 const result=spawnSync(process.execPath,['-e','process.exit(Object.keys(process.env).some(k=>/^(IVS_AGENT_KEY|IVS_DEMO_SECRET_)/i.test(k))?1:0)'],{env:withoutAgentSecrets({...process.env,IVS_AGENT_KEY:'fixture',IVS_DEMO_SECRET_EMAIL:'fixture'})});
 assert.equal(result.status,0);
});
