# HOTFIX-005A
Replace src/audio/kokoro.mjs; install Python 3.12 x64 and eSpeak NG x64 (official MSI). From the project root:

```powershell
py -3.12 -m venv .venv-tts
.\.venv-tts\Scripts\python.exe -m pip install -r requirements-tts.txt
npm test
node src/audio/kokoro.mjs
```

First run downloads model weights. Existing NPM dependencies are unchanged. Add `.venv-tts/` to your local git exclude. Audio files are generated in a unique directory. No English fallback for French. The existing mock tests remain compatible; actual Windows synthesis requires local validation.
