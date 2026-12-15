import test from 'node:test';import assert from 'node:assert/strict';import {createTimeline,buildTimeline} from '../src/video/timeline.mjs';
const events=[{id:'home-ready',seconds:2},{id:'navigation-start',seconds:3.5},{id:'promotions-ready',seconds:5},{id:'content-end',seconds:8}];
test('horloge monotone et copie indépendante',()=>{let now=100;const t=createTimeline(()=>now);now=200;t.mark('a');now=400;t.mark('b');const copy=t.snapshot();copy[0].seconds=99;assert.equal(t.snapshot()[0].seconds,.1);assert.equal(t.snapshot()[1].seconds,.3);});
test('marqueur dupliqué et horloge rétrograde',()=>{let now=0;const t=createTimeline(()=>now);now=10;t.mark('a');assert.throws(()=>t.mark('a'));now=5;assert.throws(()=>t.mark('b'));});
test('trois scènes contiguës et attente opérateur exclue',()=>{const t=buildTimeline(events,16);assert.equal(t.scenes.length,3);assert.equal(t.scenes[0].end,t.scenes[1].start);assert.equal(t.excluded[1].start,8);assert.equal(t.excluded[1].end,16);assert.equal(t.publicationApproved,false);});
test('rejet ordre et marqueurs invalides',()=>{assert.throws(()=>buildTimeline(events.slice().reverse(),16));assert.throws(()=>buildTimeline(events.slice(0,3),16));});
test('rejet chronologie hors durée',()=>{assert.throws(()=>buildTimeline(events,7));assert.throws(()=>buildTimeline(events,NaN));});
