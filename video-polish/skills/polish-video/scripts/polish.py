#!/usr/bin/env python3
"""polish.py: free, local steps for cleaning up a self-recorded video.

Everything here runs on the machine with ffmpeg and costs nothing. The paid
Higgsfield steps (background removal, relight, upscale, outfit swap) happen
through the Higgsfield connector; this script prepares clips for them and puts
their results back together.

Subcommands
  probe     IN                      facts about the clip, as JSON
  audio     IN OUT.wav              clean the voice track (noise, hum, level)
  light     IN OUT.mp4              brighten and color-correct a dim recording
  split     IN OUTDIR               cut into pieces of at most --max seconds
  composite FG BG OUT.mp4           put a cut-out subject over a new background
  join      OUT.mp4 SEG [SEG ...]   join processed pieces back in order
  finish    VIDEO AUDIO.wav OUT.mp4 put the cleaned voice on the final video
  compare   BEFORE AFTER OUT.mp4    side-by-side preview of the first seconds

Only the Python standard library and ffmpeg/ffprobe are needed.
"""
import argparse
import json
import math
import os
import re
import shutil
import subprocess
import sys
import tempfile

FFMPEG = shutil.which("ffmpeg")
FFPROBE = shutil.which("ffprobe")


def die(msg):
    print(f"error: {msg}", file=sys.stderr)
    sys.exit(1)


def need_ffmpeg():
    if not FFMPEG or not FFPROBE:
        die("ffmpeg and ffprobe are needed. Install ffmpeg first.")


def run(cmd, capture=False):
    """Run a command. With capture, return stderr text (ffmpeg reports there)."""
    p = subprocess.run(cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)
    if p.returncode != 0:
        tail = "\n".join(p.stderr.strip().splitlines()[-15:])
        die(f"command failed: {' '.join(cmd[:6])} ...\n{tail}")
    return p.stderr if capture else p.stdout


def ffprobe_json(path):
    out = run([FFPROBE, "-v", "error", "-print_format", "json",
               "-show_format", "-show_streams", path])
    return json.loads(out)


def stream(info, kind):
    for s in info.get("streams", []):
        if s.get("codec_type") == kind:
            return s
    return None


def parse_rate(r):
    if not r or r in ("0/0",):
        return None
    if "/" in r:
        a, b = r.split("/")
        return float(a) / float(b) if float(b) else None
    return float(r)


def duration(path):
    info = ffprobe_json(path)
    d = info.get("format", {}).get("duration")
    return float(d) if d else 0.0


def has_alpha(path):
    v = stream(ffprobe_json(path), "video")
    pf = (v or {}).get("pix_fmt", "")
    return bool(re.search(r"(yuva|rgba|argb|bgra|abgr|gbrap|ya8|ya16)", pf))


def is_image(path):
    return os.path.splitext(path)[1].lower() in (".png", ".jpg", ".jpeg", ".webp", ".bmp", ".tif", ".tiff")


# ---------------------------------------------------------------- measures

def measure_loudness(path):
    """Integrated loudness (LUFS), true peak (dBTP) and loudness range, via loudnorm."""
    err = run([FFMPEG, "-hide_banner", "-nostats", "-i", path, "-vn",
               "-af", "loudnorm=I=-16:TP=-1.5:LRA=11:print_format=json",
               "-f", "null", "-"], capture=True)
    m = re.search(r"\{[^{}]*\"input_i\"[^{}]*\}", err, re.S)
    if not m:
        return None
    return json.loads(m.group(0))


