import json
import sys
import numpy as np
import soundfile as sf
from kokoro import KPipeline

VOICES = {'ff_siwis': 'f', 'af_heart': 'a', 'am_michael': 'a'}

def main():
    jobs = json.load(sys.stdin)
    pipelines = {}
    for job in jobs:
        voice = job['voice']
        lang = VOICES[voice]
        speed = float(job['speed'])
        if not 0.8 <= speed <= 1.2 or not job['text'].strip():
            raise ValueError('Invalid speed or text')
        if lang not in pipelines:
            pipelines[lang] = KPipeline(lang_code=lang, repo_id='hexgrad/Kokoro-82M', device='cpu')
        chunks = [a.detach().cpu().numpy() if hasattr(a, 'detach') else np.asarray(a) for _, _, a in pipelines[lang](job['text'], voice=voice, speed=speed) if a is not None]
        if not chunks:
            raise RuntimeError('No audio generated')
        sf.write(job['output'], np.concatenate(chunks), 24000, subtype='PCM_16')

if __name__ == '__main__':
    main()
