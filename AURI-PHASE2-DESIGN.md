# AURI Phase 2 — Production Architecture (Design)

**Status:** SPEC-FIRST design doc. The Blender and implementation agents build
against this; nothing here is implementation code.
**Branch:** `auri-production` (off `auri-mascot` @ `2de4185`).
**Stack:** Next 16, React 19, three 0.187.0 installed. `@react-three/fiber`
(v9) and `@react-three/drei` (v10) are **not** installed — add them (free npm).
**Standing rules:** always free, best-layouts template library, 390px
mobile-fit, independent QA before handover, pre-handover gate. No FLUX/BFL.

## 0. Inspection corrections (verified Dec 8, 2026)

Read the files; the coordinator's brief was right except where noted:

- `components/Genie.tsx`: `speakViaCloud` is at line **816** (not ~808),
  `speak()` at **876** (not ~877). Live `onState` callback at **~1340**.
  `lib/genie-live.ts` `playAudio` at **853** (not ~856).
- `public/auri/auri-body.glb` is 34,140 B, FROZEN — confirmed.
- **THINKING never fires in Live mode today.** `setThinking(true)` exists
  only in the browser path (`answer()`, Genie.tsx:1005, 450 ms timer).
  The Live `onState` callback (Genie.tsx:1340) maps only
  listening/speaking/else. Phase 2 must derive thinking for Live from real
  events (§3) — it is not a free state.
- `playPcmAudio` (lib/audio-playback.ts) has exactly **one** caller
  (Genie.tsx:829), so the analyser tap belongs inside it and covers all
  cloud-TTS playback.
- The Blender file was opened and inspected: `AuriBody` is one mesh of
  **1,062 verts, no shape keys, no armature, no modifiers**; 7 circuit
  tubes of 84 verts each; materials `AuriCeramic`, `AuriGold` only.
  This decides §5.
- Regression baseline is **114/0** (`npm run test:regression`, run twice —
  QA-REPORT-auri-phase1.md:213). Phase 2 must stay 114/0.
- Bundle baseline: **210,144 B gzip lazy total** (three+GLB 203,396 B + host
  chunk 6,748 B) vs the 204,800 B budget — the ~211 KB decision is
  **still open with the user** (§7). This doc makes no budget decision.

## 1. Component boundaries + file layout

```
components/auri/
  AuriCharacter.tsx        # R3F Canvas host. Replaces Auri.tsx as the hero host.
                           # Owns: tier switching, first-frame SVG cover, DPR,
                           # pause offscreen/hidden, context-lost fallback.
  AuriScene.tsx            # R3F scene: lights, camera, <AuriRiggedModel/>,
                           # particles. No Genie imports.
  AuriAnimationController.ts  # Pure controller class (no JSX): subscribes to
                           # the event bus (§2), owns AnimationMixer + morphs,
                           # reads analysers (§4). No Genie business logic.
  AuriRiggedModel.tsx      # useGLTF + mixer wiring; exposes clips/morphs to
                           # the controller. Thin.
components/AuriFallback.tsx   # UNCHANGED — SVG tier (reduced-motion, no-WebGL,
                           # context-lost, loading cover).
components/Auri.tsx + components/AuriModel.ts
                           # SUPERSEDED by the above, but KEPT in the repo
                           # until Phase 2 QA is green (one-revert rollback).
                           # Delete in the same commit as the QA pass, not before.
lib/auri-events.ts         # NEW — typed event interface + emitter + analyser
                           # registry (§2). The only seam between Genie and AURI.
lib/auri.ts                # EXTEND the GenieFaceState → AuriState mapping (§3).
                           # Pure translation, no logic change.
lib/audio-playback.ts      # SMALL CHANGE: analyser tap inside playPcmAudio (§4).
lib/genie-live.ts          # SMALL CHANGE: one AnalyserNode on the Live
                           # AudioContext; expose via session getter (§4).
components/Genie.tsx       # SMALL CHANGE: emit AuriAssistantEvents at the named
                           # call sites (§2/§3) + attach utterance.onboundary
                           # in speak(). NO business-logic changes: no change
                           # to answers, snapshots, tools, retries, timers.
components/GenieFace.tsx   # SMALL CHANGE: swap the dynamic import from
                           # ./Auri to ./auri/AuriCharacter. Hero layout,
                           # greeting, chips, i18n — UNTOUCHED.
public/auri/auri.glb       # NEW — the rigged character (§5). auri-body.glb
                           # stays frozen as the Phase 0/1 reference; never
                           # overwritten.
docs/auri-lookdev/blender/auri-character.blend  # NEW — rig source (§5).
app/auri-lookdev/page.tsx  # EXISTING lookdev harness — Blender agent's preview
                           # route; implementation agent reuses it for clip/state
                           # inspection before the hero integration lands.
```

