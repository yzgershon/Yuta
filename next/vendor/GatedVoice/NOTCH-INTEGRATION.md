# GatedVoice engine provenance

Source snapshot: the user-owned GatedVoice project, commit `71b7d0699b8cbe39177c82ff985104f9b974cacb`. MIT license retained in LICENSE. The original checkout and installed executable are not modified.

Notch-specific changes add a same-user, connection-leased display/control pipe and an optional `--notch-host` lifecycle. The existing `GatedSpace.Flow.<username>` composer pipe retains its ownership and cancellation semantics. Transcription, hotkeys, dictionary, snippets, history, model selection and exact target insertion remain in this engine.

The notch does not receive API keys, microphone PCM, or saved history. It receives only transient state, live level and current transcript; these are not persisted. Disconnect restores the existing Flow overlay. Models remain in the existing ShyVoice profile; they are not included in source or the installer.
