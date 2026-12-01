"""Edit the recorded scenes, title cards and voice-over into the demo film.

    demo/.venv/Scripts/python demo/assemble.py
Output: demo/out/pactum-demo.mp4 (1920x1080, 30 fps, H.264 + AAC).
"""
import json
import re
import subprocess
from pathlib import Path

import imageio_ffmpeg

ROOT = Path(__file__).parent
OUT = ROOT / "out"
FRAMES = OUT / "frames"
VOICE = OUT / "voice"
WORK = OUT / "work"
FFMPEG = imageio_ffmpeg.get_ffmpeg_exe()

FPS = 30
W, H = 1920, 1080
LEAD = 0.5  # silence before each scene's narration
TAIL = 0.8  # breathing room after it
XFADE = 0.6  # crossfade between scenes
MAX_WAIT = 2.2  # a chain wait is shown for at most this long
MAX_SPEEDUP = 1.25  # never speed real interaction up beyond this

ORDER = ["intro", "landing", "create", "sign", "verify", "evidence", "mine", "outro"]
CARDS = {"intro": OUT / "card-intro.png", "outro": OUT / "card-outro.png"}


def run(args: list[str]) -> None:
    proc = subprocess.run([FFMPEG, "-hide_banner", "-loglevel", "error", "-y", *args], capture_output=True, text=True)
    if proc.returncode != 0:
        raise RuntimeError(proc.stderr[-2000:])


def media_duration(path: Path) -> float:
    probe = subprocess.run([FFMPEG, "-hide_banner", "-i", str(path)], capture_output=True, text=True)
    m = re.search(r"Duration: (\d+):(\d+):(\d+\.\d+)", probe.stderr)
    h, mnt, s = m.groups()
    return int(h) * 3600 + int(mnt) * 60 + float(s)


def card_scene(scene: str, seconds: float) -> Path:
    """A still title card with a slow push-in."""
    out = WORK / f"{scene}.mp4"
    frames = int(round(seconds * FPS))
    zoom = f"zoompan=z='1+0.045*on/{frames}':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d=1:s={W}x{H}:fps={FPS}"
    run([
        "-loop", "1", "-framerate", str(FPS), "-i", str(CARDS[scene]),
        "-vf", f"scale=3840:-1,{zoom},format=yuv420p",
        "-frames:v", str(frames), "-c:v", "libx264", "-preset", "medium", "-crf", "17", str(out),
    ])
    return out


def recorded_scene(scene: str, target: float) -> tuple[Path, float]:
    """Frames -> video: chain waits sped up, then fitted to the narration."""
    meta = json.loads((FRAMES / scene / "meta.json").read_text())
    frames = meta["frames"]
    t_first = frames[0]["t"]
    t_end = meta["end"]

    spans = [s for s in meta["fast"] if s.get("end")]
    raw_total = t_end - t_first
    wait_total = sum(s["end"] - s["start"] for s in spans)
    # Shrink chain waits only as much as the narration needs: the progress
    # steps stay on screen while the voice describes them.
    if raw_total <= target or wait_total == 0:
        factor = 1.0
    else:
        keep = max(wait_total - (raw_total - target), MAX_WAIT * len(spans))
        factor = min(1.0, keep / wait_total)

    def wait_factor(t: float) -> float:
        return factor if any(s["start"] <= t < s["end"] for s in spans) else 1.0

    durations = []
    for i, f in enumerate(frames):
        nxt = frames[i + 1]["t"] if i + 1 < len(frames) else t_end
        durations.append(max(0.0, nxt - f["t"]) * wait_factor(f["t"]))
    natural = sum(durations)

    # Fit: speed up gently if the action outruns the narration; otherwise
    # hold the last frame until the narration has finished.
    speed = min(MAX_SPEEDUP, natural / target) if natural > target else 1.0
    durations = [d / speed for d in durations]
    length = max(target, sum(durations))
    durations[-1] += length - sum(durations)

    listing = WORK / f"{scene}.ffconcat"
    lines = ["ffconcat version 1.0"]
    for f, d in zip(frames, durations):
        if d <= 0:
            continue
        lines.append(f"file '{(FRAMES / scene / f['file']).as_posix()}'")
        lines.append(f"duration {d:.5f}")
    lines.append(f"file '{(FRAMES / scene / frames[-1]['file']).as_posix()}'")
    listing.write_text("\n".join(lines) + "\n")

    out = WORK / f"{scene}.mp4"
    run([
        "-f", "concat", "-safe", "0", "-i", str(listing),
        "-vf", f"fps={FPS},scale={W}:{H}:flags=lanczos,format=yuv420p",
        "-t", f"{length:.3f}", "-c:v", "libx264", "-preset", "medium", "-crf", "17", str(out),
    ])
    print(f"  {scene:9s} natural {natural:5.1f}s  speed {speed:.2f}x  final {length:5.1f}s")
    return out, length