**Rules.** AURI is a visual mirror only. The rendering engine (R3F scene +
controller) imports nothing from Genie, `lib/genie*`, or app data. Genie
emits events; it never knows AURI exists beyond the emit call. All AURI
state flows one way: Genie → `lib/auri-events.ts` → controller → scene.

**Dependencies to add:** `@react-three/fiber@^9` (React 19 peer),
`@react-three/drei@^10`. If drei's measured cost breaks §7, the containment
fallback is: drop drei, load the GLB with three's `GLTFLoader` via fiber's
`useLoader` (§7, option b). Decide by measurement, not by preference.

## 2. Typed assistant event interface

`lib/auri-events.ts` — the whole contract. No other file may invent events.

```ts
export type AuriEngine = "live" | "browser";
export type AuriVoicePath = "live" | "cloud-tts" | "speech-synthesis";

/** Every event is a real Genie occurrence. No timers, no simulation. */
export type AuriAssistantEvent =
  | { type: "session.opened"; engine: AuriEngine }
  | { type: "session.ended"; reason: "user" | "idle" | "failed" }
  | { type: "listening.started"; engine: AuriEngine }
  | { type: "user-turn.final"; text: string }
  | { type: "thinking.started"; reason: "answering" | "tool-call" }
  | { type: "tool-call.started"; name: string }
  | { type: "tool-call.finished"; name: string }
  | { type: "model-speech.started"; path: AuriVoicePath }
  | { type: "model-speech.ended"; path: AuriVoicePath }
  | { type: "word-boundary"; charIndex: number; text: string }
  | { type: "turn.complete"; grounded: boolean }
  | { type: "research-ready" }
  | {
      type: "warning";
      kind: "mic-denied" | "live-failure" | "no-voice" | "rate-limited";
      detail?: string;
    }
  | { type: "wake" };

export type AuriEventListener = (e: AuriAssistantEvent) => void;

/** Minimal emitter. No React, no context — Genie emits, the controller
 *  subscribes. Safe to import from both sides; no cycles (this module
 *  imports nothing from the app). */
export function emitAuriEvent(e: AuriAssistantEvent): void;
export function subscribeAuriEvents(fn: AuriEventListener): () => void;

/** Continuous voice level is NOT an event — the controller polls the
 *  analyser once per frame (§4). Audio libs register their analyser
 *  here; the controller reads it. One analyser per voice path. */
export function registerAuriAnalyser(
  path: Exclude<AuriVoicePath, "speech-synthesis">,
  node: AnalyserNode | null,
): void;
export function getAuriAnalyser(
  path: Exclude<AuriVoicePath, "speech-synthesis">,
): AnalyserNode | null;
```

**Emit sites in `components/Genie.tsx` (exact — add one `emitAuriEvent`
call each; nothing else changes):**

