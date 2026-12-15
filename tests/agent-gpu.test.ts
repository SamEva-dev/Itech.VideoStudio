import {test} from 'node:test';
import assert from 'node:assert/strict';
import {parseNvidiaInventory} from '../src/agent/gpu.ts';
test('GPU inventory parses multiple NVIDIA adapters',()=>assert.deepEqual(parseNvidiaInventory('NVIDIA RTX 5050, 8192\r\nNVIDIA RTX 4090, 24576\r\n'),[{name:'NVIDIA RTX 5050',memoryMiB:8192},{name:'NVIDIA RTX 4090',memoryMiB:24576}]));
test('GPU unavailable or malformed does not fabricate VRAM',()=>{for(const value of ['', 'GPU, N/A','GPU, -1','GPU, 0','GPU, 999999999','GPU\tX, 100','GPU, 12\ninvalid',Array(9).fill('GPU, 1024').join('\n')])assert.equal(parseNvidiaInventory(value),null);});
