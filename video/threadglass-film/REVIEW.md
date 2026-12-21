# REVIEW — THREADGLASS: How It Works, End to End

## Creative calls

- The film follows **one concrete chain** (Maya Chen → Nexus Reporting Agent → MCP Warehouse Bridge → svc-etl-legacy-sync → Production Customer Records) through eight chapters so the viewer sees the same risk mapped, simulated, codified, remediated, attested and re-run in CI.
- **Real product footage is the hero.** UI captures were driven through scripted Playwright/Puppeteer sessions against the local app, with an injected cursor and click ripple. Annotation plates were added only where in-app copy is too small or too dense to read at 1080p.
- **A persistent console strip** (chapter, captions, timecode, film progress) doubles as the accessibility layer. At 28 px captions stay readable at phone width even though the raw UI footage is dense.
- **The PathSpec CLI beat** takes over the whole frame for 6 seconds. It was built from real output of `npx tsx src/cli/threadglass.ts diff --mitigate edge-flagship-3-bridge`: target rule FAIL → PASS, unrelated rule unchanged FAIL, suite 4 passed / 1 failed, exit code 1. The honesty of the still-red CI gate is the point.
- **Storylines not built:** "The Blast Radius in One Take" and "The Terminal Takeover" (see `STORYLINES.md`).
- **AI Analyst response treatment:** the live workspace endpoint returned a grounded response after several retries, but the UI's 14-second per-model timeout made the drawer result unreliable to screen-record. The film uses real prompt-click footage, then cuts to an editorial "grounded by construction" composition with the **exact returned JSON** typeset and labelled "captured from workspace API". This is a deliberate hybrid, disclosed in the film, README and here.
- **Ending:** three imperatives ("Map the path. Simulate the blast radius. Prove the fix.") land on the narration, leave, and hand off to the THREADGLASS lockup over the orbital mark. No music bed was available; the close uses three soft pops and one low impact.

## Measured vs looked at

- **Measured:** `hyperframes check --json` returns ok: lint 0 errors / 0 warnings, runtime 0 / 0, layout 0 errors / 0 warnings, contrast pass on 76 samples.
- **Measured (final render):** `threadglass-how-it-works-3min.mp4` is 64,726,783 bytes, 180.01 s container, 5,400 video frames at 1920×1080 / 30 fps, H.264 High yuv420p (~2.69 Mbps video) + AAC LC stereo 48 kHz. EBU R128 on the mastered file: integrated −14.8 LUFS, LRA 3.3 LU, true peak −2.5 dBFS. Render log: 15 min 06 s wall (capture 7 m 40 s · encode 6 m 49 s · audio 3 m 18 s, 4 workers, hardware GPU).
- **Measured (source narration):** LUFS after `loudnorm`: s1 −16.2, s2 −16.7, s3 −16.4, s4 −15.9, s5 −16.3, s6 −16.5, s7 −16.4, s8 −16.6; true peaks −1.5 to −1.4 dBTP. The HyperFrames render mix measured −13.4 LUFS / −1.1 dBFS peak; the delivered file was mastered with video stream copy and a −1.4 dB audio trim to −14.8 LUFS / −2.5 dBFS.
- **Measured:** 60 snapshots across all eight scenes plus targeted re-snapshots after fixes (S1 callout, S2 camera, S4 camera, S6 camera, S7 footer, S8 camera and end card).
- **Looked at (not measured):** 1080p and contact-sheet frames for composition, cropping, text clipping, timing of UI actions against captions, and end-card overlaps.
- **Sound was measured, not heard.** Levels, peaks, duration and SFX placement were checked numerically; no one on this run auditioned the mix by ear.
- **Not run end-to-end on a real device/phone.** Captions and plates were designed for 360 px legibility, and the 28 px caption floor was checked automatically, but no phone playback test was performed.
- **Final output checked frame by frame at the seam level:** a 30-frame contact sheet plus full-resolution extracts at 1.6, 25.5, 35.8, 36.0, 79.0, 102.6, 137.5, 157.0, 172.8 and 179.0 s were pulled from the encoded MP4 and reviewed (`final-check/`).

## Problems found and fixed during review

1. **End-card brand lockup appeared before the three imperatives** (all overlapping at 171–175 s). Fixed by hiding `#s8-brand` until 13.44 s local and setting initial hidden states for its children.
2. **`.dim` helper collided with a global scrim class**, making the terminal kicker and end-card kicker overlap. Renamed the scrim to `.scrim`.
3. **Encoding corruption from a PowerShell round-trip** turned middle dots, arrows and em dashes into mojibake (`Â·`, `â†’`). Repaired all scene files with a CP1252 reverse-map; verified the characters again.
4. **S1 callout covered the Reset button** at 13.4 s. Moved plate from top 92 to 68 px.
5. **S2 camera cropped the sidebar at medium zoom.** Kept the sidebar intact at the posture/KPI stages; S4, S6 and S8 cameras recentred so the shell logo and sign-in controls are not sliced.
6. **AI panel footer overlapped itself** at 2:37. Shortened copy and set `white-space: nowrap`.
7. **S8 opening 3D drift and end card:** replaced the accidental `.dim` overlay and verified every line state at 171.2, 171.5, 172.8, 173.8, 174.6, 175.4, 176.2, 179.6.

## Warnings kept on purpose

- `hyperframes check` still reports 8 × `text_below_floor` craft warnings and 1 × `line_unread` on the closing credits block.
  - The under-28 px items are UI chrome/micro-labels (console-strip kicker, "THREADGLASS · HOW IT WORKS" footer, chain node role labels at 10–11 px, terminal meta labels, AI panel labels at 12–15 px, end-card disclosure). Every line a viewer must follow is at 28 px or larger: captions 28 px, plates 34–46 px, terminal rows 30–35 px, AI panel body 16.5–23 px at an effective 856 px column, end-card lines 104 px and brand 122 px.
  - The closing credits line enters at 14.15 s local and holds 3.5 s, meeting the `0.5 + 0.3 × words` rule; it is deliberately small legal/scope text (synthetic data, simulation-only, AI voice disclosure).
- **No music bed.** The `media-use` skill's music sources (HeyGen catalog) were unavailable without sign-in, and local MusicGen was not installed. The film uses narration plus sparse, measured SFX rather than an unverified synthetic score.

## Weakest shot / what to change with more time

- **Weakest shot:** the 2:18–2:42 AI response panel is information-dense (a full structured JSON answer typeset in an 860 px panel) and its body copy sits around 15.5–17.5 px, below the 28 px ideal. With another pass I would split that beat into two screens: (1) the executive summary + confirmed evidence at 24–28 px, (2) inferred vs missing info + recommended action.
- **Second improvement:** with a stable model endpoint, re-record the real AI drawer result instead of the typeset hybrid panel.
- **Third improvement:** add a licensed ambient pulse bed at −24 LUFS under the narration, with a single lift into the end-card brand hit.
