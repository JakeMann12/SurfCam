"""SurfCams desktop - the dashboard and a built-in cam browser side by side in one window.

    uv run python SurfCams\\surfcams_desktop.py

Uses two Edge WebView2 panes (via pythonnet + the WebView2 libraries that ship with pywebview).
Cams whose operators only allow playback on their own site (HDOnTap, SkylineWebcams, hotel cams...)
open as normal top-level pages in the right-hand pane, exactly like a browser tab, instead of a pop-up.
"""

from __future__ import annotations

import json
import os
import threading
import webbrowser
from pathlib import Path

import surfcams

try:
    import clr
except Exception:
    os.environ["PYTHONNET_RUNTIME"] = "coreclr"
    import clr

from webview.util import interop_dll_path

clr.AddReference("System.Windows.Forms")
clr.AddReference("System.Drawing")
clr.AddReference("System.Threading")
clr.AddReference(interop_dll_path("Microsoft.Web.WebView2.Core.dll"))
clr.AddReference(interop_dll_path("Microsoft.Web.WebView2.WinForms.dll"))

import System.Windows.Forms as WinForms  # noqa: E402
from Microsoft.Web.WebView2.WinForms import CoreWebView2CreationProperties, WebView2  # noqa: E402
from System import Uri  # noqa: E402
from System.Drawing import Color, ContentAlignment, Font, FontStyle, Size  # noqa: E402
from System.Threading import ApartmentState, Thread, ThreadStart  # noqa: E402

USER_DATA = Path(os.environ.get("LOCALAPPDATA", Path.home())) / "SurfCams" / "WebView2"
BG = Color.FromArgb(8, 16, 26)
TEXT = Color.FromArgb(230, 238, 247)


def start_server() -> str:
    server = surfcams.Server(("127.0.0.1", 0), surfcams.Handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    threading.Thread(target=lambda: surfcams.cached("forecast", 30 * 60, surfcams.load_raw_forecast),
                     daemon=True).start()
    return f"http://127.0.0.1:{server.server_address[1]}/"


def make_webview() -> WebView2:
    props = CoreWebView2CreationProperties()
    props.UserDataFolder = str(USER_DATA)
    # Let the cam pane start streams without a click (a local browser preference, same as a Chrome flag).
    props.AdditionalBrowserArguments = "--autoplay-policy=no-user-gesture-required"
    view = WebView2()
    view.CreationProperties = props
    view.Dock = WinForms.DockStyle.Fill
    view.DefaultBackgroundColor = BG
    return view


def bar_button(text: str, handler) -> WinForms.Button:
    b = WinForms.Button()
    b.Text = text
    b.Dock = WinForms.DockStyle.Right
    b.AutoSize = True
    b.FlatStyle = WinForms.FlatStyle.Flat
    b.FlatAppearance.BorderSize = 0
    b.ForeColor = TEXT
    b.Click += handler
    return b


class SurfCamsWindow:
    def __init__(self, url: str):
        self.form = WinForms.Form()
        self.form.Text = f"SD Surf v{surfcams.__version__}"
        self.form.Size = Size(1600, 950)
        self.form.StartPosition = WinForms.FormStartPosition.CenterScreen
        self.form.BackColor = BG

        self.split = WinForms.SplitContainer()
        self.split.Dock = WinForms.DockStyle.Fill
        self.split.Orientation = WinForms.Orientation.Vertical
        self.split.BackColor = Color.FromArgb(34, 52, 74)
        self.split.SplitterWidth = 6
        self.split.Panel2Collapsed = True
        self.form.Controls.Add(self.split)

        self.dash = make_webview()
        self.split.Panel1.Controls.Add(self.dash)
        self.dash.CoreWebView2InitializationCompleted += self._dash_ready
        self.dash.WebMessageReceived += self._on_message

        bar = WinForms.Panel()
        bar.Dock = WinForms.DockStyle.Top
        bar.Height = 34
        bar.BackColor = BG
        self.title = WinForms.Label()
        self.title.Dock = WinForms.DockStyle.Fill
        self.title.ForeColor = TEXT
        self.title.Font = Font("Segoe UI", 10, FontStyle.Bold)
        self.title.TextAlign = ContentAlignment.MiddleLeft
        bar.Controls.Add(self.title)
        bar.Controls.Add(bar_button("Open in browser ↗", self._open_external))
        bar.Controls.Add(bar_button("✕ Close", self._close_pane))

        self.cam = make_webview()
        self.split.Panel2.Controls.Add(bar)
        self.split.Panel2.Controls.Add(self.cam)
        self.cam.BringToFront()  # fill control must be front-most so it docks below the bar
        self.cam.CoreWebView2InitializationCompleted += self._cam_ready
        self.cam.NavigationCompleted += self._cam_navigated

        self.dash.Source = Uri(url)

    # -- WebView2 events --------------------------------------------------------------------
    def _dash_ready(self, sender, args):
        if args.IsSuccess:
            # Links the dashboard would open in a new window (source / Surfline) go to the cam pane.
            self.dash.CoreWebView2.NewWindowRequested += self._redirect_new_window

    def _cam_ready(self, sender, args):
        if args.IsSuccess:
            self.cam.CoreWebView2.NewWindowRequested += self._redirect_new_window

    def _redirect_new_window(self, sender, args):
        args.Handled = True
        self.show_cam(args.Uri, "")

    def _on_message(self, sender, args):
        try:
            msg = json.loads(args.TryGetWebMessageAsString())
        except Exception:
            return
        if msg.get("type") == "cam" and str(msg.get("url", "")).startswith(("http://", "https://")):
            self.show_cam(msg["url"], msg.get("title", ""), bool(msg.get("force")))

    def _cam_navigated(self, sender, args):
        core = self.cam.CoreWebView2
        if core is None:
            return
        if not self.title.Tag:
            self.title.Text = "  " + core.DocumentTitle
        # Bring the operator's player into view (their page is otherwise untouched).
        core.ExecuteScriptAsync(
            "setTimeout(()=>{const v=document.querySelector('video')||document.querySelector('iframe');"
            "if(v)v.scrollIntoView({block:'center'});},800)")

    # -- pane control -----------------------------------------------------------------------
    def show_cam(self, url: str, title: str, force: bool = False):
        if self.split.Panel2Collapsed:
            self.split.Panel2Collapsed = False
            self.split.SplitterDistance = int(self.form.ClientSize.Width * 0.5)
        elif not force and self.cam.Source is not None and self.cam.Source.AbsoluteUri == Uri(url).AbsoluteUri:
            return  # already playing this cam
        self.title.Tag = title or None
        self.title.Text = "  " + (title or url)
        self.cam.Source = Uri(url)

    def _close_pane(self, sender, args):
        if self.cam.CoreWebView2 is not None:
            self.cam.CoreWebView2.Navigate("about:blank")  # stop the stream
        self.split.Panel2Collapsed = True

    def _open_external(self, sender, args):
        if self.cam.Source is not None and self.cam.Source.AbsoluteUri.startswith("http"):
            webbrowser.open(self.cam.Source.AbsoluteUri)


def main():
    USER_DATA.mkdir(parents=True, exist_ok=True)
    url = start_server()

    def run_ui():
        WinForms.Application.EnableVisualStyles()
        WinForms.Application.Run(SurfCamsWindow(url).form)

    ui = Thread(ThreadStart(run_ui))
    ui.SetApartmentState(ApartmentState.STA)
    ui.Start()
    while ui.IsAlive:  # poll so Ctrl+C still works
        ui.Join(500)


if __name__ == "__main__":
    main()