| Event | Emit site |
|---|---|
| `session.opened` | `enterTalk()` (Live attempt) and the browser fallback entry (`startListening()` first call of a session). Engine = `talkEngineRef.current`. |
| `session.ended` | `endTalk()` / `stopAll()` with dropPending (`"user"`); `onIdleEnd` callback (`"idle"`); `handleLiveFailure` (`"failed"`). |
| `listening.started` | `startListening()` after `setListening(true)`; Live `onState("listening")` (Genie.tsx:1340). |
| `user-turn.final` | Live `onUserTranscript` when `isFinal` is true; browser `finalizeTurn()` before `answer()`. |
| `thinking.started` | Browser: `answer()` where `setThinking(true)` already runs (reason `"answering"`). Live: `user-turn.final` handler (reason `"answering"`) — see §3. `onToolCall` entry (reason `"tool-call"`, §3). |
| `tool-call.started/finished` | Around the `switch` in `onToolCall` (Genie.tsx:1268): emit `started` before, `finished` after the awaited result (both success and catch paths). |
| `model-speech.started/ended` | Live: `onState("speaking")` / leaving it. Cloud: `speakViaCloud` where `setSpeaking(true/false)` already runs. Browser: `speak()` where `setSpeaking(true)` / `finish()` already run. |
| `word-boundary` | `utter.onboundary` in `speak()` — new handler; pass `e.charIndex` and the chunk text. |
| `turn.complete` | `finishTurnLinks()` — `grounded` = the same `appData` boolean already computed there (research mode or app-data regex/links). |
| `research-ready` | Where `onResearchReady?.()` already runs (`finishTurnLinks`, research mode). |
| `warning` | Mic denied (`setMicDenied(true)` sites, kind `"mic-denied"`); `handleLiveFailure` (kind `"live-failure"`, or `"rate-limited"` when the kind is rate-limited); `speakViaCloud` catch / no-native-voice path (kind `"no-voice"`). |
| `wake` | Hero mic tap / text submit that opens a session (`openPanel()` from GenieFace). Clears SLEEPING. |

**Existing `onStateChange` seam stays.** `GenieFaceState` → `lib/auri.ts` →
`AuriCharacter state` prop continues to drive the coarse state and the SVG
tier. The event feed is the fine layer (explaining / sleeping / warning /
voice). Precedence in the controller: event-derived state wins while a
session is live; the `state` prop is the floor (initial frame, SVG tier,
and fallback if the feed is ever silent). The two must never disagree for
more than one frame — if they do, the event feed wins and QA files a bug.

## 3. Clip → state mapping (8 clips, 7 persistent states)

New `AuriState` (replaces the Phase 1 union in `AuriModel.ts`; the new
home is `lib/auri.ts` / `components/auri/`):

```ts
export type AuriState =
  | "idle" | "listening" | "thinking" | "speaking"
  | "explaining" | "success" | "sleeping";
```

`WARNING` is **not** a persistent state — it is a transient one-shot clip
(§3.4) played over the current state. That is the 8→7 mapping: 7 state
clips + 1 event one-shot.

| Clip | State | Trigger — real Genie event only | End |
|---|---|---|---|
| idle | IDLE | Default. Panel closed, no session, or session ended by user. | Any event. |
| listening | LISTENING | `listening.started` (Live `onState`, or browser `startListening`). Phase 1 `curious` params (tilt, wide eyes) become this clip's pose. | `user-turn.final`. |
| thinking | THINKING | Browser: `thinking.started` from `answer()` (exists today). **Live: derived** — `user-turn.final` (final user transcript) starts THINKING; it ends on the first model audio chunk (`playAudio`) or first `onModelTranscript` token, whichever comes first. This is a real event sequence, not a timer. | `model-speech.started` / first model transcript. |
| speaking | SPEAKING | `model-speech.started` on any of the three voice paths. | `model-speech.ended` → LISTENING (session open) or IDLE. |
| explaining | EXPLAINING | **Live only:** `tool-call.started` (Genie.tsx:1268 — the model really called `getFundamentals`, `getCompanyHealth`, `screenStocks`, etc.). Holds while the tool result is awaited. Minimum hold 300 ms (shorter windows skip straight to THINKING — no flicker). Ends on `tool-call.finished` → THINKING, then SPEAKING when the reply starts. | `tool-call.finished`. |
| success | SUCCESS | `research-ready` (research turn finished in-session). Same 2.5 s flash decay as Phase 1 HAPPY, then back to IDLE; the ready-dot, not the mascot, is the persistent signal. | 2.5 s flash expiry (the only timer in the controller — a decay of a real event, carried over from Phase 1, not a simulated trigger). |
| sleeping | SLEEPING | **Live only:** `session.ended` with reason `"idle"` — the Live session's own 60 s silence timeout (`LIVE_IDLE_END_MS`, lib/genie-live.ts:52; `onIdleEnd` → `endTalk()`). The session really ended for silence; the mascot sleeps on the hero. Persists while the panel is closed. | `wake` (mic tap / text submit) or any new session event. |
| warning | — (one-shot) | `warning` event: mic denied, Live failure / rate-limit, no-voice. Plays once (~1.5 s) over the current state, then blends back to it. Gentle, not alarming — soft eyes, slight tilt; the persistent signal is the panel's plain-language note, never the mascot. | One-shot end. |

