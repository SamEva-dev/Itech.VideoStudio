import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {scenarioTour} from '../src/core/scenario-tour.mjs';
const make=()=>({version:1,scenario:{id:randomUUID(),workspaceId:randomUUID(),projectId:randomUUID(),revision:2,appOrigin:'https://demo.test',mode:'assisted'},steps:[0,1].map(position=>({id:randomUUID(),position,action:'Navigate',target:`https://demo.test/page${position}`,tab:0,modifies:false,requiresApproval:true,failure:'stop',precondition:'',expected:''}))});
test('saved scenario maps ordered steps and provenance',()=>{const b=make();b.steps.reverse();const {profile,source}=scenarioTour(b);assert.equal(profile.steps[0].url,'https://demo.test/page0');assert.equal(source.scenarioId,b.scenario.id);assert.equal(source.revision,2);assert.equal(profile.publicationApproved,false);});
test('unsupported steps are rejected rather than silently skipped',()=>{for(const patch of [{action:'Click'},{action:'Type text'},{tab:1},{modifies:true},{requiresApproval:false},{failure:'continue'},{expected:'result'},{precondition:'condition'}]){const b=make();Object.assign(b.steps[0],patch);assert.throws(()=>scenarioTour(b),/TOUR_SCENARIO_UNSUPPORTED/);}});
test('invalid revision, origin, query, duplicate positions and dry run fail closed',()=>{for(const mutate of [b=>b.scenario.revision=0,b=>b.steps[0].target='https://evil.test/',b=>b.steps[0].target+='?token=secret',b=>b.steps[1].position=0,b=>b.scenario.mode='dry-run']){const b=make();mutate(b);assert.throws(()=>scenarioTour(b));}});
