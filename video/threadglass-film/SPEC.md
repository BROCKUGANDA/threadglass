# SPEC — THREADGLASS: How It Works, End to End

```text
GOAL:      In three minutes, a security or product viewer understands how THREADGLASS follows one compromised identity from inventory to graph, simulation, executable proof, safe remediation, evidence and continuous operation.
OUTPUT:    HyperFrames, 1920 x 1080, 30 fps, 180.0 s, H.264 + AAC, 16:9.
TIME:      180 s x 30 fps = 5,400 frames. Eight chapters: 16.0 / 21.0 / 26.2 / 23.8 / 25.0 / 26.0 / 24.2 / 17.8 s.
LOOK:      Ground: product UI #0B1012, panels #11191B / #182326, hairline #293638.
           Ink #E9E7DF, muted #A3B1AC, copper #E99A65, cyan #86C7CF, mint #BCE4D3, coral #F07167, gold #E8BF73.
           Display: Plus Jakarta Sans 700, captions Manrope 500, micro-labels IBM Plex Mono.
           Medium: real 1080p product footage inside a 2D camera (12-18% push for context, up to 50-100% detail zooms), opaque dark annotation plates and a persistent bottom console strip holding chapter, captions, timecode and film progress.
           Light: flat UI capture with zero decorative glow on type; plates carry a 0 18px 46px rgba(0,0,0,.45) shadow. No grain, no vignette on UI.
OBJECTS:   1) Real THREADGLASS screens: landing hero + PathSpec proof, Command Overview, Identity Universe, Thread Map, Exposure Paths, Counterfactual Lab, PathSpec Studio, CLI output, Remediation Studio, Evidence Vault, Reports, AI response, 3D Telemetry Hub, Integrations.
           2) The chain: Maya Chen -> Nexus Reporting Agent -> MCP Warehouse Bridge -> svc-etl-legacy-sync -> Production Customer Records (4 hops, 3 edges in the landing proof, 4-hop chain in Thread Map).
           3) Console strip: 1920 x 112 px, 8/8 chapter kicker, 27 px chapter title, 28 px caption, 00:00 timecode, copper progress fill.
           4) Terminal world: 1712 x 772 px panel on #080D0F grid, 16 px labels, 30-35 px mono rows, pill verdicts, 92 px exit-code numeral.
           5) Grounded AI response: typeset from the actual API JSON, 860 x 854 px panel beside an editorial column.
           6) End card: orbital mark and 640 px oval eye on flat ink, 104 px stacked lines, 122 px THREADGLASS wordmark, 37 px tagline.
MOTION:    Arrivals: power3.out, 0.32-0.42 s, y 14-24 px, blur 6-10 px -> 0. Camera: power2.inOut, 1.0-1.35 s. Exits: power2.in, 0.20-0.24 s, y -8 px. Captions: 0.15 s in / 0.11 s out. Chain nodes: 0.24 s + arrows 0.18 s, ~0.35-0.9 s apart following the spoken chain. UI cursor motion is real-time captured (some clips 0.61-1.72x for pacing). No floating loops; only continuous rotation is the real 3D topology footage and the end-card orbit (8.8 s).
SHOTS:     0:00-0:16  Landing hero 3D + simulated fix toggle; chain builds over two shots; PASS outline + callout.
           0:16-0:37  Overview: posture 44/100 (plate), 41 findings / 34 identities / 10 AI & MCP (plate), 3/5 PASS + Slack 61% (plate).
           0:37-1:03  Identity Universe table with scroll; Thread Map isolate chain -> inspect Nexus -> click MCP, legacy service, customer records; four plates.
           1:03-1:27  Exposure Paths detail zoom -> Counterfactual Lab -> play 5 hops -> sever edge -> 2 -> 0 critical -> replay mitigated 2-hop graph; three plates.
           1:27-1:52  PathSpec Studio baseline -> Run All Suite 3/5 -> Terminal diff (FAIL->PASS, unrelated FAIL, exit 1) -> after-mitigation Studio 4/5, exit 1.
           1:52-2:18  Remediation Studio: simulate -> engineer blocked -> switch to CISO -> approve -> apply & re-verify; five plates.
           2:18-2:42  Evidence Vault re-verify -> Reports Studio -> AI prompt click -> grounded response world with three-section editorial column.
           2:42-3:00  Telemetry 3D drag + Crown Core -> Integrations with CI gate plate -> end card lines -> brand lockup.
BANNED:    Stock robot/AI imagery, purple-blue gradients, floating glass cards, slide bullets, three-card feature rows, logo docked in a corner, arbitrary glowing rings on UI, music-less jump-cut montage, unlabeled mock UI, voice repeating on-screen plate copy word-for-word, fabricated metrics.
QA:        check passes lint/runtime/layout/contrast; 60+ snapshots reviewed; key frames: 0.1 (hero + mark + chain start), 13.4 (PASS callout clear of Reset button), 25.5 (posture plate), 35.8 (proof plate), 50.8 (isolated chain), 79.0 (mitigation collapse + plate), 102.6 (terminal complete), 137.5 (verified remediation), 157.0 (AI response panel), 171.4/172.8/174.6 (end-card lines), 179.6 (final brand lockup).
```