**Honest fallbacks (no simulated timers, ever):**

- **EXPLAINING has no browser-path trigger.** The browser path has no
  tool calls — `answer()` is a local rule-based reply. There, THINKING
  covers the whole answering window. Do not fake an explaining state.
- **SLEEPING has no browser-path trigger.** Browser Talk has no idle-end
  event (recognition restarts; the session never self-ends on silence).
  Browser-only sessions stay IDLE when the panel closes.
- **THINKING in Live is derived, not native.** If the derivation ever
  misfires (e.g. transcript without audio), the controller falls back to
  the `state` prop (§2 precedence) — never to a guessed timer.
- **ALERT stays unmapped** (Phase 1 decision, Phase 3 contextual state
  driven from dashboard context, not the Talk machine). Do not wire it.

## 4. Voice sync — per speech path

Three real paths, three different sync realities. The controller polls
**once per rAF** (no per-event allocation churn) and smooths with fast
attack / ~120 ms release so the mouth never flaps.

### Path 1 — Browser `speechSynthesis` (`speak()`, Genie.tsx:876)

- **No audio signal exists.** No analyser is possible — the browser owns
  the output. Do not pretend otherwise.
- **Timing available:** utterance `onstart` / `onend` (already used) and
  `onboundary` (word boundaries — currently unused). Phase 2 attaches
  `utter.onboundary` and emits `word-boundary` (§2).
- **Mouth:** per-word envelope. On each boundary, open the mouth for the
  estimated word duration (word length / ~12 chars-per-second, the same
  estimator already used for the safety timer), shaped as a smooth
  open–close. Between boundaries, ease toward closed.
- **Visemes (only here, only when `onboundary` fires):** a small rule
  table maps the current word's dominant grapheme to one of 7 visemes
  (§5): bilabials m/b/p → `MBP` (closed), f/v → `FV`, open vowels
  a/aa → `AA`, e/i → `EE`, o/u → `OO`, s/z/ch/sh → `CH`. Blend the viseme
  morph in over the word's first third, out over its last third.
- **When `onboundary` never fires** (some browsers/devices): fall back to
  the sentence envelope — mouth `mouthOpen` follows a smooth periodic
  envelope (~2.2 Hz, the existing `headBobHz`) gated by the SPEAKING
  state, amplitude 0.35–0.6 with slight per-sentence variation. Label it
  in code as `TIME_ENVELOPE_FALLBACK` — it is time-based, not audio-based.

### Path 2 — Cloud TTS (`speakViaCloud`, Genie.tsx:816 → `playPcmAudio`, lib/audio-playback.ts)

- **Tap point:** inside `playPcmAudio`. Create **one** module-level
  `AnalyserNode` (fftSize 2048) on the shared AudioContext, lazily on
  first playback. Rewire: `src → analyser → ctx.destination`
  (currently `src → ctx.destination`, line ~64). Register it with
  `registerAuriAnalyser("cloud-tts", node)`; disconnect on stop/finish.
  The AudioContext is created from a user gesture already (Talk loop),
  so no autoplay issue is introduced.
- **Mouth:** RMS from `getByteTimeDomainData` each frame → `mouthOpen`
  = clamp((rms − noiseFloor) × gain), noise floor calibrated once per
  session from the first 100 ms of silence (PCM is 16-bit, near-silent
  lead-in is normal). Head-bob amplitude scales with the same RMS.
- **Visemes:** none — PCM carries no word timing. Amplitude envelope only.
  Do not claim lip-sync on this path.

### Path 3 — Gemini Live (`playAudio`, lib/genie-live.ts:853)

- **Tap point:** one `AnalyserNode` on the Live `AudioContext`, created
  in the session's audio setup (next to the existing capture node,
  ~line 840) and registered as `"live"`. Each scheduled source routes
  `src → analyser → ctx.destination` (currently `src.connect(ctx.destination)`,
  line ~872). The analyser sees the gapless scheduled stream exactly as
  the user hears it; `playCursor` scheduling is untouched.
