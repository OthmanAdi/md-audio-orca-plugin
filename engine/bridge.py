"""Own one Windows speech listener while the Orca plugin worker is connected."""

import json
from pathlib import Path
import queue
import sys
import threading

KOKORO = {"heart": "af_heart", "sarah": "af_sarah", "adam": "am_adam"}
PREVIEW = "Here is the short version. You can listen to a reply while you keep working."


def emit(phase, detail, *, active=False, paused=False, hotkeys=()):
    print(json.dumps({"phase": phase, "detail": detail, "active": active,
                      "paused": paused, "hotkeys": hotkeys}), flush=True)


def listen():
    sys.path.insert(0, sys.argv[1])
    from companion.app import SingleInstance
    from companion.selection import WindowsSelectionWatcher
    from companion.speech import SpeechService, read_voice_registry

    mutex = SingleInstance()
    if mutex.already_running:
        mutex.close()
        emit("error", "Close the standalone md-audio Orca speech window, then click Start listening.")
        return
    try:
        run(SpeechService, WindowsSelectionWatcher, read_voice_registry, Path(sys.argv[2]), sys.argv[3])
    finally:
        mutex.close()


def run(speech_service, selection_watcher, read_voices, kokoro_dir=None, initial="lessac"):
    alias, voices = read_voices(prefer_companion=True)
    if alias not in voices:
        emit("error", "The English voice is missing. Run setup again.")
        return
    # Initialize Piper's native NumPy extension on the main Python thread.
    # A cold import from the synthesis thread can hang on Windows.
    emit("warming", "Loading the English voice…")
    try:
        __import__("piper")
    except ImportError:
        emit("error", "Could not load the installed English voice runtime.")
        return
    phrases = queue.SimpleQueue()
    commands = queue.SimpleQueue()
    disconnected = threading.Event()
    paused = False
    previewing = False
    hotkeys = ()
    voice = voices[alias]

    def report(phase, detail):
        emit(phase, detail, active=True, paused=paused, hotkeys=hotkeys)

    def choose(key):
        nonlocal alias, voice
        if key == "lessac":
            alias, voice = "piper:lessac", voices["piper:lessac"]
            return True
        if (
            key not in KOKORO or kokoro_dir is None
            or not (kokoro_dir / "installed-0.4.7").is_file()
        ):
            return False
        # Initialize native dependencies on this thread before synthesis starts.
        try:
            __import__("kokoro_onnx")
        except ImportError:
            return False
        alias = f"kokoro:{KOKORO[key]}"
        voice = {"engine": "kokoro", "language": "en-us", "speaker": KOKORO[key],
                 "model": str(kokoro_dir / "kokoro-v1.0.int8.onnx"),
                 "config": str(kokoro_dir / "voices-v1.0.bin")}
        return True

    def selected(text):
        nonlocal previewing
        if not paused and not disconnected.is_set():
            previewing = False
            speech.speak(text, alias, voice)

    def shortcut(action):
        if action == "toggle":
            apply("resume" if paused else "pause")
        else:
            apply("stop")

    def apply(command, requested_voice=None):
        nonlocal paused, previewing
        if command == "stop":
            previewing = False
            watcher.clear_selection()
            speech.stop()
            report("paused" if paused else "listening", "Audio stopped.")
        elif command == "pause":
            paused = True
            previewing = False
            watcher.set_enabled(False)
            speech.stop()
            report("paused", "Listening paused.")
        elif command == "resume":
            paused = False
            watcher.set_enabled(True)
            report("listening", "Ready. Drag over text in an Orca terminal.")
        elif command == "voice":
            if not choose(requested_voice):
                report("error", "Could not load that voice. Select Piper Lessac to keep listening.")
                return
            previewing = False
            watcher.clear_selection()
            speech.stop()
            report("paused" if paused else "warming", "Preparing the selected voice…")
            speech.warm(alias, voice)
        elif command == "preview":
            previewing = True
            watcher.clear_selection()
            report("paused" if paused else "warming", "Playing the voice preview…")
            speech.speak(PREVIEW, alias, voice)

    def receive_commands():
        try:
            for line in sys.stdin:
                try:
                    data = json.loads(line)
                    command = data.get("command") if isinstance(data, dict) else None
                    if command in ("stop", "pause", "resume", "voice", "preview"):
                        requested = data.get("voice")
                        if command != "voice" or isinstance(requested, str):
                            commands.put((command, requested))
                except ValueError:
                    continue
        finally:
            disconnected.set()

    threading.Thread(target=receive_commands, daemon=True).start()
    speech = speech_service(lambda event, detail: phrases.put((event, detail)))
    watcher = selection_watcher(selected, lambda detail: phrases.put(("error", detail)), shortcut)
    try:
        watcher.start()
        hotkeys = tuple(key for key in ("Ctrl+Alt+S", "Ctrl+Alt+P") if key not in watcher.unavailable_shortcuts)
        report("warming", "Loading the selected voice…")
        if initial != "lessac" and not choose(initial):
            report("error", "The saved voice is unavailable. Select Piper Lessac to keep listening.")
        else:
            speech.warm(alias, voice)
        while not disconnected.is_set():
            while not disconnected.is_set():
                try:
                    command, requested_voice = commands.get_nowait()
                except queue.Empty:
                    break
                apply(command, requested_voice)
            if disconnected.is_set():
                break
            watcher.poll()
            while True:
                try:
                    event, detail = phrases.get_nowait()
                except queue.Empty:
                    break
                if event == "error":
                    previewing = False
                    report("error", detail)
                elif event == "speaking" and previewing:
                    report("paused" if paused else "speaking", "Playing the voice preview.")
                elif paused and event in ("ready", "finished"):
                    previewing = False
                    report("paused", "Listening paused.")
                elif not paused:
                    if event == "speaking":
                        report("speaking", "Reading the selected text.")
                    elif event == "loading":
                        report("warming", "Loading the selected voice…")
                    elif event in ("ready", "finished"):
                        previewing = False
                        report("listening", "Ready. Drag over text in an Orca terminal.")
            disconnected.wait(0.025)
    finally:
        watcher.close()
        speech.close()


if __name__ == "__main__":
    try:
        listen()
    except (OSError, RuntimeError, ValueError):
        emit("error", "Windows could not start the local speech listener.")
