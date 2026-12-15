import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {loadConfig} from '../src/config.ts';
const base=loadConfig('config/pedagora.json');
test('configuration valide',()=>assert.equal(base.id,'pedagora'));
for(const [name,patch] of [['production',{environment:'production'}],['URL production',{baseUrl:'https://pedagora.example.com'}],['Ollama distant',{ollama:{...base.ollama,baseUrl:'http://example.com'}}],['langue absente',{languages:['fr']}],['vidéo invalide',{video:{width:720,height:480,fps:30}}]] as const) {
 test(name,()=>{const dir=mkdtempSync(join(tmpdir(),'video-'));try{const p=join(dir,'config.json');writeFileSync(p,JSON.stringify({...base,...patch}));assert.throws(()=>loadConfig(p));}finally{rmSync(dir,{recursive:true,force:true});}});
}