- **Mouth:** same RMS → `mouthOpen` mapping as Path 2. Read only while
  `playSources.size > 0`; when it hits 0, ease the mouth closed over
  ~150 ms (do not snap on the mic-gate tail — `MIC_GATE_TAIL_MS` 250 ms
  is for echo, not for the mouth).
- **Visemes:** none — model transcripts (`onModelTranscript`) arrive
  without timing alignment to the audio, so they cannot drive visemes
  honestly. Amplitude envelope only. Barge-in (`stopPlayback`) must also
  zero the mouth immediately (the model was cut off mid-word).

**Common rules.** Mouth morphs are an **additive layer** on top of the
base clip (pose clip + morph layer), never baked into the clips — the
same SPEAKING clip serves all three paths. If an analyser is missing,
unavailable, or returns all zeros for >500 ms mid-speech, degrade to the
time envelope (Path 1 fallback) and log once — never freeze the mouth
open, never freeze it shut while SPEAKING is active.

## 5. Blender rig requirements

**Verdict: a NEW sculpt is required for the head/face. The existing body
mesh is reusable as the body.**

**Deciding factor:** the frozen body is a single 1,062-vert tube with no
face topology at all — no eyes, no mouth, no brow, no head/body
separation (verified by opening `auri-body.blend`: no shape keys, no
armature, no modifiers). A facial morph target needs face vertices to
move; a tube cross-section cannot blink or open a mouth. No amount of
rigging fixes that. The body tube itself is fine — its radial symmetry
takes skinning well — but the face must be new geometry.

**What the Blender agent builds** (`docs/auri-lookdev/blender/auri-character.blend`
→ `public/auri/auri.glb`; new files, `auri-body.glb` untouched):

- **Body:** reuse the Phase 0 tube (same spine control points, radius
  profile, circuits, materials). Re-skin to bones; do not re-sculpt.
  Circuits stay as separate tube meshes, parented to the body bones so
  they follow the sway.
- **Head:** NEW separate mesh, floating above the body with a visible gap
  (design lock: **no conventional neck** — the floating head/body is the
  silhouette). Head mesh carries all morph targets. Eyes are separate
  meshes parented to the head bone (amber cores + aura capsules, same
  construction as Phase 1 `AuriModel.ts`); eyelids are morphs on the head
  mesh, not separate geometry.
- **Skeleton (minimal professional rig):**
  `Root` (whole-figure float) → `SpineBase` → `SpineMid` → `Head`
  (head tilt/lift/forward) + `TailA` → `TailB` (tail-curl sway).
  No neck bone, no limb bones — AURI has none. All bones named as above;
  the controller addresses them by name.
- **Morph targets (shape keys on the head mesh, 14):**
  `blink_L`, `blink_R`, `smile`, `frown`, `brow_raise`, `brow_lower`,
  `mouth_open`, and visemes `AA`, `EE`, `IH`, `OO`, `UU`, `MBP`, `FV`.
  Blinks are controller-driven (every ~4–6 s, 120 ms, idle/listening/
  speaking/thinking only) — **never baked into clips**, or the controller
  and the clip will fight.
- **Clips (8, authored in Blender, exported with the GLB):**

  | Clip | Length | Loop | Notes |
  |---|---|---|---|
  | `idle` | 4.0 s | yes | Slow float + sway; the Phase 1 `floatAmp 0.07 / floatHz 0.5` feel. |
  | `listening` | 3.0 s | yes | Head tilt ~0.17 rad (Phase 1 `curious`), eyes wide, lean-in. |
  | `thinking` | 3.0 s | yes | Tilt ~0.14 rad, circuits brighten (emissive — keep the Phase 1 staggered 0→1 over ~1.6 s as a clip-driven value, or controller-driven; pick one, not both). |
  | `speaking` | 2.0 s | yes | Gentle bob ~2.2 Hz; mouth is the additive morph layer (§4), not the clip. |
  | `explaining` | 3.0 s | yes | Open, presenting pose — slight forward lean, hands-free gesture read from head/body only (no limbs). Distinct from `thinking` at a glance. |
  | `success` | 1.2 s | **no** | Lift + particle burst cue; plays once, blends back to IDLE. |
  | `warning` | 1.5 s | **no** | Soft concern — slight head drop, eyes soften. Gentle, never alarming. |
  | `sleeping` | 6.0 s | yes | Slow deep breathing, eyes closed (morph, not clip), minimal float. |

  **Blending:** `THREE.AnimationMixer`, `crossFadeTo` 250–400 ms between
  state clips (300 ms default); one-shots (`success`, `warning`) play at
  full weight then crossfade back. Clip names above are the contract —
  the controller looks them up by name; a rename breaks the build.
