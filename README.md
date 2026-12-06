# md-audio · Select to Listen

Highlight an agent reply in Orca and hear it while you keep working. Read a long plan aloud or select the one paragraph you want to review.

![Select to Listen for Orca on Windows](assets/cover.png)

## Install

1. Open the [Orca Community Store listing](https://orca.dev/plugins/othmanadi/md-audio-orca-plugin), choose **Open in Orca**, then review the plugin's access. Requires Orca desktop 1.4.292 or newer on Windows x64.
2. Open **Select to Listen** in the right sidebar and press **Set up local speech**. Orca stays open while the plugin downloads a private Python runtime, Piper, and the US English Lessac voice. No account or administrator rights are needed.
3. Turn on **Settings → Terminal → Copy on select**. Focus the terminal, then drag over text and release.

The sidebar has **Stop audio** and **Pause listening**. Click **Speech** in Orca's status bar to pause or resume. You can also use **Ctrl+Alt+S** and **Ctrl+Alt+P** if Windows made them available, or search for **md-audio** in Orca's command palette. Hiding the sidebar leaves listening active. After restarting Orca or the plugin, click **Speech off** or reopen the panel and select **Start listening**.

Close the standalone md-audio Orca speech app before clicking **Start listening** if you are switching from that release. Only one listener runs at a time.

## Choose a voice

The starter voice is **Piper Lessac**. Click **Add Kokoro voices** in Orca to install Heart, Sarah and Adam from one optional download. Setup selects Heart. Choose any voice from the menu and press **Preview voice** to hear a sample. Piper starts faster on most machines. Kokoro generates the audio locally and can take longer. The plugin remembers your choice.

## What setup installs

The plugin asks Orca for full access so it can start a local Windows process. Setup verifies the published SHA-256 of a fixed [md-audio Windows release](https://github.com/OthmanAdi/md-audio/releases/tag/orca-speech-v1.0.0). It runs that release's installer in a private folder under `%LOCALAPPDATA%\md-audio\orca-store`. The optional [Kokoro model and voices](https://github.com/thewh1teagle/kokoro-onnx/releases/tag/model-files-v1.0) are verified before use. There is no separate window or Start menu shortcut. Internet access is needed for setup. Speech works offline after that.

Orca's plugin API doesn't expose the highlighted terminal text. The local process uses Orca's Copy on select behavior and checks for a fresh clipboard update from the foreground Orca process after a drag. A concurrent clipboard write from Orca can still be ambiguous. Simple clicks and keyboard or double-click selections do not start playback. In mouse-aware terminal apps, try **Shift+drag**. Orca's usual clipboard history and sync settings still apply.

Selected text and speech audio stay in the local helper's memory. Its connection to Orca carries control commands and playback status. Disable or uninstall the plugin in **Settings → Plugins** to stop the listener. You can then remove the private folder above to reclaim the downloaded runtime and voice.

The plugin source is [MIT licensed](LICENSE). The downloaded runtime and voice have their own licenses. This is an independent integration for Orca.
