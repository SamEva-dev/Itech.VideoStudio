import {test} from 'node:test';import assert from 'node:assert/strict';import {planCuts,cutArgs} from '../src/video/cut.mjs';
const fixture=()=>({version:1,timebase:'seconds',durationSeconds:10,scenes:[{id:'navigation',start:2,end:4},{id:'form',start:4,end:9}]});
test('cut preserves scene boundaries',()=>assert.deepEqual(planCuts(fixture(),10).map(s=>s.duration),[2,5]));
test('cut rejects mismatched duration',()=>assert.throws(()=>planCuts(fixture(),11)));
test('cut rejects overlap',()=>{const t=fixture();t.scenes[1].start=3;assert.throws(()=>planCuts(t,10));});
test('cut rejects unsafe or duplicate ids',()=>{for(const id of ['../x','navigation']){const t=fixture();t.scenes[1].id=id;assert.throws(()=>planCuts(t,10));}});
test('cut rejects invalid interval',()=>{const t=fixture();t.scenes[1].end=11;assert.throws(()=>planCuts(t,10));});
test('cut arguments preserve sources and disable audio',()=>{const args=cutArgs('a b.mp4','out.mp4',{start:2,duration:3});assert.ok(args.includes('-n'));assert.ok(args.includes('-an'));assert.ok(args.includes('a b.mp4'));});
