"""Train a small classifier on YAMNet embeddings; test it on clips/ (never trained on).

Training audio: ESC-50 and UrbanSound8K (both non-commercial licences).
Run inside eval/, after prepare.py.
"""
import csv, io, json, re, urllib.request, zipfile
from pathlib import Path
import numpy as np
import pandas as pd
import librosa
from sklearn.linear_model import LogisticRegression
from sklearn.model_selection import GroupShuffleSplit
import run

SR = 16000
ESC = {"fireworks": "fireworks", "engine": "heavy_engine", "hand_saw": "construction"}
ESC_NONE = ["rain", "wind", "car_horn", "siren", "train", "airplane", "footsteps",
            "laughing", "dog", "clapping", "door_wood_knock", "keyboard_typing",
            "thunderstorm", "crackling_fire", "church_bells", "washing_machine"]
US8K = {"drilling": "construction", "jackhammer": "construction", "engine_idling": "heavy_engine",
        "street_music": "none", "children_playing": "none", "car_horn": "none",
        "siren": "none", "dog_bark": "none", "air_conditioner": "none"}
LIMIT = {"construction": 300, "heavy_engine": 250, "fireworks": 100, "none": 120}  # per source class

# Freesound IDs used in the test set must not appear in training
test_rows = list(csv.DictReader(open("labels.csv", encoding="utf-8-sig")))
used = set()
for r in test_rows:
    m = re.match(r"(\d+)__", r["source_file"]) or re.match(r"\d-(\d+)-", r["source_file"]) \
        or re.match(r"(\d+)-\d+-\d+-\d+\.wav", r["source_file"])
    if m:
        used.add(m[1])

def esc50():
    if not Path("ESC-50-master").exists():
        print("Downloading ESC-50 (about 600 MB)...")
        urllib.request.urlretrieve("https://github.com/karolpiczak/ESC-50/archive/master.zip", "esc.zip")
        zipfile.ZipFile("esc.zip").extractall(".")
    for r in pd.read_csv("ESC-50-master/meta/esc50.csv").itertuples():
        label = ESC.get(r.category) or ("none" if r.category in ESC_NONE else None)
        if label and str(r.src_file) not in used:
            y, _ = librosa.load(f"ESC-50-master/audio/{r.filename}", sr=SR)
            yield y, label, str(r.src_file)

def us8k():
    from datasets import load_dataset, Audio
    print("Downloading UrbanSound8K (about 7 GB, takes a few minutes)...")
    ds = load_dataset("danavery/urbansound8K", split="train").cast_column("audio", Audio(decode=False))
    meta = ds.remove_columns("audio").to_pandas()
    meta = meta[meta["class"].isin(US8K) & ~meta.fsID.astype(str).isin(used)]
    for name, g in meta.groupby("class"):
        for i in g.sample(min(len(g), LIMIT[US8K[name]]), random_state=0).index:
            try:
                y, _ = librosa.load(io.BytesIO(ds[int(i)]["audio"]["bytes"]), sr=SR)
            except Exception:
                continue
            yield y, US8K[name], str(meta.fsID[i])

def main():
    import tensorflow_hub as hub
    model = hub.load("https://tfhub.dev/google/yamnet/1")
    with open(model.class_map_path().numpy().decode()) as f:
        names = [r["display_name"] for r in csv.DictReader(f)]
    silence = names.index("Silence")

    def embed(y):
        out = model(y.astype(np.float32))
        return out[0].numpy(), out[1].numpy()

    X, Y, G = [], [], []
    for source in (esc50, us8k):
        for y, label, group in source():
            scores, emb = embed(y)
            emb = emb[scores[:, silence] < 0.5]          # skip silent frames
            X += list(emb); Y += [label] * len(emb); G += [group] * len(emb)
    X, Y, G = np.array(X), np.array(Y), np.array(G)
    print("Training frames:", dict(pd.Series(Y).value_counts()))

    fit = lambda a, b: LogisticRegression(C=0.01, max_iter=3000, class_weight="balanced").fit(a, b)

    # Choose the threshold on held-out TRAINING recordings, never on the test clips
    tr, va = next(GroupShuffleSplit(1, test_size=0.2, random_state=0).split(X, Y, G))
    clf = fit(X[tr], Y[tr])
    p = clf.predict_proba(X[va][Y[va] == "none"])
    pos = [i for i, c in enumerate(clf.classes_) if c != "none"]
    thr = max(0.5, float(np.quantile(p[:, pos].max(axis=1), 0.98)))
    clf = fit(X, Y)
    classes = list(clf.classes_)

    def head(emb):
        p = clf.predict_proba(emb)
        best = max((c for c in classes if c != "none"), key=lambda c: p[:, classes.index(c)].max())
        return best if p[:, classes.index(best)].max() >= thr else "none"

    base_engine = list(run.GROUPS["heavy_engine"])
    def rule(scores, engine, frames):
        run.GROUPS["heavy_engine"] = base_engine + (["Engine"] if engine else [])
        run.CFG.update(frames_needed=frames, frame_threshold=0.45)
        return run.decide(scores, names)[0]

    results = []
    for r in test_rows:
        y, _ = librosa.load(f"clips/{r['file']}", sr=SR)
        scores, emb = embed(y)
        h, t = head(emb), rule(scores, True, 1)
        results.append({"file": r["file"], "class": r["class"],
                        "current": rule(scores, False, 2), "tuned rule": t,
                        "trained head": h, "head or rule": h if h != "none" else t})
    df = pd.DataFrame(results)
    df.to_csv("results_head.csv", index=False)
    expected = df["class"].map(run.EXPECTED)
    print(f"\nThreshold for trained head: {thr:.2f}")
    for col in ["current", "tuned rule", "trained head", "head or rule"]:
        hit = ((df[col] == expected) & (expected != "none")).sum()
        fa = ((df[col] != "none") & (expected == "none")).sum()
        print(f"{col:14s} detected {hit}/{(expected != 'none').sum()} | false alarms {fa}/{(expected == 'none').sum()}")
    print("\nDetected per class:")
    ok = df[["current", "tuned rule", "trained head", "head or rule"]].eq(expected, axis=0)
    print(ok.groupby(df["class"]).sum().to_string())
    json.dump({"classes": classes, "threshold": thr, "weights": clf.coef_.tolist(),
               "bias": clf.intercept_.tolist()}, open("head.json", "w"))

if __name__ == "__main__":
    main()
