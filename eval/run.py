"""Evaluate pretrained YAMNet on clips/ using the gameplan's decision rule."""
import csv, json
from pathlib import Path
import numpy as np
import pandas as pd
import librosa
import matplotlib; matplotlib.use("Agg")
import matplotlib.pyplot as plt
from sklearn.metrics import confusion_matrix, ConfusionMatrixDisplay

GROUPS = {   # provisional: replace with A's label map
    "construction": ["Drill", "Jackhammer", "Hammer", "Power tool", "Sawing"],
    "heavy_engine": ["Heavy engine (low frequency)"],
    "fireworks": ["Fireworks", "Firecracker"],
}
SPEECH = ["Speech"]
CFG = {"frame_threshold": 0.45, "frames_needed": 2, "speech_threshold": 0.35}
for path in ("config.json", "../contract/config.json"):
    if Path(path).exists():
        found = json.loads(Path(path).read_text())
        CFG.update({k: found[k] for k in CFG if k in found})
        break
EXPECTED = {"drilling": "construction", "hammering": "construction",
            "sawing": "construction", "speech_over_drilling": "construction",
            "heavy_engine": "heavy_engine", "fireworks": "fireworks",
            "loud_music": "none", "speech": "none", "traffic": "none"}

def decide(scores, names):
    """scores: (frames, 521). Returns (predicted group, voiced)."""
    best = ("none", 0, 0.0)
    for group, labels in GROUPS.items():
        s = scores[:, [names.index(x) for x in labels]].max(axis=1)
        hit = (group, int((s >= CFG["frame_threshold"]).sum()), float(s.max()))
        if hit[1] >= CFG["frames_needed"] and hit[1:] > best[1:]:
            best = hit
    voiced = bool(scores[:, [names.index(x) for x in SPEECH]].max() >= CFG["speech_threshold"])
    return best[0], voiced

def main():
    import tensorflow_hub as hub
    model = hub.load("https://tfhub.dev/google/yamnet/1")
    with open(model.class_map_path().numpy().decode()) as f:
        names = [r["display_name"] for r in csv.DictReader(f)]
    rows = []
    for r in csv.DictReader(open("labels.csv")):
        y, _ = librosa.load(f"clips/{r['file']}", sr=16000, mono=True)
        scores = model(y.astype(np.float32))[0].numpy()
        pred, voiced = decide(scores, names)
        rows.append({"file": r["file"], "class": r["class"],
                     "expected": EXPECTED[r["class"]], "predicted": pred, "voiced": voiced})
    df = pd.DataFrame(rows)
    df["correct"] = df.expected == df.predicted
    df.to_csv("results.csv", index=False)
    summary = df.groupby("class").agg(clips=("file", "size"), correct=("correct", "sum"),
                                      voiced=("voiced", "sum"))
    summary["rate_%"] = (100 * summary.correct / summary.clips).round()
    print("Settings:", CFG)
    print(summary.to_string())
    neg = df[df.expected == "none"]
    print(f"\nFalse alarms: {(neg.predicted != 'none').sum()} of {len(neg)}")
    mix = df[df["class"] == "speech_over_drilling"]
    print(f"Voice gate caught: {mix.voiced.sum()} of {len(mix)} mixed clips")
    spk = df[df["class"] == "speech"]
    print(f"Voice gate caught: {spk.voiced.sum()} of {len(spk)} speech clips")
    labels = [*GROUPS, "none"]
    cm = confusion_matrix(df.expected, df.predicted, labels=labels)
    ConfusionMatrixDisplay(cm, display_labels=labels).plot(xticks_rotation=30, colorbar=False)
    plt.tight_layout(); plt.savefig("confusion.png", dpi=150)

if __name__ == "__main__":
    main()