- **Design-lock constraints the rig must preserve:** pearl-white ceramic
  `#F3EDDF` (material base — note Phase 0 used `#F5F4F0` in Blender and the
  lookdev-corrected `#F3EDDF` in the hero; **use `#F3EDDF`**), amber eyes
  `#EAB254`, champagne-gold circuits `#C49A3F`, teal particles `#79D6CC`,
  leaf-green rim light `#A9D6B5` (stage-owned, not baked), comma/teardrop
  body, floating head/body with no neck, front-view hero framing, 160 px
  stage, same proportions as Phase 1 (verify against
  `docs/auri-lookdev/blender/preview-front.png`).
- **GLB size discipline:** target **≤ 150 KB** for `auri.glb`
  (body alone is 34 KB today). Draco-compress geometry (decoder lazy —
  `three/examples/jsm/loaders/DRACOLoader`, WASM from `public/draco/`,
  loaded only with the R3F chunk). Quantize positions; strip UVs (no
  textures — flat materials only). **KTX2 does not pay here:** AURI uses
  no textures, so there is nothing to transcode; do not add it. Keep
  normals (the ceramic lighting needs them). Measure with §7 before
  claiming the target.

## 6. Performance plan

- **Lazy R3F chunk:** `AuriCharacter` stays behind `next/dynamic({ ssr:
  false })` in `GenieFace.tsx` (as today). `three`, `@react-three/fiber`,
  and `@react-three/drei` are imported only inside that chunk — nothing
  3D in the initial bundle. The GLB fetches only when the chunk mounts.
- **Granular drei imports:** import only what is used (expected: just
  `useGLTF`). Never a barrel import that pulls the whole library. If the
  measured drei cost (§7) exceeds ~15 KB gzip for `useGLTF` alone, drop
  drei and use `GLTFLoader` via fiber's `useLoader` instead.
- **Pause when not visible:** carry over the Phase 1 discipline —
  `IntersectionObserver` + `visibilitychange` — implemented in R3F as
  `<Canvas frameloop={visible ? "always" : "never"}>` plus the observer
  toggling `visible`. No rendering while offscreen or tab-hidden.
- **DPR caps:** as Phase 1 — `min(devicePixelRatio, 2)` desktop,
  `1.5` on mobile < 768 px. `powerPreference: "low-power"`,
  `antialias: true`, `alpha: true`, `NeutralToneMapping`, exposure 1.25
  (all carried from `Auri.tsx` — the lookdev-corrected values).
- **Reduced motion → SVG tier:** unchanged. `data-reduce-motion` /
  `prefers-reduced-motion` → `AuriFallback` (`AuriSvg`), canvas never
  mounts. The controller never runs.
- **WebGL unavailable → SVG tier:** unchanged. `webglcontextlost` and
  renderer-creation failure fall back to the SVG tier — never a black
  box. First frame: the static SVG shows under the transparent canvas
  until the first R3F frame renders, exactly as Phase 1.
- **First-frame behaviour:** hero stage is fixed 160 px (no layout
  shift); the mascot slot never collapses while the chunk/GLB loads.

## 7. Bundle budget — measure, don't guess

**Baseline (Phase 1, QA-measured):** lazy total **210,144 B gzip**
(three+GLB 203,396 B + host chunk 6,748 B) vs the 204,800 B budget —
over by 5,344 B (+2.6%). The ~211 KB renegotiation is **still open with
the user; this doc accepts no new budget.**

**How to measure (implementation agent runs this after adding deps):**

