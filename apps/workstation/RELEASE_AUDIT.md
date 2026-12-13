# B.01.7 integration and release audit — v0.1.0

## Scope and implementation findings

| Finding | Resolution |
|---|---|
| Cursor recalculated validated project duration every animation frame | Cache duration when committed music changes |
| Pointer samples rebuilt the entire SVG event layer synchronously | Batch SVG paint to animation frames and replace via document fragment |
| Seeking while playing at or beyond project end restarted the score | Stop at requested position, do not auto-restart |
| Guide toggle and unit switching discarded unapplied input | Preserve draft fields; convert draft period on unit switch |
| Invalid final drag could commit a previous valid preview | Clear invalid preview and reject gesture if final update fails |
| Clicking resize handle on imported sub-25-ms event extended duration | No-op grip click preserves imported duration |
| Page hide left transport animation state active | Stop transport and all voices |
| Unbounded import size and aggregate point count | 32 MiB import limit, 250,000 total stored points |
| Source hosting susceptible to module MIME/root failures | Retain verified Python launcher; add portable offline HTML build |

The versioned project schema and shared engine APIs are unchanged. No tuning,
scale, synthesis or composition features have been added.

## Release acceptance

CI runs existing mathematical regression tests, model and audio suites, reference
tests, source-browser interaction tests, the 500-event/5000-point smoke test,
and a portable release smoke test in Chromium, Firefox and WebKit. It reruns
native Chromium PCM audits for Xen Audio and Xen Music using the unchanged shared
packages. Review actual workflow results rather than assuming a test passed
because it appears here. The portable artifact is uploaded only after verification.

## Remaining limitations

- Desktop browser engines and emulated touch are not physical iOS/Android tests.
- No human listening/usability study or real-device latency measurements.
- Full project cloning and SVG geometry construction still happen during edits;
  the smoke workload is not a real-time capacity guarantee.
- Single-pointer input, continuous interpolated curves, no loop/lookahead transport.
- Audio range 15–16000 Hz subject to Nyquist; 25 ms minimum newly drawn note.
- Explicit JSON saves; no autosave or recovery history.
- Release artifact is private/repository-access dependent; no public site or
  default branch merge is performed by this milestone.

## Playback synchronization correction

The original playhead used AudioContext.currentTime, the processing clock, which
can lead audible output. The playhead now uses Xen Audio's audibleTime() estimate:
getOutputTimestamp mapped to performance.now(), or currentTime minus reported
baseLatency and outputLatency when timestamps are unavailable. Scheduling still
uses the processing clock, including the existing 50 ms lead. No arbitrary fixed
offset is added. The playhead holds during suspension and does not regress on jitter.
The unit tests and Chromium synthetic 250 ms lag regression verify timing logic,
not physical speaker/headphone latency. Physical output and display timing remain
unmeasured, especially wireless hardware.

## B.01.8d stabilization release gate

Supersedes the old B.01.7 limitations where B.01.8a–c implemented bounded
transport, immutable edits, history, recovery, navigation, incremental rendering
and output gain. Shared package entry points and a unified verification command
are documented in docs/WORKSTATION_ARCHITECTURE.md. The release includes a
5000-event/50000-point integrated load and viewport-culling benchmark in addition
to the prior 500-event smoke and backend/transport tests. These are CI workloads,
not a guaranteed maximum interactive capacity.

Prior Firefox failure: Playing state timeout, insufficient diagnostics to prove
cause. Explicit play retries a pending AudioContext resume from the user gesture;
new smoke logs the status and browser warnings on failure. Prior WebKit failure:
local file navigation error under offline emulation. The portable smoke now blocks
HTTP(S) at request interception instead, and still requires actual file:// startup,
no network requests, drawing, real-time audio clock, stop and save/load in all
three engines. No browser failure is waived. The release gate is the completed
workflow and successful artifact upload, not the existence of this audit.

Physical-device latency, mobile usability, browser file-origin storage policies,
large-composition real-time limits and exact symbolic pitch metadata remain outside
the verified baseline. No default-branch merge or public deployment.

## Release closure

The corrected 50b798b workflow passed the integrated 5,000-event load (709 ms)
and four zooms (409 ms, 984 visible events), but Firefox remained Preparing
audio and WebKit entered Playing without cursor progress. To separate native
browser audio from the application, CI runs a standalone file-origin native
AudioContext/oscillator probe before provisioning an output device, then requires
the probe and the complete existing suite to pass with a PulseAudio virtual
output sink and GStreamer PulseAudio plugin. This is a real-time software output
device, not a mocked clock, OfflineAudioContext replacement, or autoplay bypass.
The portable suite now uses default autoplay policies in every browser and logs
native context, output timestamp, latency and displayed position. Initialization
has a five-second bound and explicit retry; stale (>1 s) output-clock timestamps
fall back to reported latency. No synthesis, schedule, or file schema change.
See actual CI logs and artifact listing for the acceptance result. Hardware and
physical mobile-device latency remain outside CI certification.
