# Practice video and PerformanceTimeline v1

## Export a tune

Choose **File → Export → Video (MP4)…** and select a destination. The command
requires TiMidity++ with working instruments and FFmpeg with libx264 and AAC.
If the command is disabled, check PATH or set both executable paths in
**Settings → Options → Import/Export → MP3 and MP4 export** (advanced settings).

The desktop app renders one active tune offline at 1920 × 1080, 25 fps.
It displays the current system and previews the next written system when
space permits. Inline lyrics (`w:`) appear with the score. The current measure
and sounding notes are highlighted. The progress strip advances on score
changes. The audio uses the same ABC playback input as MIDI export and the
tempo in the notation. The live SoundFont and interactive transport controls
are independent of the exported file.

The exporter stores one temporary PNG per visual change and a WAV file in
the system temporary directory. FFmpeg encodes the finished MP4 before the
app replaces the destination. A one-second tail allows notes to decay.
The video uses the embedded notation font. Standalone text, systems
containing only rests and separate lyric pages are omitted. A tie sustains
the highlight at its attack until the sound ends or the system changes.

## Shared data contract

The canonical producer is [buildPerformanceTimeline](../src/shared/performance_timeline.mjs).
The [abc2svg adapter](../src/renderer/playback/performance_capture.js) observes
the same synchronous traversal that generates MIDI. HTML and mobile clients
can consume the JSON data without a DOM or any Electron state. The MP4
exporter currently keeps this object in memory. It writes only the video.

| Field | Meaning |
| --- | --- |
| `version` | Integer 1. Reject unknown major versions. Ignore new optional fields. |
| `durationMs` | Maximum note end, or 0 for an empty timeline. Excludes any encoder tail and trailing rests. |
| `voices` | Unique string voice IDs in first sounding order. |
| `events` | Sounding pitches in ascending start time order. Simultaneous events may overlap. |

Each event has the following fields.

| Field | Meaning |
| --- | --- |
| `startMs`, `endMs` | Integer milliseconds from performance origin, including initial silence. Start inclusive, end exclusive. |
| `voiceId` | ABC voice ID as a string. |
| `pitch` | MIDI pitch number, potentially fractional. |
| `sourceOffset` | Zero-based UTF-16 code unit offset in the normalized playback ABC, or null for unlocated events. |
| `symbolId` | Opaque string identifying a voice and offset within this score, or null. |
| `occurrence` | One-based visit number for that symbol, or null when unlocated. Simultaneous chord pitches share a visit. |
| `measure` | Written measure number based on abc2svg bar numbers, initially 1, or null if unavailable. |
| `lyric` | First lyric line's syllable at the attack, or null. |

Pair the timeline with the **exact normalized playback ABC** before the
video-specific fullsvg prefix. Preserve line endings and header directives.
Offsets refer to that snapshot, including any repeat expansion performed
during preprocessing. Reflow that snapshot for the target screen and build
a local offset-to-glyph map. An event without a matching glyph can still
sound. Resolve time from the audio clock. At double speed each elapsed
second advances the performance clock by 2000 ms.

Native repeats revisit the same symbol with a new occurrence. If preprocessing
already expanded a repeat, the copied symbols have separate offsets. Rests
are gaps. Each chord pitch has its own event. Ties use the combined duration
at the attack. The timeline describes synchronization. A client needs
separate audio or a synthesizer to reproduce the sound.

## Verification

Run `npm run test:video-export` for the pinned abc2svg traversal, JSON,
frame scheduling and IPC failure paths. With Electron, a display, TiMidity++,
FFmpeg and ffprobe available, run the following from the repository root
with a new output path.

```sh
npx electron devtools/video_export_harness/smoke.cjs "/tmp/Two voices.mp4"
```

The smoke test uses the real preload and encoder with a fixed destination
in place of a save dialog. The two-voice score has an initial half-second
rest, a repeat at four seconds, and a tempo change at eight seconds.
The expected duration including the tail is 13.8 seconds.
