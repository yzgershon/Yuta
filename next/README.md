# Yuta Next

A compact Windows companion for your day, music, files and agents.

This is **0.5.0-preview.18**, available for Windows ARM64 and x64. The older stable
application remains at the repository root. The preview uses its own profile.

## Download

- [Windows ARM64](https://github.com/yzgershon/Yuta/releases/download/v0.5.0-preview.18/Yuta-0.5.0-preview.18-win-arm64.zip) for Snapdragon and Windows on ARM.
- [Windows x64](https://github.com/yzgershon/Yuta/releases/download/v0.5.0-preview.18/Yuta-0.5.0-preview.18-win-x64.zip) for Intel and AMD.
- [Release notes](https://github.com/yzgershon/Yuta/releases/tag/v0.5.0-preview.18) and [SHA-256 checksums](https://github.com/yzgershon/Yuta/releases/download/v0.5.0-preview.18/SHA256SUMS.txt).

Close an older Yuta instance, extract the ZIP, and run `Yuta/Yuta.exe`. Keep the
whole folder together. Electron and .NET are included. The portable preview is
unsigned and has no automatic updater. Windows notification previews require
an installed package identity; the portable ZIP cannot provide that access.

## Three places, fewer distractions

- **Home** keeps a scrolling clipboard, pinned app icons, connection controls,
  compact media and the companion together. Images have real thumbnails; paste
  returns to the app you were using. File pocket entries keep their originals.
- **Darch** uses Darch's own compact interface and linked account, including
  assignments, Focus and grades. Hide unused sections in Settings. Its running
  Focus countdown follows the server clock in the closed notch.
- **Media** combines Windows playback controls, artwork colors, lyrics and live
  audio visualization. There is no separate lyrics tab.

Tabs use icons throughout the header. The phone shortcut reconnects your paired
Android phone. The widget button opens the current function in a separate window. Pinned apps remain on Home,
so there is no separate Quick launch rocket. Your existing tabs and preferences
are preserved; battery text follows the existing visibility setting.

**Tools** has two power controls. **Keep on with lid closed** sets both battery and plugged-in lid actions to Do nothing. Turning it off restores the actions Yuta changed. **Stay awake** pauses idle sleep for one to four hours. The normal Windows timeout resumes when the session ends.

In **Files**, drag a supported image or text file toward the right edge to reveal the conversion wheel, then drop it on a format. You can also select **Convert** with the keyboard. Choose where to save the result.

Flow dictation, notification previews, agent requests and system feedback appear temporarily in the notch.

Yuta is the default companion; Panda and Rika are alternatives in Settings.
Grouped blue connection controls, purple-blue audio bars and restrained feedback
light give related functions a consistent visual identity. Reduced motion is
respected. Saver mode retains brief opening and closing transitions without a
continuous idle animation loop.

## Desktop behavior

Press **Alt + Space**, click, or settle the pointer for **450 ms** to open Yuta.
Move away to close it. Right-click to hide Yuta in the current app or website,
or pause it for one hour. The tray menu can restore hidden items. When Chrome, Edge or GatedSpace's top chrome is underneath,
the closed notch flattens to a four-pixel strip. Windows shell flyouts retain the
underlying app context, so opening notifications does not undo that decision.
Pointer activation follows the visible collapsed shape or flattened edge strip;
space below the strip stays available to the app underneath.

Flow uses the existing GatedVoice engine and profile. Its **Ctrl + Space** shortcut
is separate from opening Yuta. Microphone capture starts only from an explicit
dictation action or a started voice-follow teleprompter session.

## Clipboard and notification previews

Clipboard history keeps the previous seven days, with pinned items retained until
you unpin or remove them. Home scrolls through the full history and shows image
thumbnails. Press **Alt + Shift + V** to open the clipboard directly; change or
disable that shortcut in **Settings > General > Shortcuts**. The main Yuta shortcut
and Flow shortcut stay separate.

Brief notification previews require an installed Windows package identity and
notification access. Yuta follows Windows Do Not Disturb by default. To allow
brief Yuta previews while DND is on, enable **Settings > General > Notifications >
Show during Do Not Disturb**. This changes only Yuta's delivery preference; it
does not change Windows DND, notification priority or notification history.
Locked, fullscreen and presentation states still suppress previews.
When the menu is open, eligible previews wait until it closes; suppressed items
are not replayed later. Settings explains when Windows is preventing previews.
Open the bell tab for your notification inbox. Its badge counts unread entries.
Copy a verification code from its row or detail view while Windows still shares
the digits. The inbox keeps the copy target in memory and saves a redacted entry
in its encrypted history. When a phone alert omits the name of the messaging app,
choose Google Messages or WhatsApp under **Reply**. **Copy & open** copies the draft
privately and opens that app for the final send.
Opening an entry or choosing Mark all as read updates Yuta immediately. When
Phone Link removes a mirrored Android notification from Windows, Yuta marks
its saved entry read. Availability depends on the phone app and Phone Link
forwarding that change. Allow Claude Duet in Phone Link to include its alerts.
The portable ZIP cannot grant notification-listener access.

## Power and compact status

Settings > Power offers 45-minute, 2-hour, 4-hour, 8-hour and custom keep-awake sessions.
The session works on battery or plugged in and ends automatically, without
changing the Windows sleep plan. End it early at any time. The display may turn
off, and explicit Sleep still works. A separate lid switch applies Do Nothing to
both supplies and restores saved actions when turned off. Windows policy can
prevent a lid change; Yuta reports that instead of claiming success.

The closed notch shows artwork, a short track title and thin purple-blue bars
from actual audio. Charging, Bluetooth connections and Windows notifications get
brief previews. A device battery percentage appears only when Windows or the
connected device supplies one; unsupported battery reporting stays blank.

System counters run in the native helper, without recurring PowerShell workers.
Speech model weights load when dictation needs them and release after two quiet
minutes. Hidden visualizers stop capturing audio, and silent waveforms stop drawing.

## Android phone mirror

**Smooth Wi-Fi video** is on by default in **Settings > Tools > Phone mirror**.
It uses a 32 ms buffer to space out frames that arrive together. Turn it off for
the lowest display delay; the change applies on your next connection. USB always
uses zero buffering and retains its existing video quality.

Wi-Fi mirroring uses a 2.5 Mbps video bitrate and a 1024-pixel maximum dimension
at up to 60 fps to reduce network load. USB retains its 8 Mbps / 1600-pixel quality.
If a remembered phone cannot be reached, Yuta guides you to **Already paired**
so you can enter its current Wireless debugging address without pairing again.

Phone setup wraps its content. With one ready device, the normal top-notch panel
is 600 by 185 logical pixels, with one device row and a **Mirror** or **Mirror again**
action. The opaque glass surface keeps controls readable over other windows.
Detached setup adjusts its height to the current state; manually chosen live-view
dimensions remain remembered.

Click the **Phone** icon in the header.
**Set up phone tools** downloads the official
[scrcpy 5.0.1 Windows kit](https://github.com/Genymobile/scrcpy/releases/tag/v5.0.1)
for your processor into Yuta's private profile, verifies the archive and every
file against pinned SHA-256 checksums, and preserves the publisher's license.
Yuta's tool setup needs no administrator access, global installation or separate
Google Platform Tools package. Phone tools are not bundled in the portable download.
Repeated device checks reuse successful verification while file identities and
timestamps remain unchanged; every new mirror session fully checks the files.

### USB

1. Connect your Android phone with a USB **data** cable and unlock it.
2. Turn on **USB debugging** in the phone's **Developer options**. If that menu is hidden, follow [Android's official instructions](https://developer.android.com/studio/debug/dev-options#Enable-debugging); the location varies by phone.
3. Approve **Allow USB debugging** on the phone for this computer. Yuta cannot accept this prompt for you.
4. Click **Refresh** in Yuta if needed, then select the **Ready** phone to mirror. Devices awaiting approval or offline cannot be started.

### Same Wi-Fi

Android 11 and later support Wireless debugging without a USB cable. Connect the
phone and PC to the same Wi-Fi network, then open **Phone** from the header and
use the wireless setup flow. The Galaxy S24 uses **Settings > Developer options >
Wireless debugging**. Enable that setting and accept any network confirmation on
the phone yourself. [Android wireless-debugging guide](https://developer.android.com/tools/adb#connect-to-a-device-over-wi-fi-android-11+).

1. On the phone, tap **Pair device with pairing code**. Keep that dialog open.
2. In Yuta's pairing form, enter the **IP address and pairing port** and the **six-digit pairing code** shown in that dialog, then pair.
3. Return to the phone's main **Wireless debugging** screen. Copy its **IP address & port** into Yuta's connection form, then connect. This is the connection port, which is usually different from the pairing port.
4. Select the connected phone to begin mirroring. The same detach, mouse and keyboard controls work over Wi-Fi.

### Reconnect with one click

Pair the phone with this PC once. For later sessions, leave **Wireless debugging**
enabled and click the header's **Phone** icon. Yuta reconnects the remembered phone
and opens its screen when it is reachable. The phone remains responsible for any
new authorization prompt.

If you are upgrading from an older preview that saved only the phone's address,
choose your phone from the discovered list once. This remembers its device
identity for later reconnects; when discovery is available, no address typing
is needed.

On the same local network, mDNS discovery can find the phone's current connection
address and port, including after Android changes the port. If the network blocks
multicast announcements, Yuta can ask the remembered phone directly for its
current connection port. When its local address changes, Windows' record of the
previously connected phone can help locate it on the current local network.
Yuta checks Android's paired-device identity again before starting the screen.

If the phone cannot be identified unambiguously or the network isolates devices,
use the manual connection form with the **IP address & port** on the phone's main
**Wireless debugging** screen. A working saved address is still usable without
discovery; first-time pairing is not bypassed.

Pairing authorizes this PC; connecting opens the current session. If the code
expires, open a new pairing dialog. If connection fails after pairing, use the
address on the main Wireless debugging screen, not the pairing dialog. Android
may change the connection port after restarting wireless debugging or changing
networks. Guest Wi-Fi or network isolation can prevent the PC reaching the phone.

Use **Open in its own window** to detach the live screen, or **Stop** to end the
session.
Inside the phone screen, use the mouse and keyboard normally; **right-click** is
Android **Back**, and **middle-click** is **Home**. A starting or live phone session
keeps the notch open when the pointer moves away. Closing its owning window ends
that mirror session.
The phone viewport follows the stream aspect ratio in both the notch and its
widget, with room for the controls. Widgets remember a separate size for each
function; manually chosen phone sizes are kept when its orientation changes.
Phone audio and automatic clipboard sharing are disabled. Pairing and connecting
require your explicit actions; Yuta does not authorize the phone automatically.
USB mirroring does not need inbound network permission. It does not enable the
separate Phone Link file-transfer service.

**Hide Notch in screen captures** blocks phone mirroring: Windows cannot guarantee
that Yuta's capture protection also hides the external phone-video window. Turning
this setting on ends an active mirror session. With it off, the phone screen can
appear in screenshots and recordings. During a Yuta recording, use the detached
phone window or finish the recording before starting a mirror in the notch.

If no phone appears, try another data cable or USB port and keep the phone
unlocked. Windows may need your manufacturer's [USB driver](https://developer.android.com/studio/run/oem-usb);
Yuta does not install drivers. If the phone is offline, reconnect it and refresh.
If it is waiting for approval, check the phone's debugging prompt.

The provisioning and window-hosting checks use official executables and isolated
native windows. A Galaxy S24 wireless session has been checked for portrait fit,
detach, return and Stop. That coverage does not establish compatibility with every
phone; manufacturer restrictions, protected video and device permissions may differ.
The existing paired file-transfer tool remains a separate feature.

## GatedSpace

Open the **GatedSpace** logo in the header to see Claude and Codex sessions. A finished turn shows a summary in the notch. Choose **Reply** on a question to select an option or type an answer. Permission prompts open for review. Yuta checks the session and pending request before sending your answer through the local GatedSpace connection.

Standalone provider observations and optional hooks are also available. Hook
installation is an explicit Settings action and preserves the original config.
Reported token usage is shown only when a provider supplies it.

## Build on Windows

Requirements: Node.js 24+, .NET SDK 8, Windows 11. MSIX packaging additionally
requires the Windows SDK. ARM64 and x64 have separate native payloads.

```powershell
cd next
npm.cmd ci
npm.cmd test
npm.cmd run build
./scripts/build-native.ps1 -Architecture arm64
node scripts/package.cjs arm64
```

Use `x64` for Intel/AMD. `package.cjs` prints the exact portable folder and
SHA-256 manifest. The package contains Electron, the required .NET runtime and
native helpers. Keep the folder together when running `Yuta.exe`.

For an isolated desktop verification run after building native helpers:

```powershell
npm.cmd start -- --verify
node scripts/verify-desktop.cjs
node scripts/verify-origin.cjs
```

Verification mode uses a new temporary profile, does not register the opening
hotkey, and does not read personal clipboard history, Darch credentials or agent
accounts. It never starts Flow capture.

For packaged validation, pass the folder printed by the packager:

```powershell
node scripts/verify-packaged.cjs <portable-folder> arm64
```

`scripts/package-msix.ps1` accepts a tested portable folder, four-part version,
architecture and publisher. Signing requires your own matching certificate. No
private signing key or certificate trust changes are included in this repo.

## Data and upgrades

The new app uses `%LOCALAPPDATA%\YutaNext`. Clipboard history is encrypted for
the current Windows user. Preview thumbnails use opaque in-memory image URLs;
embedded websites cannot read their bytes. Original full images stay in the
encrypted clipboard store. Notification history is encrypted locally and limited to seven days or 100 entries. Recognized verification codes are redacted from saved history.

An in-place upgrade under the existing `Yuta.Notch` MSIX identity imports
compatible preferences, up to six pinned apps, file-pocket references and encrypted clipboard history
from the older profile. It preserves the original files. The existing protected
Darch credential file is reused by the same Darch service. Portable candidates
and verification runs do not import an installed account.

The Darch frame runs at its original remote origin, inside the local
`https://yuta.local` app host. Its frame policy and message-origin checks stay
intact. No local web server, certificate override or disabled web security is
needed.

## Verification boundaries

Automated checks cover state persistence, safe migration fixtures, encryption
boundaries, agent response identity, failure recovery, real Electron origin/CSP,
layout and native helper startup. Audio DSP self-tests measure silence, dynamic
range and frequency separation without activating a microphone.

Those checks do not establish physical Android behavior, every audio device,
live call quality or Windows notification access on another PC. Android screen
control and paired local file transfer are separate phone tools; the former
requires an explicitly authorized USB or Wireless debugging connection.
Lyrics depend on provider availability and matching metadata. Connected Darch
work requires an authorized Darch account.

All rights reserved for Yuta source and assets, except the separately licensed
components listed in [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md).

## Standalone Motion studio

The studio is a separate interactive design-review surface, not a new app tab.
From the `next` directory after `npm ci`, build it with:

```sh
node studio/build.mjs
python -m http.server 5195 --bind 127.0.0.1 --directory artifacts/motion-studio
```

Open `http://127.0.0.1:5195/` to try 26 simulated scenes across audio, messages,
connections, voice, system feedback and activity. Stop the local server with
Ctrl + C. To run its browser checks, use `node studio/verify.mjs` (Microsoft Edge
is required). The studio uses generated fixture content and the app's renderers;
it does not capture your notifications, microphone or other personal content.

### Live notch

Choose **Live notch** or open `http://127.0.0.1:5195/live/index.html`. **Play tour**
runs a 31-second sequence. Use **Full view** to extend the lighting across
the whole preview window.

- **Messages** shows a sample group, direct text and longer message. **Reply**
  opens the inline composer. Enter sends to the simulated thread and Shift +
  Enter adds a line. The S24 switch lets you test a dropped connection. A retry
  always needs a click or Enter. Reloading clears all preview messages.
- Choose **Start music** while replying to queue the player behind a message.
  **Music** switches between simulated PC and Galaxy S24 playback. Choose
  **Flat notch** and **Next song** to test the transition from a 4 px strip to
  the normal player. New tracks open at the same size when the playlist advances
  on its own. An active conversation takes priority.
- **Glow strength** adjusts the halo at the top of the preview. The colors come
  from the cover. Bass, mids and highs move different parts of the light and
  feed the spectrum even when preview sound is off. Reduced motion keeps the
  lighting still. **Try your own audio** plays a local file and can read embedded
  PNG or JPEG covers in standard ID3v2.3 and ID3v2.4 MP3 tags.
- **Glow** previews volume, mute, brightness, charging, Bluetooth and Flow. These
  controls never change Windows settings. The transcribed sentence is scripted.

The preview does not connect to a phone, send or copy a message, or access a
Spotify account. The playlist includes two original studio instrumentals,
“Tidal” and “Ember”, with their own artwork, and [“Breathe” by Axl & Arth](https://opengameart.org/content/breathe)
([artist](https://soundcloud.com/axlarth), [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/)).
The excerpt runs from 46.08 to 92.16 seconds and adds fades and a 3 dB level reduction. The custom
cover illustration and the alternate silk wallpaper come from Yuta's own
promotional assets. The artist and services shown do not endorse this preview.

### Motion studio comparisons

Choose **Refined** for the current desktop design or **Original** to compare it
with the previous release. On Windows, connecting a USB accessory shows its
reported device name. The signed app can show a ringing preview when a calling
app sends a recognizable incoming-call notification in English. Apps that use
their own call window can still trigger the microphone indicator during a call.
