"""Cut raw downloads into 5 s, 16 kHz mono clips and write labels.csv.

Put files in raw/<class>/ where <class> is one of:
drilling hammering sawing heavy_engine fireworks loud_music speech traffic
"""
import csv, re
from pathlib import Path
import numpy as np
import librosa, soundfile as sf

SR, LEN, PER_CLASS, MIXES = 16000, 5 * 16000, 10, 5
CLASSES = ["drilling", "hammering", "sawing", "heavy_engine",
           "fireworks", "loud_music", "speech", "traffic"]
EXT = {".wav", ".mp3", ".flac", ".ogg", ".aif", ".aiff", ".m4a"}
rms = lambda x: float(np.sqrt(np.mean(x ** 2)))

def source_info(p):
    m = re.match(r"(\d+)__(.+?)__", p.name)            # Freesound download name
    if m:
        return f"https://freesound.org/s/{m[1]}/", m[2], "FILL"
    if re.match(r"\d-\d+-[A-Z]-\d+\.wav$", p.name):    # ESC-50
        return "https://github.com/karolpiczak/ESC-50", "see ESC-50 LICENSE", "CC BY-NC 3.0"
    if re.match(r"\d+-\d+-\d+\.flac$", p.name):        # LibriSpeech
        return "https://www.openslr.org/12", "LibriSpeech", "CC BY 4.0"
    return "FILL", "FILL", "FILL"

def segments(p):
    y, _ = librosa.load(p, sr=SR, mono=True)
    if len(y) < 2 * SR:
        return []
    if len(y) < LEN:
        y = np.pad(y, (0, LEN - len(y)))
    parts = [y[i:i + LEN] for i in range(0, len(y) - LEN + 1, LEN)]
    return [s for s in parts if rms(s) > 0.005]        # skip near-silence

Path("clips").mkdir(exist_ok=True)
rows, made = [], {}
for c in CLASSES:
    files = sorted(p for p in Path("raw", c).rglob("*") if p.suffix.lower() in EXT)
    pool = [(p, segments(p)) for p in files]
    made[c] = []
    depth = 0
    while len(made[c]) < PER_CLASS and any(depth < len(s) for _, s in pool):
        for p, s in pool:                              # one per source first
            if depth < len(s) and len(made[c]) < PER_CLASS:
                name = f"{c}_{len(made[c]) + 1:02d}.wav"
                sf.write(f"clips/{name}", s[depth], SR)
                made[c].append(s[depth])
                rows.append([name, c, p.name, *source_info(p)])
        depth += 1
    n_src = len({r[2] for r in rows if r[1] == c})
    print(f"{c:13s} {len(made[c]):2d} clips from {n_src} sources")

for i, (d, v) in enumerate(zip(made["drilling"][:MIXES], made["speech"][:MIXES]), 1):
    mix = d + v * (rms(d) / rms(v))                    # equal loudness
    mix = mix / max(1.0, float(np.abs(mix).max()))
    name = f"speech_over_drilling_{i:02d}.wav"
    sf.write(f"clips/{name}", mix, SR)
    rows.append([name, "speech_over_drilling", f"drilling_{i:02d} + speech_{i:02d}",
                 "derived", "derived", "see both sources"])

with open("labels.csv", "w", newline="") as f:
    w = csv.writer(f)
    w.writerow(["file", "class", "source_file", "source_url", "author", "licence"])
    w.writerows(rows)
print(f"\n{len(rows)} clips written. Fill every FILL in labels.csv.")
