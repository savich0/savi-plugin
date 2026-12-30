# Video Polish

A Claude plugin that cleans up videos you record of yourself, so a phone or laptop recording looks and sounds like it came from a proper setup.

Share a recording and say "polish this video". Claude looks at the clip, says what needs fixing, and agrees a plan with you.

## What it does

**Free, on your machine (ffmpeg):**

- **Voice:** removes rumble, hum and steady hiss, lowers room noise between words, softens harsh s sounds, evens out the level and sets web-standard loudness (-16 LUFS, or -14 for social).
- **Lighting and color:** brightens a dim recording toward a natural level, adds a little contrast and color, removes grain, sharpens slightly, and can warm or cool the picture.
- **Before/after preview:** a side-by-side clip to judge the result.

**Paid, through Higgsfield (credits, only after you say yes to each step's cost):**

- **Background swap:** cuts you out of the room and places you in front of a new one (your photo or a generated office, law library, city window or studio backdrop), softly blurred so it looks real.
- **Relight:** regenerates the lighting so your face matches the new room.
- **Upscale:** sharper picture for recordings below 1080p.
- **Outfit swap:** off unless you ask. It regenerates your body and often looks fake on a talking head, so it's tried on five seconds first.

Your voice always comes from the free step, so the paid tools can't change how you sound or knock the sound out of sync.

## Setup

1. ffmpeg and Python 3 must be installed where Claude runs (they are in Claude's cloud workspace).
2. The paid steps need Higgsfield's connector, which isn't in Claude's connector list: you add it yourself as a custom connector. In Claude's settings, add a custom connector named Higgsfield with the server address `https://mcp.higgsfield.ai/mcp` (the address on Higgsfield's own MCP page), then connect and sign in with your Higgsfield account in the browser. There's no API key. Installing this plugin in Claude Code also adds it, from `.mcp.json`. Higgsfield's free plan has no monthly credits, so paid steps need a plan or credits you buy. Without the connector, the free steps still work.
3. Optional: install DeepFilterNet (`pip install deepfilternet`) for stronger noise removal in loud rooms. The plugin uses it automatically when its `deepFilter` command is present.

## Trying it

It isn't listed in a marketplace yet. To try it in Claude Code from a copy of this branch:

```bash
claude --plugin-dir ./video-polish
```

## Layout

```
video-polish/
  .claude-plugin/plugin.json
  .mcp.json                                   Higgsfield connector
  skills/polish-video/SKILL.md                the workflow Claude follows
  skills/polish-video/references/higgsfield.md  what Higgsfield's tools do and cost
  skills/polish-video/references/backgrounds.md background looks and prompts
  skills/polish-video/scripts/polish.py       the free local steps
  tests/run_tests.sh                          offline tests on made-up clips
```

`polish.py` can also be run by hand:

```bash
P=skills/polish-video/scripts/polish.py
python3 $P probe clip.mp4
python3 $P audio clip.mp4 voice.wav
python3 $P light clip.mp4 lit.mp4 --warmth 0.2
python3 $P finish lit.mp4 voice.wav polished.mp4
python3 $P compare clip.mp4 polished.mp4 before-after.mp4
```

## Tests

`bash video-polish/tests/run_tests.sh` builds a dim, noisy 20-second test clip and checks every step, including compositing over a new background. It makes no Higgsfield calls and costs nothing.
