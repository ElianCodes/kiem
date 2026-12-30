"""Run only on the synthetic Contact fixture in a disposable Xvfb desktop."""

from contextlib import ExitStack
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
import os
import re
import subprocess
import sys
import threading
import time

ERROR = "enter a complete email address"
SUCCESS = "address checked"
SKIP = "Skip to content"
EMAIL = "Reply email"
BUTTON = "Check address"


def announcements(trace):
    # Orca also logs event payloads, accessible descriptions and braille. Count
    # only speech destined for the speech server, including repeated messages.
    utterances = re.findall(r"SPEECH OUTPUT: '([^'\n]*)'", trace)
    words = " ".join(" ".join(utterances).lower().split())
    return re.findall(f"{ERROR}|{SUCCESS}", words)


def wait_for(description, probe):
    deadline = time.monotonic() + 20
    while time.monotonic() < deadline:
        result = probe()
        if result:
            print("Verified", description)
            return result
        time.sleep(0.25)
    raise RuntimeError(f"Timed out waiting for {description}")


def focused(name):
    import pyatspi
    from gi.repository import GLib

    # Process AT-SPI cache invalidations since the previous keystroke.
    context = GLib.MainContext.default()
    while context.pending():
        context.iteration(False)
    pending = [pyatspi.Registry.getDesktop(0)]
    while pending:
        node = pending.pop()
        try:
            if node.name == name and node.getState().contains(pyatspi.STATE_FOCUSED):
                return True
            pending.extend(child for child in node if child is not None)
        except (GLib.Error, LookupError, RuntimeError):
            # Browser accessibles can disappear while a document loads.
            continue
    return False


def stop(process):
    if process.poll() is None:
        process.terminate()
        try:
            process.wait(timeout=8)
        except subprocess.TimeoutExpired:
            process.kill()
            process.wait()


def exercise():
    def key(value):
        subprocess.run(["xdotool", "key", "--clearmodifiers", value], check=True)

    def focus(name):
        wait_for(f"AT-SPI focus on {name}", lambda: focused(name))
        time.sleep(1)

    def window():
        return subprocess.run(
            ["xdotool", "search", "--onlyvisible", "--name", "Contact.*Field notes"],
            capture_output=True, text=True
        ).stdout.splitlines()

    windows = wait_for("the Contact window", window)
    subprocess.run(["xdotool", "windowactivate", "--sync", windows[0]], check=True, timeout=10)
    time.sleep(3)
    key("Tab")
    focus(SKIP)
    key("Return")
    time.sleep(1)
    key("Tab")
    focus(EMAIL)
    key("Tab")
    focus(BUTTON)
    key("Return")
    focus(EMAIL)
    time.sleep(5)
    subprocess.run(["xdotool", "type", "--delay", "90", "reader@example.test"], check=True)
    time.sleep(1)
    key("Tab")
    focus(BUTTON)
    key("Return")
    time.sleep(6)
    focus(BUTTON)
    key("Tab")
    focus("Dark mode")


def main(root):
    if (os.environ.get("KIEM_READER_HOME") != str(Path.home())
            or os.environ.get("XDG_RUNTIME_DIR") != str(Path.home() / "runtime")):
        raise RuntimeError("Run inside the disposable screen-reader workflow session")
    if not (root / "contact/index.html").is_file():
        raise ValueError("Build the compatibility fixture before starting Orca")
    trace = Path.home() / "orca-debug.log"

    with ExitStack() as session:
        def launch(*args):
            process = subprocess.Popen(args, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
            session.callback(stop, process)
            return process

        server = session.enter_context(ThreadingHTTPServer(
            ("127.0.0.1", 0), partial(SimpleHTTPRequestHandler, directory=root)))
        threading.Thread(target=server.serve_forever, daemon=True).start()
        session.callback(server.shutdown)
        launch("xfwm4", "--compositor=off", "--sm-client-disable")
        subprocess.run(["gsettings", "set", "org.gnome.desktop.interface",
                        "toolkit-accessibility", "true"], check=True)
        subprocess.run(["pulseaudio", "--start", "--exit-idle-time=-1"], check=True)
        subprocess.run(["speech-dispatcher", "-d"], check=True)
        # A regular debug file can retain the final utterances in a Python
        # buffer when Orca exits. A private terminal line-buffers each record.
        orca = launch("script", "--quiet", "--flush", "--return", "--command",
                      "exec orca --enable=speech --disable=braille --debug-file=/dev/tty",
                      str(trace))

        def speech_ready():
            if orca.poll() is not None:
                raise RuntimeError(f"Orca exited early ({orca.returncode})")
            return trace.exists() and "SPEECH: Using speech server factory:" in trace.read_text(errors="replace")

        try:
            time.sleep(4)
            launch("google-chrome", f"--user-data-dir={Path.home() / 'profile'}",
                   "--no-first-run", "--no-default-browser-check", "--disable-sync",
                   "--disable-background-networking", "--disable-component-update",
                   "--disable-gpu", "--force-renderer-accessibility", "--password-store=basic",
                   "--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1",
                   f"--app=http://127.0.0.1:{server.server_port}/contact/")
            wait_for("Orca speech server", speech_ready)
            exercise()
            if orca.poll() is not None:
                raise RuntimeError("Orca stopped during the keyboard check")
        finally:
            stop(orca)
            log = trace.read_text(errors="replace") if trace.exists() else ""
            observed = announcements(log)
            print("Orca spoke the error", observed.count(ERROR), "time(s) and success",
                  observed.count(SUCCESS), "time(s)")
            trace.unlink(missing_ok=True)
        if "SPEECH: Not available" in log or observed != [ERROR, SUCCESS]:
            raise RuntimeError("Expected one spoken validation error and one spoken success")


if __name__ == "__main__":
    main(Path(sys.argv[1]).resolve())
