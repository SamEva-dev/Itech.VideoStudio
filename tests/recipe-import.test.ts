import {test} from 'node:test';
import assert from 'node:assert/strict';
import {importArgs,runImport} from '../src/recipe/import.mjs';
test('recipe accepts DOCX with spaces without shell',()=>{const a=importArgs('a b.docx','output.json'); assert.ok(a[1].endsWith('a b.docx'));});
test('recipe rejects non DOCX',()=>assert.throws(()=>importArgs('a.zip','x.json')));
test('recipe rejects non JSON output',()=>assert.throws(()=>importArgs('a.docx','x.docx')));
test('recipe process uses no shell',()=>{const result=runImport('a.docx','b.json',(_p,_a,o)=>{assert.equal(o.shell,false);return {status:0,stdout:'{"status":"recipe-import-complete"}'}});assert.equal(result.status,'recipe-import-complete');});
test('recipe reports worker errors',()=>assert.throws(()=>runImport('a.docx','b.json',()=>({status:1,stderr:'bad document'})),/bad document/));
