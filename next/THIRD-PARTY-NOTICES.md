# Third-party components

Yuta is an independent implementation. Smart Notch is a design and behavior
reference; its proprietary source, paid services and reference research files
are not distributed in this application.

The application uses Electron (MIT, including Chromium and its bundled
notices), React (MIT), Framer Motion (MIT), Lucide (ISC), Koffi (MIT), QRCode
(MIT). Their distributed license files remain
inside the corresponding runtime packages or build dependencies.

Windows helpers use Microsoft .NET (MIT), NAudio (MIT), WebView2 (Microsoft
license), Whisper.net (MIT) and whisper.cpp (MIT). The Flow integration derives
from the user's MIT-licensed GatedVoice project. Its complete license is kept
at `vendor/GatedVoice/LICENSE` and in the packaged runtime.

Weather uses Open-Meteo and MET Norway. Lyrics are retrieved from LRCLIB and
retain their providers' attribution and availability restrictions. Darch is a
separate connected application; its embedded interface is served by Darch.

Album artwork, lyrics, user clipboard content and files remain the property of
their respective owners and are not included in release fixtures.

Optional Android mirroring uses [scrcpy](https://github.com/Genymobile/scrcpy)
under [Apache-2.0](https://github.com/Genymobile/scrcpy/blob/v5.0.1/LICENSE).
The official Windows kit, including its ADB client and dependencies, is fetched
from the publisher only after an explicit setup action. Its files and complete
`LICENSE.txt` are preserved together in the private tools directory. Neither
that kit nor a separately repackaged Google Platform Tools distribution is
bundled in Yuta's release archives. Those components retain their upstream terms.