def measure_noise_floor(path):
    """Rough noise floor: the quietest 50 ms RMS level in the track, in dB."""
    err = run([FFMPEG, "-hide_banner", "-nostats", "-i", path, "-vn",
               "-af", "asetnsamples=n=2400,astats=metadata=1:reset=1,"
                      "ametadata=print:key=lavfi.astats.Overall.RMS_level",
               "-f", "null", "-"], capture=True)
    vals = []
    for m in re.finditer(r"RMS_level=(-?[\d.]+|-inf)", err):
        if m.group(1) != "-inf":
            vals.append(float(m.group(1)))
    if not vals:
        return None
    vals.sort()
    return round(vals[max(0, len(vals) // 20)], 1)  # 5th percentile, skips digital silence


def measure_luma(path, samples=20):
    """Average brightness (0-255) and spread, sampled across the clip."""
    d = duration(path) or 1.0
    step = max(d / samples, 0.04)
    err = run([FFMPEG, "-hide_banner", "-nostats", "-i", path,
               "-vf", f"fps=1/{step:.3f},scale=320:-2,signalstats,"
                      "metadata=print:key=lavfi.signalstats.YAVG",
               "-an", "-f", "null", "-"], capture=True)
    vals = [float(x) for x in re.findall(r"YAVG=([\d.]+)", err)]
    if not vals:
        return None
    return round(sum(vals) / len(vals), 1)


# ---------------------------------------------------------------- probe

def cmd_probe(a):
    info = ffprobe_json(a.input)
    v, au = stream(info, "video"), stream(info, "audio")
    d = float(info.get("format", {}).get("duration") or 0)
    out = {
        "file": os.path.basename(a.input),
        "seconds": round(d, 2),
        "width": v and v.get("width"),
        "height": v and v.get("height"),
        "fps": v and round(parse_rate(v.get("avg_frame_rate")) or 0, 2),
        "video_codec": v and v.get("codec_name"),
        "has_audio": bool(au),
        "pieces_of_15s": math.ceil(d / 15) if d else 0,
    }
    if v and v.get("tags", {}).get("rotate"):
        out["rotate"] = v["tags"]["rotate"]
    if au:
        ln = measure_loudness(a.input)
        if ln:
            out["loudness_lufs"] = float(ln["input_i"])
            out["true_peak_db"] = float(ln["input_tp"])
        out["noise_floor_db"] = measure_noise_floor(a.input)
    if v:
        out["brightness_0_255"] = measure_luma(a.input)
    # Plain-language hints for the skill to pass on.
    hints = []
    if au:
        if out.get("loudness_lufs") is not None and out["loudness_lufs"] < -24:
            hints.append("voice is quiet; the audio step will bring it up to a normal level")
        nf = out.get("noise_floor_db")
        if nf is not None and nf > -55:
            hints.append("noticeable background noise or hum between words")
    else:
        hints.append("no sound track found")
    b = out.get("brightness_0_255")
    if b is not None:
        if b < 90:
            hints.append("picture is dark; the free lighting step will help, relight helps more")
        elif b > 170:
            hints.append("picture is bright or washed out")
    if out["seconds"] > 15:
        hints.append(f"Higgsfield video tools take 15 seconds at a time, so this clip would go in {out['pieces_of_15s']} pieces")
    out["hints"] = hints
    print(json.dumps(out, indent=2))


# ---------------------------------------------------------------- audio

def cmd_audio(a):
    if not stream(ffprobe_json(a.input), "audio"):
        die("this file has no sound track")
    tmp = tempfile.mkdtemp(prefix="polish-audio-")
    raw = os.path.join(tmp, "raw.wav")
    run([FFMPEG, "-hide_banner", "-y", "-i", a.input, "-vn", "-ac", "1", "-ar", "48000", raw])

    engine = a.engine
    deep = shutil.which("deepFilter")
    if engine == "auto":
        engine = "deepfilter" if deep else "ffmpeg"
    src = raw
    if engine == "deepfilter":
        if not deep:
            die("DeepFilterNet's deepFilter command isn't installed; use --engine ffmpeg")
        outdir = os.path.join(tmp, "df")
        os.makedirs(outdir)
        subprocess.run([deep, raw, "-o", outdir], check=True,
                       stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        cands = [os.path.join(outdir, f) for f in os.listdir(outdir) if f.endswith(".wav")]
        if not cands:
            die("DeepFilterNet produced no file")
        src = cands[0]
        denoise = []
    else:
        # Spectral denoise that follows the noise floor; strength from --denoise.
        nr = {"off": 0, "light": 8, "medium": 14, "strong": 22}[a.denoise]
        denoise = [f"afftdn=nr={nr}:nf=-40:tn=1"] if nr else []
    floor = measure_noise_floor(src)
    if floor is not None and a.denoise != "off":
        # Gentle gate a little above the hiss: pulls noise down between words
        # by up to 12 dB without cutting the voice off.
        thr = 10 ** ((min(max(floor, -75), -25) + 8) / 20)
        rng = {"light": 0.5, "medium": 0.25, "strong": 0.15}[a.denoise]
        denoise.append(f"agate=threshold={thr:.5f}:ratio=3:range={rng}:attack=5:release=180")

    chain = [
        "highpass=f=80",            # rumble, desk thumps, AC hum's low end
        "lowpass=f=16000",
        *denoise,
        "deesser=i=0.3",            # soften harsh s sounds
        "acompressor=threshold=-21dB:ratio=3:attack=8:release=120:makeup=2",
    ]
    pre = ",".join(chain)
    # Two-pass loudness normalisation to the target (default -16 LUFS, good for web video).
    tgt = a.target
    stage = os.path.join(tmp, "stage.wav")
    run([FFMPEG, "-hide_banner", "-y", "-i", src, "-af", pre, "-ar", "48000", stage])
    ln = measure_loudness(stage) or {}
    if ln and ln.get("input_i") not in (None, "-inf"):
        norm = (f"loudnorm=I={tgt}:TP=-1.5:LRA=11:measured_I={ln['input_i']}:"
                f"measured_TP={ln['input_tp']}:measured_LRA={ln['input_lra']}:"
                f"measured_thresh={ln['input_thresh']}:offset={ln['target_offset']}:linear=true")
    else:
        norm = f"loudnorm=I={tgt}:TP=-1.5:LRA=11"
    run([FFMPEG, "-hide_banner", "-y", "-i", stage, "-af", norm, "-ar", "48000",
         "-c:a", "pcm_s16le", a.output])
    before = measure_loudness(raw) or {}
    after = measure_loudness(a.output) or {}
    lb = float(before["input_i"]) if before else None
    la = float(after["input_i"]) if after else None
    nb, na = measure_noise_floor(raw), measure_noise_floor(a.output)
    print(json.dumps({
        "output": a.output,
        "engine": engine,
        "loudness_before_lufs": lb,
        "loudness_after_lufs": la,
        # Gap between the voice and the hiss underneath it; bigger is cleaner.
        "voice_over_noise_before_db": round(lb - nb, 1) if None not in (lb, nb) else None,
        "voice_over_noise_after_db": round(la - na, 1) if None not in (la, na) else None,
    }, indent=2))
    shutil.rmtree(tmp, ignore_errors=True)


# ---------------------------------------------------------------- light

def cmd_light(a):
    mean = measure_luma(a.input)
    if mean is None:
        die("couldn't read the picture")
    target = a.target
    m, t = max(mean, 8) / 255.0, target / 255.0
    # eq's gamma maps v -> v^(1/gamma); solve mean^(1/g) = target.
    g = math.log(m) / math.log(t) if 0 < t < 1 else 1.0
    g = 1.0 + (g - 1.0) * a.strength
    g = min(max(g, 0.75), 1.7)
    contrast = 1.0 + 0.06 * a.strength
    sat = 1.0 + 0.10 * a.strength
    vf = [f"eq=gamma={g:.3f}:contrast={contrast:.3f}:saturation={sat:.3f}"]
    if a.warmth:
        # colortemperature: 6500 neutral; lower is warmer.
        vf.append(f"colortemperature=temperature={6500 - 1200 * a.warmth:.0f}:mix=0.6")
    if a.denoise:
        vf.append("hqdn3d=1.5:1.5:4:4")   # grain from dim rooms and phone cameras
    vf.append(f"unsharp=5:5:{0.35 * a.strength:.2f}")
    v = stream(ffprobe_json(a.input), "video")
    cmd = [FFMPEG, "-hide_banner", "-y", "-i", a.input, "-vf", ",".join(vf),
           "-c:v", "libx264", "-preset", "medium", "-crf", "18", "-pix_fmt", "yuv420p"]
    cmd += ["-c:a", "copy"] if stream(ffprobe_json(a.input), "audio") else ["-an"]
    run(cmd + ["-movflags", "+faststart", a.output])
    print(json.dumps({
        "output": a.output,
        "brightness_before": mean,
        "brightness_after": measure_luma(a.output),
        "gamma": round(g, 3),
        "size": v and f"{v.get('width')}x{v.get('height')}",
    }, indent=2))


# ---------------------------------------------------------------- split / join

def cmd_split(a):
    d = duration(a.input)
    os.makedirs(a.outdir, exist_ok=True)
    n = max(1, math.ceil(d / a.max))
    # Equal pieces, a little under the limit, so no piece is a sliver.
    seg = d / n
    has_a = bool(stream(ffprobe_json(a.input), "audio"))
    pieces = []
    for i in range(n):
        # Re-encode each piece on its own, so the cut lands on the exact frame.
        name = f"piece_{i:03d}.mp4"
        start = i * seg
        length = seg if i < n - 1 else d - start
        cmd = [FFMPEG, "-hide_banner", "-y", "-ss", f"{start:.3f}", "-i", a.input,
               "-t", f"{length:.3f}", "-c:v", "libx264", "-preset", "medium", "-crf", "16",
               "-pix_fmt", "yuv420p"]
        cmd += ["-c:a", "aac", "-b:a", "192k"] if has_a else ["-an"]
        run(cmd + ["-movflags", "+faststart", os.path.join(a.outdir, name)])
        pieces.append(name)
    manifest = {"source": os.path.basename(a.input), "seconds": round(d, 3),
                "pieces": [{"file": p, "seconds": round(duration(os.path.join(a.outdir, p)), 3)}
                           for p in pieces]}
    over = [p for p in manifest["pieces"] if p["seconds"] > a.max + 0.05]
    if over:
        manifest["warning"] = "some pieces run over the limit; re-split with a lower --max"
    with open(os.path.join(a.outdir, "manifest.json"), "w") as f:
        json.dump(manifest, f, indent=2)
    print(json.dumps(manifest, indent=2))


def cmd_join(a):
    if not a.segments:
        die("give the pieces to join, in order")
    first = stream(ffprobe_json(a.segments[0]), "video")
    w, h = first["width"], first["height"]
    fps = a.fps or round(parse_rate(first.get("avg_frame_rate")) or 30, 3)
    tmp = tempfile.mkdtemp(prefix="polish-join-")
    norm = []
    for i, s in enumerate(a.segments):
        # Paid tools can hand back a different size, frame rate or codec; even them out.
        out = os.path.join(tmp, f"n{i:03d}.mp4")
        run([FFMPEG, "-hide_banner", "-y", "-i", s,
             "-vf", f"scale={w}:{h}:force_original_aspect_ratio=decrease,"
                    f"pad={w}:{h}:(ow-iw)/2:(oh-ih)/2,fps={fps},format=yuv420p",
             "-an", "-c:v", "libx264", "-preset", "medium", "-crf", "16", out])
        norm.append(out)
    lst = os.path.join(tmp, "list.txt")
    with open(lst, "w") as f:
        for p in norm:
            f.write(f"file '{p}'\n")
    run([FFMPEG, "-hide_banner", "-y", "-f", "concat", "-safe", "0", "-i", lst,
         "-c", "copy", "-movflags", "+faststart", a.output])
    total = duration(a.output)
    print(json.dumps({"output": a.output, "pieces": len(norm), "seconds": round(total, 3),
                      "size": f"{w}x{h}", "fps": fps, "note": "video only; add the voice with finish"},
                     indent=2))
    shutil.rmtree(tmp, ignore_errors=True)


# ---------------------------------------------------------------- composite

def cmd_composite(a):
    fg_info = ffprobe_json(a.fg)
    fv = stream(fg_info, "video")
    if not fv:
        die("the cut-out file has no picture")
    w, h = fv["width"], fv["height"]
    fps = parse_rate(fv.get("avg_frame_rate")) or 30
    d = duration(a.fg)

    bg_in = ["-loop", "1", "-framerate", f"{fps:.3f}", "-t", f"{d:.3f}", "-i", a.bg] if is_image(a.bg) \
        else ["-stream_loop", "-1", "-t", f"{d:.3f}", "-i", a.bg]
    bg_chain = (f"[1:v]scale={w}:{h}:force_original_aspect_ratio=increase,crop={w}:{h},"
                f"setsar=1,fps={fps:.3f}")
    if a.bg_blur:
        bg_chain += f",gblur=sigma={a.bg_blur}"   # soft-focus look, like a real lens
    bg_chain += "[bg]"

    inputs = ["-i", a.fg] + bg_in
    feather = f",gblur=sigma={a.feather}:planes=8" if a.feather else ""  # planes=8 is alpha only
    if a.matte:
        inputs += ["-i", a.matte]
        fg_chain = f"[2:v]scale={w}:{h},format=gray[m];[0:v][m]alphamerge,format=yuva420p{feather}[fg]"
    elif a.key:
        fg_chain = (f"[0:v]chromakey=0x{a.key.lstrip('#')}:{a.similarity}:0.08,"
                    f"despill=type={'blue' if a.key.lower().lstrip('#').startswith('0000') else 'green'},"
                    f"format=yuva420p{feather}[fg]")
    else:
        if not has_alpha(a.fg):
            die("the cut-out has no see-through layer; pass --matte MATTE or --key COLOR")
        fg_chain = f"[0:v]format=yuva420p{feather}[fg]"

    fc = f"{bg_chain};{fg_chain};[bg][fg]overlay=0:0:shortest=1,format=yuv420p[out]"
    cmd = [FFMPEG, "-hide_banner", "-y", *inputs, "-filter_complex", fc, "-map", "[out]"]
    cmd += ["-map", "0:a?", "-c:a", "aac", "-b:a", "192k"]
    run(cmd + ["-c:v", "libx264", "-preset", "medium", "-crf", "18",
               "-movflags", "+faststart", a.output])
    print(json.dumps({"output": a.output, "seconds": round(duration(a.output), 3),
                      "size": f"{w}x{h}"}, indent=2))


# ---------------------------------------------------------------- finish / compare

def cmd_finish(a):
    vd, ad = duration(a.video), duration(a.audio)
    drift = round(vd - ad, 3)
    cmd = [FFMPEG, "-hide_banner", "-y", "-i", a.video, "-i", a.audio,
           "-map", "0:v:0", "-map", "1:a:0"]
    if a.reencode or a.output.endswith(".mp4") and stream(ffprobe_json(a.video), "video").get("codec_name") != "h264":
        cmd += ["-c:v", "libx264", "-preset", "medium", "-crf", "18", "-pix_fmt", "yuv420p"]
    else:
        cmd += ["-c:v", "copy"]
    cmd += ["-c:a", "aac", "-b:a", "192k", "-shortest", "-movflags", "+faststart", a.output]
    run(cmd)
    res = {"output": a.output, "seconds": round(duration(a.output), 3),
           "video_minus_audio_seconds": drift}
    if abs(drift) > 0.15:
        res["warning"] = ("picture and voice differ in length; check lip sync near the end "
                          "before using this")
    print(json.dumps(res, indent=2))


def cmd_compare(a):
    v = stream(ffprobe_json(a.before), "video")
    h = min(v["height"], 720) if v else 720
    fc = (f"[0:v]scale=-2:{h},setsar=1,drawtext=text='Before':x=20:y=20:fontsize=36:"
          f"fontcolor=white:box=1:boxcolor=black@0.5[l];"
          f"[1:v]scale=-2:{h},setsar=1,drawtext=text='After':x=20:y=20:fontsize=36:"
          f"fontcolor=white:box=1:boxcolor=black@0.5[r];[l][r]hstack=inputs=2[out]")
    cmd = [FFMPEG, "-hide_banner", "-y", "-t", str(a.seconds), "-i", a.before,
           "-t", str(a.seconds), "-i", a.after, "-filter_complex", fc, "-map", "[out]",
           "-map", "1:a?", "-c:v", "libx264", "-crf", "22", "-preset", "veryfast",
           "-c:a", "aac", "-shortest", a.output]
    p = subprocess.run(cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)
    if p.returncode != 0:  # drawtext needs a font; fall back without labels
        fc2 = re.sub(r",drawtext=[^\[]*", "", fc)
        cmd[cmd.index(fc)] = fc2
        run(cmd)
    print(json.dumps({"output": a.output, "seconds": a.seconds}, indent=2))


def main():
    need_ffmpeg()
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = p.add_subparsers(dest="cmd", required=True)

    s = sub.add_parser("probe"); s.add_argument("input"); s.set_defaults(fn=cmd_probe)

    s = sub.add_parser("audio"); s.add_argument("input"); s.add_argument("output")
    s.add_argument("--engine", choices=["auto", "ffmpeg", "deepfilter"], default="auto")
    s.add_argument("--denoise", choices=["off", "light", "medium", "strong"], default="medium")
    s.add_argument("--target", type=float, default=-16.0, help="loudness in LUFS (-16 web, -14 social)")
    s.set_defaults(fn=cmd_audio)

    s = sub.add_parser("light"); s.add_argument("input"); s.add_argument("output")
    s.add_argument("--target", type=float, default=120.0, help="target average brightness 0-255")
    s.add_argument("--strength", type=float, default=0.8)
    s.add_argument("--warmth", type=float, default=0.0, help="-1 cooler .. 1 warmer")
    s.add_argument("--no-denoise", dest="denoise", action="store_false")
    s.set_defaults(fn=cmd_light)

    s = sub.add_parser("split"); s.add_argument("input"); s.add_argument("outdir")
    s.add_argument("--max", type=float, default=15.0); s.set_defaults(fn=cmd_split)

    s = sub.add_parser("join"); s.add_argument("output"); s.add_argument("segments", nargs="+")
    s.add_argument("--fps", type=float); s.set_defaults(fn=cmd_join)

    s = sub.add_parser("composite"); s.add_argument("fg"); s.add_argument("bg"); s.add_argument("output")
    s.add_argument("--matte", help="black-and-white matte video, white = keep")
    s.add_argument("--key", help="solid backing color to remove, like 00FF00")
    s.add_argument("--similarity", type=float, default=0.12)
    s.add_argument("--feather", type=float, default=1.0, help="soften cut-out edges")
    s.add_argument("--bg-blur", type=float, default=0.0, help="blur the background, e.g. 6")
    s.set_defaults(fn=cmd_composite)

    s = sub.add_parser("finish"); s.add_argument("video"); s.add_argument("audio"); s.add_argument("output")
    s.add_argument("--reencode", action="store_true"); s.set_defaults(fn=cmd_finish)

    s = sub.add_parser("compare"); s.add_argument("before"); s.add_argument("after"); s.add_argument("output")
    s.add_argument("--seconds", type=float, default=10); s.set_defaults(fn=cmd_compare)

    a = p.parse_args()
    a.fn(a)


if __name__ == "__main__":
    main()
