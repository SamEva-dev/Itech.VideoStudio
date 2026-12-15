import { spawnSync } from 'node:child_process';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
export function importArgs(source, output) {
  if (!source || !/\.docx$/i.test(source)) throw new Error('DOCX source required');
  if (!output || !/\.json$/i.test(output)) throw new Error('JSON output required');
  return [fileURLToPath(new URL('./import_docx.py',import.meta.url)),resolve(source),resolve(output)];
}
export function runImport(source, output, runner=spawnSync) {
  const args=importArgs(source,output);
  const local=resolve('.venv-tts',process.platform==='win32'?'Scripts/python.exe':'bin/python');
  const python=process.env.VIDEOSTUDIO_PYTHON || (existsSync(local)?local:(process.platform==='win32'?'python':'python3'));
  const r=runner(python,args,{encoding:'utf8',shell:false,env:{...process.env,PYTHONUTF8:'1'},maxBuffer:1024*1024});
  if(r.error) throw r.error;
  if(r.status!==0) throw new Error(r.stderr||'DOCX import failed');
  return JSON.parse(r.stdout);
}
if(process.argv[1] && resolve(process.argv[1])===fileURLToPath(import.meta.url)) {
  try {
    const source=process.argv[2];
    const output=process.argv[3] || resolve('output/pedagora/recipe-imports',randomUUID(),'recipe.json');
    console.log(JSON.stringify({...runImport(source,output),output},null,2));
  } catch(e) { console.error(e.message); process.exitCode=1; }
}
