"""iPhone wrapper: runs the SurfCams server in-process and shows the dashboard in a WebView."""

import threading
import time

import toga
import surfcams

HOST, PORT = "127.0.0.1", 8765  # fixed port so the page origin (and its localStorage) stays stable


def _bind() -> surfcams.Server:
    while True:
        try:
            return surfcams.Server((HOST, PORT), surfcams.Handler)
        except OSError:
            time.sleep(0.5)


def _serve(server: surfcams.Server):
    # iOS can reclaim a suspended app's listening socket; rebind and keep serving if that happens.
    while True:
        try:
            server.serve_forever()
        except Exception:
            pass
        finally:
            server.server_close()
        time.sleep(0.5)
        server = _bind()


class SurfCamsApp(toga.App):
    def startup(self):
        server = _bind()
        threading.Thread(target=_serve, args=(server,), daemon=True).start()
        threading.Thread(target=lambda: surfcams.cached("forecast", 30 * 60, surfcams.load_raw_forecast),
                         daemon=True).start()
        self.main_window = toga.MainWindow()
        self.main_window.content = toga.WebView(url=f"http://{HOST}:{PORT}/", flex=1)
        self.main_window.show()


def main():
    return SurfCamsApp("SurfCams", "io.github.jakemann12.surfcams_ios")
