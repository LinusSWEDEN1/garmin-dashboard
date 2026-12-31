"""Smoke test for Pulse: loads the app in demo mode, visits every screen and sheet, logs a workout,
and fails if anything throws an error. Runs on GitHub Actions after every upload (see .github/workflows)."""
import functools, http.server, os, socketserver, sys, threading
from playwright.sync_api import sync_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SHOTS = os.path.join(ROOT, "smoke-shots")


class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


def serve():
    socketserver.TCPServer.allow_reuse_address = True
    httpd = socketserver.TCPServer(("127.0.0.1", 8765), functools.partial(Quiet, directory=ROOT))
    threading.Thread(target=httpd.serve_forever, daemon=True).start()
    return httpd


def main():
    os.makedirs(SHOTS, exist_ok=True)
    httpd, problems = serve(), []
    with sync_playwright() as p:
        browser = p.chromium.launch()
        ctx = browser.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=2, is_mobile=True, has_touch=True, service_workers="block", reduced_motion="reduce")
        page = ctx.new_page()
        page.on("pageerror", lambda e: problems.append("Page error: " + str(e)))
        page.on("console", lambda m: problems.append("Console error: " + m.text) if m.type == "error" and "Failed to load resource" not in m.text else None)

        def step(name, fn):
            try:
                fn()
            except Exception as e:  # report and keep going, so one run shows every problem
                problems.append(name + ": " + str(e).splitlines()[0])

        for tier in ("push", "recover", "calib"):
            step("load demo " + tier, lambda: (page.goto("http://127.0.0.1:8765/?demo=" + tier), page.wait_for_selector("[data-tab=today]", timeout=15000)))
            for tab in ("today", "recovery", "sleep", "training", "plan"):
                def visit(tab=tab, tier=tier):
                    page.click("[data-tab=%s]" % tab)
                    page.wait_for_timeout(600)
                    if tier == "push":
                        page.screenshot(path=os.path.join(SHOTS, "%s.png" % tab), full_page=True)
                step(tier + " / " + tab, visit)

        for sheet in ("settings", "crew", "journal", "lab", "caps", "log", "verdict"):
            def open_sheet(sheet=sheet):
                page.evaluate("k => openSheet(k)", sheet)
                page.wait_for_timeout(500)
                page.evaluate("() => closeSheet()")
                page.wait_for_timeout(300)
            step("sheet " + sheet, open_sheet)

        def log_workout():
            page.click("[data-tab=today]")
            page.click("[data-act=openlog]")
            page.click("[data-act=lgcat][data-v=gym]")
            page.click("[data-act=lgrpe][data-v='7']")
            page.click("[data-act=lggroup][data-v=legs]")
            page.click("[data-act=lgex][data-v='Back squat']")
            page.fill("#lg-kg-0-0", "100")
            page.fill("#lg-rp-0-0", "5")
            page.click("[data-act=lgsave]")
            page.wait_for_timeout(800)
        step("log a workout", log_workout)

        step("version label", lambda: page.evaluate("() => { if (typeof APP_VERSION !== 'string') throw new Error('APP_VERSION missing'); }"))
        browser.close()
    httpd.shutdown()
    if problems:
        print("SMOKE TEST FAILED")
        for pr in problems:
            print(" - " + pr)
        sys.exit(1)
    print("Smoke test passed: 3 demo states, 5 screens each, 7 sheets and a logged workout, no errors.")


if __name__ == "__main__":
    main()
