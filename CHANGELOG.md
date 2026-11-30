# Changelog

## 0.4.0 — source and local signed build

- Replace the former dashboard with the approved compact workspace: framed Music/Clipboard widgets, recessed pins/connections, and Home, Darch, Files, Tools navigation.
- Preserve Darch account connection, embedded drafts, Focus state, and tab preferences.
- Add detachable, draggable compact widgets with docking and microphone cleanup.
- Add local Flow dictation using an installed GatedSpace engine, including Ctrl + Space when available, cancellation, and direct insertion into the previous app.
- Add a locally saved teleprompter with adjustable speed and speech-gated scrolling.
- Add actual local image/PDF-page conversion with original-file protection and explicit save destinations.
- Keep Music, Clipboard, companion choices, file pocket, notification previews, and existing Windows integrations.
- Agent status and Android control remain unconnected design concepts. Published downloadable ZIPs remain 0.3.0.

## 0.3.2 — source and local signed build

- Preserve Home's live music player, artwork-derived colors, compact media opening, and scrollable clipboard with thumbnails, paste, and hover-to-delete.
- Bring the approved ink surfaces, quieter borders and grouped colors into the native menu without shrinking controls or changing panel dimensions.
- Add a local File pocket from the header folder button. Add or drop files, then open, paste, reveal, or remove their references. Originals are never moved, uploaded or deleted. References are encrypted for the Windows account and survive restarting.
- Add Yuta, Panda and Rika companions in Settings, with Yuta as the default and a face-only file-bite animation respecting reduced motion.
- Dictation, agent connections, conversion, teleprompter and Android mirroring remain separate design studies; this build does not present simulated integrations as live features.

- Keep smart flattening stable across Chrome dialogs, Windows flyouts, and temporary accessibility gaps. Detect GatedSpace's custom top bar and preserve app/site exclusions through temporary focus changes.
- Add opt-in brief notification previews with app identity, title, and a single message line. Previews respect hidden mode, do not reopen the menu, and keep no inbox or saved message history.
- Add a Windows notification listener and MSIX packaging path. Live notifications require a signed package and explicit Windows permission; the portable edition offers a sample preview. Signed MSIX downloads are not published yet.
- Document proposed GatedSpace agent activity integration; no agent connection is enabled in this update.

## 0.3.0 — 2026-10-26

- Added the Darch workspace in place of Today, with every account-permitted section, local hide/reorder settings, Chrome sign-in, and a shared Focus countdown. The matching Darch API is deployed.
- Added revocable account connections, protected native credentials, retained embedded drafts, and coverage for iframe isolation and disconnect behavior.
- Reflowed the original Darch UI for the notch: one compact navigation rail, unchanged Darch themes and fonts, side-by-side Focus controls/activity, and bounded calendar/editor scrolling. Removed the separate host navigation and desktop-page scaling overrides.
- Reduced the compact media player from 400 × 224 to 400 × 144 logical pixels. Playback controls now sit beside the artwork and track details, with the waveform below. Play/pause and text retain their sizes.
- Compact keyboard navigation follows the visible transport controls before the seek slider; long titles fit without overlapping controls.
- Home and the other full-menu panels keep their existing dimensions. Existing settings, clipboard history, and local tasks remain in the compatibility profile.
- Updated portable ARM64 and x64 downloads with source commit metadata and SHA-256 checksums.

## 0.2.0 — 2026-10-25

- First public portable downloads for Windows ARM64 and x64, including .NET, install instructions, source commit metadata, and SHA-256 checksums.
- Compact Home with centered tabs, header power controls, vertical blue connection switches, scrollable clipboard previews, direct paste/delete, and editable app-icon pins.
- Shared 760 × 366 frame for Home, Today, Stats, Wallpaper, Routines, and Settings; longer content scrolls within each panel.
- Media-first opening: a 400 × 224 player while music or video is playing, then the full menu on a second expansion. Artwork-derived colors and a curved progress line appear in both players.
- Live audio-level animation with thin purple/blue bars, microphone-session activity, and refined charging notices. Audio is never recorded.
- Longer, smoother notch shoulders, 480 ms opening, and a layout-ready handshake to avoid a transient scale jump.
- Removed the separate clipboard/launcher screens and Quick note UI.
- Expanded browser/native regression coverage and refreshed sample-data screenshots.

The downloads are unsigned portable builds. WebView2 is required; there is no automatic updater. Source and original assets remain all rights reserved.

## Public source preview — 2026-10-22

- Attached notch and floating pill with deliberate hover, click, configurable shortcut, and automatic retraction.
- Clipboard First Home: searchable copied items, compact media player, six app shortcuts, connection settings, and direct power controls.
- Music activity, timer, charging, and audio-output notices on the native idle surface.
- Experimental geometry-based smart flattening over supported interactive controls.
- Today, system statistics, local wallpapers, routines, and quick notes.
- Local profiles, opt-in encrypted clipboard history, app/website exclusions, and a one-hour pause.
- Core, browser, and native test suites; reproducible sample-data screenshots; Windows CI.

This initial public snapshot does not include an installer, automatic updates, account calendar sync, or a public binary release.