```bash
npm run build
# Per-chunk gzip sizes of the built output (same method as the Phase 1 QA):
python3 - <<'EOF'
import gzip, os
for root, _, files in os.walk(".next/static/chunks"):
    for f in sorted(files):
        if f.endswith(".js"):
            p = os.path.join(root, f)
            print(f"{gzip.compress(open(p,'rb').read(), compresslevel=9, mtime=0).__len__():>8}  {p}")
EOF
# Lazy total = AuriCharacter chunk + its three/fiber/drei shared chunks
#              + public/auri/auri.glb (gzip-9 of the file itself)
```

Report three numbers: (a) lazy total with R3F+Drei, (b) lazy total with
fiber-only (no drei), (c) delta vs the 210,144 B baseline. Report, don't
decide.

**What R3F/Drei are expected to add (estimates — verify by measurement):**
fiber ≈ 30–45 KB gzip (React reconciler + Canvas); drei **varies wildly**
by import — a barrel import can exceed 100 KB gzip, granular `useGLTF`
only should be ≈ 10–20 KB gzip. The GLB itself grows from 34 KB (body
only) to the §5 target of ≤ 150 KB, partly offset by Draco. Net
expectation: lazy total rises into the ~260–330 KB gzip range — which is
why the budget question goes back to the user with measured numbers.

**Options to contain it (in order):** (a) granular drei imports (do
first); (b) drop drei entirely, `GLTFLoader` via `useLoader`; (c) lazy
Draco decoder (only with the R3F chunk, never in the initial bundle);
(d) no KTX2 — nothing to transcode (§5); (e) keep the SVG tier as the
zero-JS path for reduced-motion / no-WebGL users. **Not an option:**
shrinking the rig (clips/morphs) to fit an undecided budget — the rig
spec in §5 stands; if the measured total is unacceptable, that is the
user's call, not the builder's silent cut.

## 8. Build order + acceptance criteria

**Order:** (1) Blender agent — rig + morphs + 8 clips + `auri.glb` per §5,
previewed on `app/auri-lookdev` before anything else. (2) Implementation
agent — deps, `lib/auri-events.ts`, event emits in `Genie.tsx`, analyser
taps, `components/auri/*`, `GenieFace.tsx` swap, bundle measurement (§7).
(3) Independent QA — not the builder.

**Acceptance (QA checks each; a fail blocks handover):**

1. All 8 clips play on their real triggers (§3) — verified by driving
   real sessions, not by forcing state: Live listening→thinking→
   tool-call→speaking, browser listening→thinking→speaking,
   research-ready flash, Live idle-timeout sleep, mic-denied warning.
2. EXPLAINING fires only on a real Live tool call; never in the browser
   path. SLEEPING fires only on a real Live idle-end; never in the
   browser path. No simulated timers anywhere except the 2.5 s success
   decay.
3. Voice sync on **real playback** on all three paths: Live RMS mouth,
   cloud-TTS RMS mouth, speechSynthesis word-boundary mouth. Mouth
   closes within ~150 ms of speech end; never frozen open or shut while
   SPEAKING. Visemes only where `onboundary` fires.
4. Both themes (light/dark hero gradient) — ceramic stays pearl, eyes
   amber, circuits gold in each.
5. 390 px + desktop — 160 px stage, no overflow, no layout shift.
6. Reduced-motion → SVG tier (canvas never mounts). WebGL-off /
   context-lost → SVG tier (force via a no-WebGL browser profile; never
   a black box).
7. Regression stays **114/0** (`npm run test:regression`, run twice).
8. `git diff` on `Genie.tsx` / `lib/genie-live.ts` /
   `lib/audio-playback.ts` contains only event emits + analyser taps —
   no business-logic change. `Auri.tsx` / `AuriModel.ts` deleted only
   after QA green.
9. Bundle numbers reported per §7 (three figures + delta). No budget
   decision taken by the builder.

## Open questions (for the parent / user — not blockers for the build)

1. **Bundle budget** (~211 KB renegotiation) is still open — the
   implementation agent reports measured numbers; the user decides.
2. **Warning-clip tone:** spec says gentle, not alarming (§3.4). If the
   user wants a more visible alert instead, that is a look call at
   handover, not a build change.
3. **Draco decoder hosting:** `public/draco/` WASM ships with the app
   (free, same origin). If the user prefers the CDN decoder, say so —
   same-origin is the default in this doc.
