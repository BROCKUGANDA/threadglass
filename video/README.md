# THREADGLASS — How It Works, End to End (3:00 explainer)

## Deliverables

| File | What it is |
| --- | --- |
| `threadglass-how-it-works-3min.mp4` | Final film: 1920×1080, 30 fps, 5,400 frames, 3:00 (180.01 s container), H.264 High + AAC LC stereo 48 kHz, narration + UI sound effects (−14.8 LUFS, true peak −2.5 dBFS) |
| `threadglass-how-it-works-3min.srt` | English closed captions (same copy as the burned-in lower-third captions) |
| `threadglass-thumbnail-1920x1080.png` | Video thumbnail, 16:9 full resolution (source: `thumbnail/thumbnail.html`) |
| `threadglass-thumbnail-1280x720.png` | Video thumbnail, YouTube-ready 1280×720 |
| `brand/` | Logo pack: `threadglass-mark.svg`, `threadglass-avatar-1024.png`, horizontal lockups in light-on-dark and dark-on-light (1024 / 2048 px, transparent PNG) |
| `threadglass-film/` | Editable HyperFrames project (`index.html` + 8 scene files, fonts, footage, audio) |
| `raw-footage/` | Screencast frame stores, per-clip MP4s, capture logs, and the saved live AI Analyst JSON response |
| `shots/` | Snapshot review sheets taken from the HyperFrames composition |
| `tooling/` | Capture + encode scripts (`capture_*.mjs`), Playwright research/probes, and local tooling (`ffmpeg-static`, `ffprobe-static`, `puppeteer-core`, `playwright-core`) |

## What the film covers

One concrete chain is followed from start to finish: **Maya Chen (BI Analyst) → Nexus Reporting Agent → MCP Warehouse Bridge → svc-etl-legacy-sync → Production Customer Records**.

| Time | Chapter | What is shown |
| --- | --- | --- |
| 0:00–0:16 | The Thread | Landing 3D topology; live PathSpec proof toggle (`FAIL` → `PASS`); the 4-hop chain builds node by node |
| 0:16–0:37 | Command Overview | Posture 44/100, 41 findings, 48 nodes / 62 edges, 3/5 PathSpec invariants, partial Slack coverage |
| 0:37–1:03 | Inventory + Thread Map | Identity Universe table, hygiene gaps, Thread Map isolate/chain trace, node inspection, per-hop evidence |
| 1:03–1:27 | Counterfactual Lab | Exposure paths and 8-factor scoring; hop-by-hop blast radius playback; severing `edge-flagship-3-bridge` drops critical assets 2 → 0; mitigated replay |
| 1:27–1:52 | PathSpec Studio + CLI | YAML invariant, `Run All Suite` → 3 pass / 2 fail; terminal diff shows target `FAIL → PASS`, unrelated failure unchanged, exit code 1; re-run in Studio shows 4/5 PASS |
| 1:52–2:18 | Remediation Studio | Simulate, verify legitimate access, separation of duties (engineer blocked, CISO approves), apply to counterfactual snapshot, re-verify both invariants PASS |
| 2:18–2:42 | Evidence + AI Analyst | Hash-chain re-verification, Reports Studio, and the grounded AI response (actual live workspace API response, typeset for legibility) |
| 2:42–3:00 | Operate + close | 3D Telemetry Hub, Integrations + PathSpec CI gate, then the end card |

## How it was made

- **Playwright** (`playwright-core`, Chromium 1260) was used to explore the running app, confirm selectors and state transitions, probe the remediation/PathSpec/Counterfactual/Thread Map flows, and diagnose the live AI endpoint. The app used for footage is the local `THREADGLASS` build served on `http://localhost:3344`.
- **Puppeteer** (`puppeteer-core`, Chrome 158) drove the real app through scripted sessions and recorded CDP `Page.startScreencast` frames at 1920×1080 with an injected cursor/click-ripple overlay. Each clip is a real interaction with the product UI, not a mockup.
- **FFmpeg** (static 6.1.1 build) encoded the captured frames to per-clip H.264 MP4s, loudness-normalised the narration to about −16 LUFS / −1.5 dBTP, and was used for QA probes of the finished film. After the HyperFrames render, the final MP4 was mastered with a lossless video stream copy and −1.4 dB audio trim (AAC 192 kbps) to land at −14.8 LUFS integrated and −2.5 dBFS peak; the unmastered render is kept at `raw-footage/render-master-unmastered.mp4`.
- **HyperFrames 0.10.58** (GSAP + local fonts + local media, `assets/` root-relative) is the final compositing and render engine. Scenes are hand-authored, editable HTML/CSS/GSAP compositions with deterministic timings; the render command is `npx hyperframes render --quality looks --workers 4 --strict --output ../threadglass-how-it-works-3min.mp4`. The final render took 15 min 06 s on this machine (screenshot capture · hardware GPU · capture 7 m 40 s · encode 6 m 49 s · audio 3 m 18 s) and is logged in `render-final.log`.
- **Voiceover**: Kokoro-82M local TTS via `npx hyperframes tts`, voice `af_heart`, 8 clips, then normalized with FFmpeg `loudnorm`. **The narration is AI-generated** (disclosed on the end card and here).
- **Sound effects**: bundled CC-credited assets from the `media-use` skill (`click-soft`, `whoosh-short`, `pop`, `impact-bass-1`). There is **no music bed** because no music source was available locally and HeyGen was not signed in; narration + restrained action SFX carry the soundtrack.

## Honest notes

- All product figures (posture 44/100, 41 findings, 48 nodes / 62 edges, 3/5 → 4/5 PASS, exit code 1, risk scores, etc.) come from the seeded **synthetic NORTHSTAR INDUSTRIES** demonstration dataset in the repo.
- Remediations are counterfactual snapshot simulations; the film says so and never claims production IAM is mutated.
- The AI Analyst response shown at 2:18–2:42 is typeset from a **real live response** captured from `POST /api/v1/ai/analyst` (`raw-footage/ai-response.json`, saved after retries because the app's 14 s per-model timeout intermittently returned 502 during capture). The panel is labelled “captured from workspace API”; it is not raw screen recording. The prompt-click/loading shot before it is real app footage.
- The app's live AI endpoint was flaky during capture (model timeouts); no app source code was changed for the video.
- Playback of the 16:9 film is best with sound; synced `.srt` captions are provided as a sidecar, and the film also carries burned-in captions in the bottom console strip.

## Re-running the pipeline

```powershell
# tooling (capture + probe dependencies)
cd video/tooling
node capture_all.mjs        # early clips (slow, full-frame CDP)
node capture_rest.mjs       # remaining clips (optimized CSS-transition cursor)
node capture_missing.mjs    # telemetry + integrations only
node fetch_ai.mjs           # retries the live AI endpoint until it returns JSON

# edit / preview / validate / render the HyperFrames project
cd ../threadglass-film
npx hyperframes preview --background --port 3099
npx hyperframes check --json
npx hyperframes render --quality looks --workers 4 --strict --output ../threadglass-how-it-works-3min.mp4
```

Set `HYPERFRAMES_FFMPEG_PATH`, `HYPERFRAMES_FFPROBE_PATH`, and `HYPERFRAMES_PYTHON` (the local Anaconda Python with `kokoro-onnx`) if they are not already on `PATH`.
