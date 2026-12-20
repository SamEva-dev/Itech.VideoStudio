import json
import sys
import re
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
        pause_ms = job.get('pauseMs', 300)
        if type(pause_ms) is not int or not 0 <= pause_ms <= 1000:
            raise ValueError('Invalid pause')
        aliases = job.get('pronunciations', {})
        if not isinstance(aliases, dict) or len(aliases) > 32:
            raise ValueError('Invalid pronunciations')
        for word, spoken in aliases.items():
            if not isinstance(word, str) or not re.fullmatch(r'[^\W_][\w-]{0,31}', word) or '_' in word or not isinstance(spoken, str) or len(spoken) > 80 or not re.fullmatch(r"[^\W_]+(?:[ '’-][^\W_]+)*", spoken):
                raise ValueError('Invalid pronunciation')
        # One pass: replacements cannot cascade, and partial words are untouched.
        pattern = re.compile(r'(?<![\w-])(?:' + '|'.join(re.escape(w) for w in sorted(aliases, key=len, reverse=True)) + r')(?![\w-])') if aliases else None
        chunks = []
        for block in (line.strip() for line in job['text'].splitlines() if line.strip()):
            spoken = pattern.sub(lambda match: aliases[match.group()], block) if pattern else block
            parts = [a.detach().cpu().numpy() if hasattr(a, 'detach') else np.asarray(a) for _, _, a in pipelines[lang](spoken, voice=voice, speed=speed) if a is not None]
            if not parts:
                raise RuntimeError('No audio generated for block')
            if chunks and pause_ms:
                chunks.append(np.zeros(pause_ms * 24, dtype=np.float32))
            chunks.extend(parts)
        if not chunks:
            raise RuntimeError('No audio generated')
        sf.write(job['output'], np.concatenate(chunks), 24000, subtype='PCM_16')

if __name__ == '__main__':
    main()
