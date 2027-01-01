"""Splits songs with Demucs and reads their words with Whisper. Reads jobs as JSON lines ({id, src, dst, kind}) and prints JSON progress lines.

src: 16-bit 44.1 kHz stereo, all of the left channel then all of the right.
dst: the same layout for vocals, then for drums. The rest of the music is the mix minus these two, so the parts always
add up to the original exactly.
"""
import ctypes, gc, json, os, subprocess, sys, time, wave

os.environ["HF_HUB_OFFLINE"] = "1"
out = os.fdopen(os.dup(1), "w", buffering=1)
os.dup2(2, 1)  # anything a library prints goes to the log, not into the protocol
os.nice(5)

import numpy as np
import torch
from demucs.apply import TensorChunk, apply_model
from demucs.pretrained import get_model

say = lambda **m: out.write(json.dumps(m) + "\n")
device = "mps" if torch.backends.mps.is_available() else "cpu"
model = get_model("htdemucs").eval()


def tidy():
    """Give memory back between songs."""
    gc.collect()
    if device == "mps":
        torch.mps.synchronize()
        torch.mps.empty_cache()
    try:
        ctypes.CDLL(None).malloc_zone_pressure_relief(None, ctypes.c_size_t(0))  # and what macOS keeps aside for later
    except AttributeError:
        pass


KEEP = [model.sources.index("vocals"), model.sources.index("drums")]
part = model.models[0] if hasattr(model, "models") else model  # htdemucs is a bag of one
SEG = int(part.samplerate * part.segment)
STEP = int(0.75 * SEG)
REST = 0.12  # of the time: a pause after every few seconds of song, so the screen gets its turn on the graphics chip


def keep_voice(stems):
    """The voice alone as a small file next to the split song (3.5 MB for 90). The big file goes when room is needed; this one stays, so the voice can be sung over another song at once."""
    dst = stems[: -len(".stems")] + ".voice.m4a"
    try:
        voice = np.memmap(stems, dtype="<i2", mode="r").reshape(4, -1)[:2]
        with wave.open(dst + ".wav", "wb") as f:
            f.setnchannels(2), f.setsampwidth(2), f.setframerate(44100)
            f.writeframes(voice.T.tobytes())
        subprocess.run(["/usr/bin/afconvert", "-f", "m4af", "-d", "aac", "-b", "128000", "-q", "127", dst + ".wav", dst + ".part"], check=True, capture_output=True)
        os.replace(dst + ".part", dst)
    except Exception as e:  # everything works without it, only slower
        print("voice not kept:", e, file=sys.stderr)
    finally:
        for x in (dst + ".wav", dst + ".part"):
            if os.path.exists(x):
                os.remove(x)


def split(job):
    """The same sums as demucs' apply_model(overlap=0.25), a few seconds at a time from file to file: a long song takes no more memory than a short one."""
    raw = np.memmap(job["src"], dtype="<i2", mode="r").reshape(2, -1)
    n = raw.shape[1]
    ref = np.add(raw[0], raw[1], dtype=np.float32) / 65536
    mean, std = float(ref.mean()), float(ref.std(ddof=1)) + 1e-8
    del ref
    weight = torch.cat([torch.arange(1, SEG // 2 + 1), torch.arange(SEG - SEG // 2, 0, -1)]).float()
    weight /= weight.max()
    out = np.memmap(job["dst"] + ".part", dtype="<i2", mode="w+", shape=(2, 2, n))
    parts, total = torch.zeros(2, 2, SEG), torch.zeros(SEG)  # what is still being added up, from `at` on
    part.to(device)
    with torch.inference_mode():
        for at in range(0, n, STEP):
            t = time.monotonic()
            base = max(0, at - SEG)
            near = (torch.from_numpy(raw[:, base : at + 2 * SEG].astype(np.float32))[None] / 32768 - mean) / std
            y = apply_model(part, TensorChunk(near, at - base, SEG), shifts=0, split=False, device=device)[0, KEEP].cpu()
            k = y.shape[-1]
            parts[..., :k] += weight[:k] * y
            total[:k] += weight[:k]
            done = STEP if at + STEP < n else k
            out[..., at : at + done] = ((parts[..., :done] / total[:done] * std).clamp(-1, 1) * 32767).round().short().numpy()
            parts = torch.cat([parts[..., done:], torch.zeros(2, 2, done)], -1)
            total = torch.cat([total[done:], torch.zeros(done)])
            say(id=job["id"], progress=round(min(0.99, (at + k) / n), 3))
            time.sleep((time.monotonic() - t) * REST)
    out.flush()
    del out, raw
    os.replace(job["dst"] + ".part", job["dst"])
    keep_voice(job["dst"])


WHISPER = "mlx-community/whisper-large-v3-turbo-q4"
MADE_UP = {"thank you", "thanks for watching", "thank you for watching", "you", "bye", "mmhmm", "mm", "okay", "oh"}  # what Whisper hears in near silence


def words(job):
    """src: a split song. dst: [[seconds, word], ...] as JSON."""
    import mlx.core as mx
    import mlx_whisper
    from mlx_whisper.audio import N_FRAMES, log_mel_spectrogram, pad_or_trim
    from mlx_whisper.transcribe import ModelHolder
    from scipy.signal import resample_poly

    raw = np.memmap(job["src"], dtype="<i2", mode="r").reshape(4, -1)
    voice = resample_poly((raw[0].astype(np.float32) + raw[1]) / 65536, 160, 441).astype(np.float32)
    # Judge the language from the half minute with the most singing, not from the intro.
    sec = 16000
    level = np.array([np.abs(voice[i : i + sec]).mean() for i in range(0, len(voice), sec)])
    best = max(range(max(1, len(level) - 29)), key=lambda i: level[i : i + 30].sum())
    whisper = ModelHolder.get_model(WHISPER, mx.float16)
    mel = pad_or_trim(log_mel_spectrogram(voice[best * sec : (best + 30) * sec], n_mels=whisper.dims.n_mels), N_FRAMES, axis=-2).astype(mx.float16)
    _, probs = whisper.detect_language(mel)
    r = mlx_whisper.transcribe(voice, path_or_hf_repo=WHISPER, language=max(probs, key=probs.get), word_timestamps=True,
                               condition_on_previous_text=False, hallucination_silence_threshold=2, temperature=(0.0, 0.4), verbose=None)
    out = []
    for s in r["segments"]:
        if "".join(c for c in s["text"].lower() if c.isalpha() or c == " ").strip() in MADE_UP or s["avg_logprob"] < -1.2:
            continue
        out += [[round(float(w["start"]), 2), w["word"].strip()] for w in s["words"]]
    with open(job["dst"] + ".part", "w") as f:
        json.dump(out, f, ensure_ascii=False)
    os.replace(job["dst"] + ".part", job["dst"])
    ModelHolder.model = ModelHolder.model_path = None  # half a gigabyte, and loaded again in a second
    del whisper
    gc.collect()
    mx.clear_cache()


for line in sys.stdin:
    job = json.loads(line)
    try:
        words(job) if job.get("kind") == "words" else split(job)
        say(id=job["id"], done=True)
    except Exception as e:
        print(repr(e), file=sys.stderr)
        say(id=job["id"], error=str(e)[:200] or type(e).__name__)
    tidy()
