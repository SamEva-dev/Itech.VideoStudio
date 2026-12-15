import json
import sys

VOICES = {'ff_siwis': 'f', 'af_heart': 'a', 'am_michael': 'a'}

def main():
    voice, speed, output = sys.argv[1:]
    if voice not in VOICES or not 0.5 <= float(speed) <= 2:
        raise ValueError('Invalid voice or speed')
    text = json.load(sys.stdin)['text']
    if not isinstance(text, str) or not text.strip():
        raise ValueError('Empty text')
    import numpy as np
    import soundfile as sf
    from kokoro import KPipeline
    pipeline = KPipeline(lang_code=VOICES[voice], repo_id='hexgrad/Kokoro-82M', device='cpu')
    chunks = [audio.detach().cpu().numpy() if hasattr(audio, 'detach') else np.asarray(audio) for _, _, audio in pipeline(text, voice=voice, speed=float(speed)) if audio is not None]
    if not chunks:
        raise RuntimeError('No audio generated')
    sf.write(output, np.concatenate(chunks), 24000, subtype='PCM_16')

if __name__ == '__main__':
    main()
