#!/usr/bin/env bash
# Free, offline tests for polish.py on made-up clips. No Higgsfield calls.
# Usage: bash video-polish/tests/run_tests.sh
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
P="python3 -I $HERE/../skills/polish-video/scripts/polish.py"
W="$(mktemp -d)"
trap 'rm -rf "$W"' EXIT
pass=0; fail=0
check() { if eval "$2"; then echo "ok   - $1"; pass=$((pass+1)); else echo "FAIL - $1"; fail=$((fail+1)); fi; }
j() { python3 -c "import json,sys; print(json.load(open('$1'))$2)"; }

# A dim 20-second "talking head": test pattern darkened, a quiet voice-like tone with hiss and hum.
ffmpeg -hide_banner -loglevel error -y \
  -f lavfi -i "testsrc2=size=1280x720:rate=30:duration=20" \
  -f lavfi -i "sine=frequency=180:duration=20:sample_rate=48000" \
  -f lavfi -i "anoisesrc=color=pink:amplitude=0.02:duration=20:sample_rate=48000" \
  -f lavfi -i "sine=frequency=60:duration=20:sample_rate=48000" \
  -filter_complex "[0:v]eq=brightness=-0.25:gamma=0.7[v];[1:a]volume=0.05,tremolo=f=4:d=0.9[voice];[3:a]volume=0.01[hum];[voice][2:a][hum]amix=inputs=3:normalize=0[a]" \
  -map "[v]" -map "[a]" -c:v libx264 -pix_fmt yuv420p -c:a aac "$W/raw.mp4"

$P probe "$W/raw.mp4" > "$W/probe.json"
check "probe reads 20 seconds" "[ \$(j $W/probe.json \"['seconds']\" | cut -d. -f1) -eq 20 ]"
check "probe counts 2 pieces of 15s" "[ \$(j $W/probe.json \"['pieces_of_15s']\") -eq 2 ]"
check "probe flags the dark picture" "grep -q 'picture is dark' $W/probe.json"

$P audio "$W/raw.mp4" "$W/voice.wav" --engine ffmpeg > "$W/audio.json"
check "audio lands near -16 LUFS" "python3 -c \"import json;d=json.load(open('$W/audio.json'));exit(0 if abs(d['loudness_after_lufs']+16)<1.5 else 1)\""

$P light "$W/raw.mp4" "$W/lit.mp4" > "$W/light.json"
check "light makes the picture brighter" "python3 -c \"import json;d=json.load(open('$W/light.json'));exit(0 if d['brightness_after']>d['brightness_before']+10 else 1)\""

$P split "$W/lit.mp4" "$W/pieces" --max 15 > "$W/split.json"
check "split makes 2 pieces" "[ \$(ls $W/pieces/piece_*.mp4 | wc -l) -eq 2 ]"
check "no piece over 15s" "! grep -q warning $W/split.json"

$P join "$W/joined.mp4" $W/pieces/piece_*.mp4 > "$W/join.json"
check "join keeps the length" "python3 -c \"import json;d=json.load(open('$W/join.json'));exit(0 if abs(d['seconds']-20)<0.2 else 1)\""

$P finish "$W/joined.mp4" "$W/voice.wav" "$W/final.mp4" > "$W/finish.json"
check "finish has no sync warning" "! grep -q warning $W/finish.json"
check "final has picture and sound" "[ \$(ffprobe -v error -show_entries stream=codec_type -of csv=p=0 $W/final.mp4 | sort -u | wc -l) -eq 2 ]"

# Cut-out with a see-through layer (what a background-removal tool returns), over a new background.
ffmpeg -hide_banner -loglevel error -y -f lavfi -i "testsrc2=size=640x360:rate=30:duration=4" \
  -vf "format=rgba,geq=r='r(X,Y)':g='g(X,Y)':b='b(X,Y)':a='if(lt(hypot(X-320,Y-180),120),255,0)'" \
  -c:v png "$W/cutout.mov"
ffmpeg -hide_banner -loglevel error -y -f lavfi -i "color=c=0x2a3d5c:size=1920x1080:duration=1" -frames:v 1 "$W/office.png"
$P composite "$W/cutout.mov" "$W/office.png" "$W/comp.mp4" --bg-blur 4 > "$W/comp.json"
check "composite over an image" "python3 -c \"import json;d=json.load(open('$W/comp.json'));exit(0 if d['size']=='640x360' and abs(d['seconds']-4)<0.2 else 1)\""

# Green-screen style result.
ffmpeg -hide_banner -loglevel error -y -f lavfi -i "color=c=0x00FF00:size=640x360:rate=30:duration=3" \
  -vf "drawbox=x=220:y=80:w=200:h=200:color=0xd09070:t=fill" -c:v libx264 -pix_fmt yuv420p "$W/green.mp4"
$P composite "$W/green.mp4" "$W/office.png" "$W/comp2.mp4" --key 00FF00 > /dev/null
G=$(ffmpeg -hide_banner -i "$W/comp2.mp4" -vf "crop=40:40:10:10,signalstats,metadata=print:key=lavfi.signalstats.VAVG" -frames:v 1 -f null - 2>&1 | grep -o 'VAVG=[0-9.]*' | head -1 | cut -d= -f2)
check "green backing is gone" "python3 -c \"exit(0 if float('$G')>110 else 1)\""

$P compare "$W/raw.mp4" "$W/final.mp4" "$W/compare.mp4" --seconds 5 > /dev/null
check "before/after preview made" "[ -s $W/compare.mp4 ]"

echo "$pass passed, $fail failed"
[ "$fail" -eq 0 ]