def scene_audio(scene: str, length: float) -> Path:
    out = WORK / f"{scene}.wav"
    delay = int(LEAD * 1000)
    run([
        "-i", str(VOICE / f"{scene}.mp3"),
        "-af", f"adelay={delay}|{delay},apad,loudnorm=I=-16:TP=-1.5:LRA=7",
        "-t", f"{length:.3f}", "-ar", "48000", "-ac", "2", str(out),
    ])
    return out


def music_bed(total: float) -> Path:
    """A soft, slowly alternating A / F#m pad; ducked under the voice later."""
    out = WORK / "music.wav"
    chord_a = "0.5*sin(2*PI*220*t)+0.35*sin(2*PI*277.18*t)+0.3*sin(2*PI*329.63*t)+0.12*sin(2*PI*440*t)"
    chord_b = "0.5*sin(2*PI*185*t)+0.35*sin(2*PI*220*t)+0.3*sin(2*PI*277.18*t)+0.12*sin(2*PI*369.99*t)"
    env = "(0.5-0.5*cos(2*PI*t/16))"
    expr = f"0.11*((1-{env})*({chord_a})+{env}*({chord_b}))*(0.85+0.15*sin(2*PI*t/5))"
    run([
        "-f", "lavfi", "-i", f"aevalsrc='{expr}':s=48000:d={total:.2f}",
        "-af", f"lowpass=f=1400,aecho=0.8:0.6:420:0.3,afade=t=in:d=2.5,afade=t=out:st={total - 3.5:.2f}:d=3.5",
        "-ac", "2", str(out),
    ])
    return out


def main() -> None:
    WORK.mkdir(parents=True, exist_ok=True)
    voice = json.loads((VOICE / "durations.json").read_text())

    clips: list[tuple[Path, Path, float]] = []
    for scene in ORDER:
        target = LEAD + voice[scene] + TAIL
        if scene in CARDS:
            video, length = card_scene(scene, target), target
            print(f"  {scene:9s} card {length:5.1f}s")
        else:
            video, length = recorded_scene(scene, target)
        clips.append((video, scene_audio(scene, length), length))

    # Chain the scenes with crossfades, video and audio alike.
    inputs: list[str] = []
    for video, audio, _ in clips:
        inputs += ["-i", str(video), "-i", str(audio)]
    parts = []
    offset = 0.0
    v_prev, a_prev = "[0:v]", "[1:a]"
    for k in range(1, len(clips)):
        offset += clips[k - 1][2] - XFADE
        v_out, a_out = f"[v{k}]", f"[a{k}]"
        parts.append(f"{v_prev}[{2 * k}:v]xfade=transition=fade:duration={XFADE}:offset={offset:.3f}{v_out}")
        parts.append(f"{a_prev}[{2 * k + 1}:a]acrossfade=d={XFADE}:c1=tri:c2=tri{a_out}")
        v_prev, a_prev = v_out, a_out
    total = sum(c[2] for c in clips) - XFADE * (len(clips) - 1)

    music = music_bed(total)
    m_index = len(clips) * 2
    inputs += ["-i", str(music)]
    parts.append(f"{a_prev}asplit=2[voice][key]")
    parts.append(f"[{m_index}:a][key]sidechaincompress=threshold=0.03:ratio=8:attack=30:release=600[duck]")
    parts.append("[voice][duck]amix=inputs=2:duration=first:normalize=0,alimiter=limit=0.95[aout]")
    parts.append(f"{v_prev}fade=t=in:st=0:d=0.6,fade=t=out:st={total - 0.8:.3f}:d=0.8[vout]")

    final = OUT / "pactum-demo.mp4"
    run([
        *inputs,
        "-filter_complex", ";".join(parts),
        "-map", "[vout]", "-map", "[aout]",
        "-c:v", "libx264", "-preset", "slow", "-crf", "18", "-pix_fmt", "yuv420p", "-r", str(FPS),
        "-c:a", "aac", "-b:a", "192k", "-movflags", "+faststart",
        str(final),
    ])
    print(f"\n{final}  {media_duration(final):.1f}s  {final.stat().st_size / 1e6:.1f} MB")


main()
