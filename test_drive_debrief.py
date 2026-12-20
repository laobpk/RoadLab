"""Exercise the merge replay in isolated, silent Chromium, with no HTTP server."""
from pathlib import Path

from playwright.sync_api import sync_playwright

WEB = Path(__file__).resolve().parent / "web"
ORIGIN = "http://127.0.0.1:8181/"
PAGE = """<!doctype html><meta charset="utf-8">
<link rel="stylesheet" href="drive.css"><link rel="stylesheet" href="drive_debrief.css">
<body><script type="module">
import {createDebrief} from './drive_debrief.js';
import {simulate} from './drive_merge.js';
import {makeNet} from './drive_net.js';
const net=makeNet();
window.n={retry:0,save:0,exit:0};
window.dialog=createDebrief({retry:()=>n.retry++,save:()=>n.save++,exit:()=>n.exit++});
window.result=simulate(net,{mode:'human'});
window.parallel=simulate(net,{mode:'predict',caseId:'parallel'});
dialog.show(result);
</script>"""


def serve(route):
    name = route.request.url.removeprefix(ORIGIN)
    if not name:
        route.fulfill(body=PAGE, content_type="text/html")
    elif "/" not in name and name.endswith((".js", ".css")) and (WEB/name).is_file():
        mime = "text/javascript" if name.endswith(".js") else "text/css"
        route.fulfill(path=WEB/name, content_type=mime)
    else:
        route.abort()


def run(page):
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.set_default_timeout(6000)
    page.route("**/*", serve)
    page.goto(ORIGIN)
    page.wait_for_selector("#debrief[open]")
    ev, click = page.evaluate, page.click
    assert ev("dialog.modal() && result.runs.length===3")
    for w,h in [(1440,900),(1120,720),(768,610),(640,360),(390,844),(320,680)]:
        page.set_viewport_size(dict(width=w,height=h))
        sizes=ev("""()=>['#debrief','.db-side','.db-table button','.db-control'].map(s=>{
          const el=document.querySelector(s); return el.scrollWidth-el.clientWidth})""")
        assert max(sizes)<=1,(w,h,sizes)
    page.set_viewport_size(dict(width=1280,height=820))
    time='Number(document.querySelector("#debrief input").value)'
    start=ev(time)
    click(".db-table button:nth-child(2)")
    assert ev(time)==start
    assert ev("document.querySelectorAll('.db-table [aria-pressed=true]').length===1")
    click("[data-db-play]")
    page.wait_for_function(time+">"+str(start+.2))
    click("[data-db-play]")
    click("[data-db-rate]")
    assert page.inner_text("[data-db-rate]")=="0.5×"
    click(".db-plot")
    assert abs(ev(time)-7)<.1
    page.keyboard.press("ArrowRight")
    assert abs(ev(time)-7.1)<.1
    click("[data-db-save]")
    assert ev("n.save===1&&dialog.modal()")
    page.keyboard.press("Escape")
    assert ev("n.exit===1&&!dialog.modal()")
    ev("dialog.show(parallel)")
    assert "—" in page.inner_text(".db-table")
    assert "未切入" in page.inner_text("[data-db-report]")
    click("[data-db-retry]")
    assert ev("n.retry===1&&!dialog.modal()")
    ev("dialog.show(result);dialog.close()")
    assert ev("n.exit===1&&!dialog.modal()")
    assert not errors,errors
    print("PASS: merge replay, comparison, controls, no-merge case, callbacks and viewport widths")


if __name__ == "__main__":
    with sync_playwright() as pw:
        browser=pw.chromium.launch(channel="chrome",headless=True,args=["--mute-audio"])
        run(browser.new_page())
        browser.close()
