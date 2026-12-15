import test from 'node:test';import assert from 'node:assert/strict';import {encodeArgs,validateMedia} from '../src/video/media.mjs';
const valid={streams:[{codec_type:'video',width:1920,height:1080,codec_name:'h264',avg_frame_rate:'30/1'}],format:{duration:'3.2'}};
test('export sans shell ni écrasement',()=>{const a=encodeArgs('a b.webm','c d.mp4');assert.ok(a.includes('-n'));assert.ok(a.includes('-an'));assert.equal(a.at(-1),'c d.mp4');});
test('validation vidéo conforme',()=>assert.equal(validateMedia(valid).durationSeconds,3.2));
test('rejet résolution incorrecte',()=>assert.throws(()=>validateMedia({...valid,streams:[{...valid.streams[0],width:800}]})));
test('rejet audio et durée invalide',()=>{assert.throws(()=>validateMedia({...valid,streams:[...valid.streams,{codec_type:'audio'}]}));assert.throws(()=>validateMedia({...valid,format:{duration:'0'}}));});
