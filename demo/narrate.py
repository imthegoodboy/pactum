"""Generate the voice-over: one audio file per scene, plus their durations.

    demo/.venv/Scripts/python demo/narrate.py
"""
import asyncio
import json
import re
import subprocess
from pathlib import Path

import edge_tts
import imageio_ffmpeg

ROOT = Path(__file__).parent
OUT = ROOT / "out" / "voice"
FFMPEG = imageio_ffmpeg.get_ffmpeg_exe()


def duration(path: Path) -> float:
    """Length of a media file in seconds (parsed from ffmpeg's probe output)."""
    probe = subprocess.run([FFMPEG, "-hide_banner", "-i", str(path)], capture_output=True, text=True)
    m = re.search(r"Duration: (\d+):(\d+):(\d+\.\d+)", probe.stderr)
    if not m:
        raise RuntimeError(f"cannot read duration of {path}")
    h, mnt, s = m.groups()
    return int(h) * 3600 + int(mnt) * 60 + float(s)


async def main() -> None:
    script = json.loads((ROOT / "script.json").read_text(encoding="utf-8"))
    OUT.mkdir(parents=True, exist_ok=True)
    durations = {}
    for scene in script["scenes"]:
        mp3 = OUT / f"{scene['id']}.mp3"
        for attempt in range(5):
            try:
                tts = edge_tts.Communicate(scene["text"], script["voice"], rate=script["rate"])
                await tts.save(str(mp3))
                break
            except Exception as err:  # the service drops connections now and then
                if attempt == 4:
                    raise
                print(f"  retrying {scene['id']} ({type(err).__name__})")
                await asyncio.sleep(2 + attempt * 3)
        durations[scene["id"]] = round(duration(mp3), 3)
        print(f"{scene['id']:9s} {durations[scene['id']]:6.2f}s")
    (OUT / "durations.json").write_text(json.dumps(durations, indent=2))
    print(f"total voice: {sum(durations.values()):.1f}s")


asyncio.run(main())
