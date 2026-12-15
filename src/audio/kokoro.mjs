import { mkdir, writeFile, stat } from 'node:fs/promises';
import { join, resolve, dirname }  from 'node:path';
import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { pathToFileURL, fileURLToPath } from 'node:url';
export const MODEL = 'hexgrad/Kokoro-82M';
export function pythonBackend() {
  const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
  const python = join(root, '.venv-tts', ...(process.platform === 'win32' ? ['Scripts','python.exe'] : ['bin','python']));
  return { generate: async (text, {voice, speed}) => ({ save: async path => {
    const result = spawnSync(python, [join(root,'src/audio/kokoro_worker.py'),voice,String(speed),resolve(path)], {input:JSON.stringify({text}), encoding:'utf8', timeout:600000, windowsHide:true, env:{...process.env,PYTHONUTF8:'1'}});
    if (result.error || result.status !== 0) throw new Error(`Kokoro Python: ${result.error?.message ?? result.stderr ?? 'échec'}`);
  }}) };
}
export const samples = Object.freeze([
  { lang: 'fr', voice: 'ff_siwis', text: 'Bienvenue dans Pedagora Pilot. Découvrez comment organiser vos promotions et accompagner vos stagiaires tout au long de leur formation.' },
  { lang: 'en', voice: 'af_heart', text: 'Welcome to Pedagora Pilot. Discover how to organize your training cohorts and support your learners throughout their training.' },
  { lang: 'en', voice: 'am_michael', text: 'Welcome to Pedagora Pilot. Discover how to organize your training cohorts and support your learners throughout their training.' }
]);
export function inspectWav(path, probe = spawnSync) {
  const result = probe('ffprobe', ['-v','error','-show_streams','-show_format','-of','json',path], { encoding:'utf8', timeout:30000, windowsHide:true });
  if (result.error || result.status !== 0) throw new Error('FFprobe indisponible ou fichier audio invalide');
  const data = JSON.parse(result.stdout);
  const stream = data.streams?.find(s => s.codec_type === 'audio');
  const duration = Number(data.format?.duration);
  if (!stream || !Number.isFinite(duration) || duration <= 0 || !String(data.format?.format_name).split(',').includes('wav')) throw new Error('WAV invalide');
  return { durationSeconds:duration, sampleRate:Number(stream.sample_rate), channels:stream.channels, codec:stream.codec_name };
}
export async function generateSamples({load, root = 'output/pedagora/voices', probe = inspectWav} = {}) {
  const dir = join(root, randomUUID());
  await mkdir(dir,{recursive:true});
  const tts = await (load ?? pythonBackend)();
  const report = {model:MODEL, device:'cpu', backend:'kokoro-python', publicationApproved:false, samples:[]};
  for (const sample of samples) {
    const file = `${sample.lang}-${sample.voice}.wav`;
    const path = join(dir,file);
    const start = performance.now();
    const audio = await tts.generate(sample.text,{voice:sample.voice,speed:1});
    await audio.save(path);
    const media = await probe(path);
    report.samples.push({...sample,file,bytes:(await stat(path)).size, generationSeconds:(performance.now()-start)/1000,media});
  }
  await writeFile(join(dir,'report.json'),JSON.stringify(report,null,2));
  return dir;
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  generateSamples().then(dir => console.log(`Échantillons générés : ${dir}`)).catch(error => { console.error(error.message); process.exitCode = 1; });
}
