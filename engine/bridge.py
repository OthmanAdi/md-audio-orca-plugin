"""Own one Windows speech listener while the Orca plugin worker is connected."""

import json
import queue
import sys
import threading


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
        run(SpeechService, WindowsSelectionWatcher, read_voice_registry)
    finally:
        mutex.close()


def run(speech_service, selection_watcher, read_voices):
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
    hotkeys = ()

    def report(phase, detail):
        emit(phase, detail, active=True, paused=paused, hotkeys=hotkeys)

    def selected(text):
        if not paused and not disconnected.is_set():
            speech.speak(text, alias, voices[alias])

    def shortcut(action):
        if action == "toggle":
            apply("resume" if paused else "pause")
        else:
            apply("stop")

    def apply(command):
        nonlocal paused
        if command == "stop":
            watcher.clear_selection()
            speech.stop()
            report("paused" if paused else "listening", "Audio stopped.")
        elif command == "pause":
            paused = True
            watcher.set_enabled(False)
            speech.stop()
            report("paused", "Listening paused.")
        else:
            paused = False
            watcher.set_enabled(True)
            report("listening", "Ready. Drag over text in an Orca terminal.")

    def receive_commands():
        try:
            for line in sys.stdin:
                try:
                    data = json.loads(line)
                    command = data.get("command") if isinstance(data, dict) else None
                    if command in ("stop", "pause", "resume"):
                        commands.put(command)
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
        report("warming", "Loading the English voice…")
        speech.warm(alias, voices[alias])
        while not disconnected.is_set():
            while not disconnected.is_set():
                try:
                    command = commands.get_nowait()
                except queue.Empty:
                    break
                apply(command)
            if disconnected.is_set():
                break
            watcher.poll()
            while True:
                try:
                    event, detail = phrases.get_nowait()
                except queue.Empty:
                    break
                if event == "error":
                    report("error", detail)
                elif not paused:
                    if event == "speaking":
                        report("speaking", "Reading the selected text.")
                    elif event == "loading":
                        report("warming", "Loading the English voice…")
                    elif event in ("ready", "finished"):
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
