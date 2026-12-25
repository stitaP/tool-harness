# FrameCast: screen capture and video editing on Android phones

FrameCast is a mobile-only app for Android phones (first target: a Pixel 4a, Android 13). It captures the phone's own
screen as screenshots and screen recordings, edits screenshots with annotations, and edits screen videos into short
tutorials and reels with a touch timeline, all on the phone, with no server and no account. It is the phone companion of
PortalForge Vid and PortalForge Img: the same edit model and the same look of callouts, built for a touch screen and for
the phone's own capture APIs.


## Tech stack and constraints
- A native Android app in Java (no Kotlin), built offline with the Gradle setup DineFlow's phone apps use
  (`~/Documents/AgenticAI/dineflow/apps/android`: JDK 17 at /opt/homebrew/opt/openjdk@17, Android Gradle Plugin 8.7.3,
  Gradle 8.14.3 from the local cache, the SDK at ~/Library/Android/sdk, debug-key signing). No new libraries that are not
  already in the local Gradle cache: only the Android platform APIs (MediaProjection, MediaRecorder, MediaCodec,
  MediaExtractor, MediaMuxer, OpenGL ES, TextToSpeech, MediaStore, WebView). minSdk 29, targetSdk 34.
- The editors' screens are HTML, CSS and JavaScript modules in `app/src/main/assets/` shown in a WebView, touch-first and
  made for phone screens (portrait first, landscape works); native code does capture, encoding and files, and talks to
  the screens through one JavaScript bridge.
- All edit logic is pure JavaScript in `assets/js/core/` (edit model, timeline, undo, render plans, caption parsing) with a
  `node --test` test for every module in `tests/`, so it is tested on this Mac without a phone. The native side turns a
  render plan from that core into MediaCodec and OpenGL work.
- `zsh build-apk.sh` builds `dist/framecast.apk` offline; `node --test tests/apk.test.mjs` checks that it built, its
  package name, version, permissions and activities (read with the SDK's `aapt2 dump`). There is no emulator on this Mac:
  device behaviour is tested by the owner on the phone, so every native feature also logs what it did to a debug screen.
- Reuse first: copy DineFlow's WebView shell, build script and bridge pattern; PortalForge's Img and Vid edit models
  (callout shapes, step badges, blur, timeline, captions) if PortalForge has been built; the harness's app-tutorial-video
  skill for the recording look (cursor-free on a phone: touch ripples instead of a cursor).
- Original name, look and icons: do not copy any existing product's branding, layout, artwork or trademarks.
- Privacy: everything stays on the phone; no network permission is needed except for the optional "share" sheet, which
  uses the system's.

## Features
### 1. Capture
- Screen recording through MediaProjection (the system's own consent dialog every time), with phone audio (Android 10+
  playback capture where apps allow it) and/or the microphone, 720p or 1080p, 30 or 60 fps, portrait or landscape.
- A floating control bubble over other apps (overlay permission) with record, pause/resume, stop and screenshot; a
  3-2-1 countdown; a Quick Settings tile and a notification with stop; touches shown as ripples in the recording
  (recorded as a touch track for the editor where the system allows it, otherwise a note in the app).
- Screenshots from the bubble or the tile, a delay timer, and a "long screenshot" that stitches several scrolled
  captures into one tall image (overlap found by pure JS image matching with tests).
- Import images and videos from the gallery (system picker).
### 2. Screenshot editor
- Touch canvas with layers that stay editable: arrows, boxes, ellipses, highlighter, freehand pen, text callouts, speech
  bubbles, numbered step badges that renumber themselves, blur and pixelate (for secrets), spotlight, magnifier, crop,
  rotate, phone frame mockup, undo/redo; pinch to zoom, two-finger pan, long-press to select.
- Save to the gallery (MediaStore, a "FrameCast" album) as PNG or JPEG, or share.
### 3. Video editor
- Touch timeline: clips, overlay track (text, arrows, boxes, blur regions, step badges), caption track, narration track;
  pinch to zoom the timeline, drag to trim, split at the playhead, delete with ripple, reorder clips, undo/redo.
- Speed ranges (with a "sped up" badge), zoom-and-pan keyframes that follow touches, title and end cards, background
  music with ducking under narration.
- Captions typed or imported from SRT/VTT; narration from typed text with Android TextToSpeech (synthesizeToFile), lined
  up with the caption it reads.
- Render on the phone: cuts and joins without re-encoding (MediaExtractor + MediaMuxer) when nothing is drawn over the
  video; otherwise decode, draw overlays with OpenGL ES and encode with MediaCodec (H.264 + AAC MP4). Presets: 9:16 reel,
  16:9, square; a GIF export for short clips. Progress, cancel, and a check after rendering (duration matches the
  timeline, has video and audio when expected, not blank).
### 4. Projects
- Projects saved on the phone (app storage, JSON edit model plus media files), auto-save, a recent-projects home screen,
  templates (tutorial, app demo, bug report).
## Definition of done
- `node --test` passes: every core module, plus an edit-model end-to-end test that builds a project with a cut, a zoom, a
  sped-up range, captions and narration and checks the render plan (segments, overlay times, durations of the 9:16 and
  16:9 outputs), and a screenshot test that renumbers badges and applies a blur region.
- `zsh build-apk.sh` builds `dist/framecast.apk` offline and `node --test tests/apk.test.mjs` passes (package, version,
  permissions FOREGROUND_SERVICE_MEDIA_PROJECTION, RECORD_AUDIO, SYSTEM_ALERT_WINDOW, POST_NOTIFICATIONS; the capture
  service, the Quick Settings tile and the editor activity are declared).
- A README for the owner: how to install the APK on the phone (adb or file transfer), what to try first, and the debug
  screen to check when something does not work on the phone.
