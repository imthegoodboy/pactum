# Demo video

Rebuild the demo film from the live app (real testnet transactions):

```sh
python -m venv demo/.venv && demo/.venv/Scripts/pip install edge-tts imageio-ffmpeg
demo/.venv/Scripts/python demo/narrate.py                 # voice-over from script.json
cd web && pnpm exec tsx scripts/demo-record.ts            # record scenes (Edge, QoreX test wallets)
demo/.venv/Scripts/python demo/assemble.py                # edit: cards, crossfades, music, voice
```

Output: `demo/out/pactum-demo.mp4` (1920x1080, about two minutes).
