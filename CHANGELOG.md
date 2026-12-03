# Changelog

## 0.5.0-preview.18 - 2026-12-03

- The desktop notch uses continuous shoulders and content-sized transitions for music, Bluetooth, charging, notifications, Flow and agent updates.
- New USB arrivals and recognizable incoming-call notifications have their own compact notices. Call coverage depends on the app sending a Windows notification. Existing notification privacy settings apply.
- Motion Studio lets you replay the same event with the current and previous designs.

## 0.5.0-preview.17 - 2026-12-03

- Add an optional Show during Do Not Disturb preference for brief Yuta notification previews.
- Keep following Windows DND by default, with locked, fullscreen and presentation states still suppressing previews.
- Explain delivery status without changing Windows notification settings, priority or history.

## 0.5.0-preview.16 - 2026-12-02

- Keep a week of clipboard history, retain pinned items, and add a configurable Alt + Shift + V clipboard shortcut.
- Improve brief notification previews with Windows policy checks, menu deferral and clear access/status explanations.
- Render Darch more sharply at reduced Yuta scales without changing Darch's interface.
- Add a standalone Motion studio with 26 simulated scenes and explicitly labeled concept integrations.

## 0.5.0-preview.15 - 2026-12-02

- Pace Wi-Fi mirror frames with a 32 ms buffer, enabled by default.
- Add Settings > Tools > Phone mirror > Smooth Wi-Fi video. Turn it off for zero buffering on the next connection.
- Keep USB video quality and immediate presentation unchanged.

## 0.5.0-preview.14 - 2026-12-02

- Reduce Wi-Fi mirror video from 8 Mbps / 1600 pixels to 2.5 Mbps / 1024 pixels at up to 60 fps, while retaining the existing USB quality.
- Explain how to use Already paired recovery when a remembered handset cannot be reached.

## 0.5.0-preview.13 - 2026-12-02

- Fit the phone setup panel to its content: a normal top notch with one ready phone is 600 by 185 logical pixels, down from 640 by 350.
- Use one device row with Mirror or Mirror again, a compact toolbar, and an opaque glass surface that stays readable over other windows.
- Let detached phone setup adjust its height, while preserving manually chosen live-view dimensions.

## 0.5.0-preview.12 - 2026-12-02

- Recover a paired phone's changed Wireless debugging port with directed discovery when multicast is unavailable.
- Use Windows' record of the previously connected phone on physical network adapters to recover a changed local address. Recheck Android identity before streaming, with manual entry when a match is unavailable or ambiguous.

## 0.5.0-preview.11 - 2026-12-02

- Add a phone shortcut in the header for reconnecting a previously paired Android phone.
- Discover the current Wireless debugging connection port on the same local network, with manual address entry available when discovery is blocked.
- Keep first-time pairing and phone approval explicit, and preserve USB mirroring and the detachable phone window.

## 0.5.0-preview.10 - 2026-12-01

- Use icon tabs across the header, with Tools and a widget action for the current function. Home pins replace the separate Quick launch shortcut.
- Preserve existing tab choices and preferences; battery text follows its visibility setting.
- Limit collapsed pointer targeting to the visible notch or edge strip, leaving the space below it available to the underlying app.
- Restore native visibility and avoidance state when the interface starts or reloads.
- Fit the phone video to its stream aspect ratio and give each detached function its own remembered size.

## 0.5.0-preview.9 - 2026-12-01

- Accept Android Wireless debugging addresses on shared-address networks, while retaining explicit pairing and connection controls.
- Show clearer connection errors and remove stale messages when an address is edited.

## 0.5.0-preview.8 - 2026-12-01

- Add same-Wi-Fi Android mirroring through Wireless debugging, with explicit pairing-code and connection steps alongside USB.
- Keep the temporary pairing address separate from the connection address and explain how to reconnect when Android changes its port.
- Preserve the detachable phone window, capture-protection rules and direct Android mouse/keyboard controls.

## 0.5.0-preview.7 - 2026-12-01

- Add optional USB Android screen control in the notch and a detachable phone widget, using the official scrcpy client. Setup downloads pinned Windows ARM64 or x64 tools only when requested; no phone is selected or authorized automatically.
- Validate phone tool archives and each installed file, recover interrupted setup, and keep temporary files and process ownership scoped to Yuta. Phone audio and automatic clipboard sharing stay off.
- Fix keyboard seeking and canceled drags in Home and Media, clipboard-search keyboard handling, and rejected brightness/volume changes.
- Restart a completed Focus timer at its full duration immediately, and honor the music-visualizer preference in brief track notices.
- Clean up interrupted screen-capture setup and preserve newly enabled download tracking when an older worker exits. Keep prior phone file offers intact when a replacement fails.
- Add input, timer, provisioning and mirror regressions. Physical Android interaction remains unverified; see the preview guide for setup and coverage limits.

## 0.5.0-preview.6 - 2026-12-01

- Restore smooth opening and closing in Saver mode, including Auto when it chooses Saver on battery. User-triggered transitions finish without adding an idle animation loop.
- Keep brief charging, device and notification previews animated above the browser-avoidance strip; return smoothly to the strip afterward.
- Respect Windows reduced-motion preferences and disabled morph animations. Add frame-by-frame regression checks for clock and browser-strip entry points.

## 0.5.0-preview.5 - 2026-12-01

- Add temporary 45-minute, 2-hour and custom keep-awake sessions, with automatic release and no sleep-plan edits.
- Add one lid control for battery and plugged in, journalling prior actions and preserving later Windows changes during restore.
- Show persistent compact artwork, short track titles and responsive purple-blue audio bars; polish charging, Bluetooth battery and notification previews.
- Replace recurring PowerShell stats workers with native counters; load speech models on demand and release them after idle time. Stop silent waveform rendering and unnecessary hidden audio capture.
- Keep the original connected Darch interface and three-tab navigation.

## 0.5.0-preview.4 ? 2026-12-01

- Stop reading and encoding unchanged clipboard images; preserve spreadsheet text when a bitmap is also present.
- Change Flow window focus only when entering or leaving its transient UI, keeping it out of the taskbar.
- Reserve Alt + Space for opening Yuta. Hosted Flow no longer registers standalone Polish or Scratch shortcuts; Ctrl + Space dictation remains available.
- Fit the retained Darch frame to the actual content area in notch, pill, side and bar layouts. Reset stale dialog holds on retry and errors without discarding drafts on tab switches.
- File drags open Home without replacing the remembered tab. Reject unsupported folders and virtual attachments before showing success; preserve original files.
- Fix side-bar alignment, shortcut icon selection and the empty pinned-app editor. Reassert mouse hit testing on pointer entry.
- Add native clipboard/focus checks and Darch geometry regressions. A real Explorer-to-notch drag was verified on Windows ARM64.

## 0.5.0-preview.3 — 2026-12-01

- New compact Home, original connected Darch workspace, and combined Media/lyrics. Occasional tools no longer crowd the default navigation.
- Added the Yuta companion with Panda and Rika alternatives, a file pocket, transient Flow dictation, GatedSpace agent activity, and sensory feedback.
- Fixed Darch embedded login by preserving trusted browser request-origin metadata in the desktop HTTPS handler. Verified the original workspace with a connected account in the installed app.
- Updated Windows clipboard capture and paste for the current Electron API, resolved shortcut icon paths, and reconciled native mouse hit testing.
- Published self-contained ARM64 and x64 portable previews with checksums. These use a separate profile and do not replace the previous stable release.
- Phone Link supports local file transfer, not phone-screen control. Portable notification access, live voice/call quality, and physical-device coverage have limits documented in the release notes.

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
