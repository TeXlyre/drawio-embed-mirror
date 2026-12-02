"""Exercise TeXlyre's same-origin iframe contract on the staged static site."""
import functools
import http.server
import os
import pathlib
import threading
from urllib.parse import urlencode, urlsplit, parse_qs

from playwright.sync_api import sync_playwright

ROOT = pathlib.Path(__file__).resolve().parents[1] / "dist"
PARAMS = dict(embed=1, proto="json", spin=1, libraries=1, saveAndExit=0,
              noSaveBtn=1, noExitBtn=1, db=0, od=0, gapi=0, tr=0,
              gh=0, gl=0, stealth=1)
XML = """<mxfile><diagram name="Page-1" id="page-1"><mxGraphModel grid="1"
 page="1" pageWidth="827" pageHeight="1169"><root><mxCell id="0"/>
 <mxCell id="1" parent="0"/><mxCell id="2" value="TeXlyre test"
 style="rounded=0;whiteSpace=wrap;html=1;" vertex="1" parent="1">
 <mxGeometry x="40" y="40" width="120" height="60" as="geometry"/>
 </mxCell></root></mxGraphModel></diagram></mxfile>"""

def check(browser, origin, theme, ui, lang, version, entry):
    context = browser.new_context(service_workers="block")
    # The bundled editor must work without the public CDN or any external network.
    context.route("**/*", lambda route: route.continue_()
                  if route.request.url.startswith(origin + "/") else route.abort())
    page = context.new_page()
    try:
        page.goto(origin + "/drawio-embed/host/index.html")
        page.set_content("""<iframe id="editor" style="width:100%;height:800px"
        sandbox="allow-same-origin allow-scripts allow-forms allow-popups allow-modals allow-downloads allow-popups-to-escape-sandbox"></iframe>
        <script>
        window.events = [];
        window.addEventListener('message', e => {
          if (e.source !== document.querySelector('#editor').contentWindow ||
              e.origin !== location.origin) return;
          try { window.events.push(JSON.parse(e.data)); } catch {}
        });
        window.send = message => document.querySelector('#editor').contentWindow
          .postMessage(JSON.stringify(message), location.origin);
        </script>""")
        params = dict(PARAMS, ui=ui, lang=lang) if entry == "app.html" else {"lang": lang}
        url = "/drawio-embed/" + theme + "/" + entry + "?" + urlencode(params)
        page.evaluate("(url) => document.querySelector('#editor').src = url", url)

        def event(name, **fields):
            return page.wait_for_function(
                """({name, fields}) => window.events.find(e => e.event === name &&
                    Object.entries(fields).every(([k,v]) => e[k] === v))""",
                arg={"name": name, "fields": fields}, timeout=60000).json_value()

        event("init")
        actual = page.evaluate("() => document.querySelector('#editor').contentWindow.location.href")
        target = urlsplit(actual)
        assert target.path == "/drawio-embed/index.html", actual
        query = parse_qs(target.query)
        assert query.get("ui") == [ui] and query.get("lang") == [lang], actual
        page.evaluate("xml => send({action:'load', xml, autosave:1})", XML)
        frame = page.locator("#editor").content_frame
        frame.locator(".geDiagramContainer").wait_for()
        frame.locator(".geBackgroundPage").wait_for()
        assert page.evaluate("""() => {
          const w = document.querySelector('#editor').contentWindow;
          return w.document.querySelector('.geDiagramContainer') !== null &&
            w.document.querySelector('.geBackgroundPage') !== null;
        }"""), "TeXlyre cursor selectors or same-origin access failed"
        assert page.evaluate("""() => document.querySelector('#editor')
          .contentWindow.EditorUi.VERSION.replace(/^v/, '')""") == version
        for format in ("xml", "svg", "png"):
            page.evaluate("() => window.events = []")
            page.evaluate("format => send({action:'export', format})", format)
            result = event("export", format=format)
            if format == "xml":
                assert result.get("xml"), "XML save did not return XML"
            else:
                assert result.get("data", "").startswith("data:image/" + format), result.keys()
        page.evaluate("() => send({action:'status', modified:false})")
        # Use the same merge action as the Yjs adapter.
        page.evaluate("xml => send({action:'merge', xml})", XML)
        merged = event("merge")
        assert not merged.get("error"), merged.get("error")
        print(theme + "/" + entry + ": init, load, XML/SVG/PNG export, merge and same-origin cursor selectors passed")
    finally:
        context.close()

def main():
    version = (ROOT / "drawio-embed/light/VERSION").read_text().strip().lstrip("v")
    handler = functools.partial(http.server.SimpleHTTPRequestHandler, directory=str(ROOT))
    server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), handler)
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    origin = "http://127.0.0.1:" + str(server.server_port)
    try:
        with sync_playwright() as playwright:
            browser = playwright.chromium.launch(executable_path=os.getenv("CHROMIUM_PATH") or None)
            try:
                for entry in ("app.html", "index.html"):
                    check(browser, origin, "light", "kennedy", "en", version, entry)
                    check(browser, origin, "dark", "dark", "de", version, entry)
            finally:
                browser.close()
    finally:
        server.shutdown()
        server.server_close()

if __name__ == "__main__":
    main()
