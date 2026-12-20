"""Exercise the actual bench, in-journey telemetry and responsive layouts."""
from playwright.sync_api import sync_playwright
from engine import ROOT
from server import URL
import json

def main():
    with sync_playwright() as pw:
        browser = pw.chromium.launch(channel="msedge", args=["--enable-unsafe-swiftshader"])
        p = browser.new_page(viewport={"width":1440,"height":868})
        p.set_default_timeout(15000)
        errors = []
        p.on("pageerror",lambda ex: errors.append(str(ex)))
        p.on("response",lambda r: errors.append(str(r.status)+" "+r.url) if r.status>=400 else None)
        p.goto(URL+"/drive.html#chassis")
        def capture(key):
            p.screenshot(path=ROOT/("build/chassis-"+key+".png"))
        try:
            p.wait_for_selector("#chassisLab[open] [data-setup]")
            capture("brake")
            assert "-2." in p.inner_text("[data-pitch]")
            p.click('[data-test="weave"]')
            capture("weave")
            assert "3." in p.inner_text("[data-roll]")
            stamp = p.inner_text("#chassisLab [data-clock]")
            p.click('[data-setup="sport"]')
            assert stamp==p.inner_text("#chassisLab [data-clock]") and "2." in p.inner_text("[data-roll]")
            p.select_option("[data-wet]","1")
            p.click('[data-test="left"]')
            p.click("#chassisLab [data-play]")
            p.wait_for_function("before=>document.querySelector('#chassisLab [data-clock]').innerText!==before",arg="1.03 / 3 s")
            p.locator("#chassisLab [data-time]").evaluate("e=>{e.value=59;e.dispatchEvent(new Event('input'))}")
            capture("left")
            assert "0.98" in p.inner_text("#chassisLab [data-clock]")
            assert len(set(p.locator("#chassisLab .ch-tiles strong").all_inner_texts()))>2
            p.select_option("[data-terrain]","broken")
            p.check("[data-display]")
            p.click("#chassisLab [data-apply]")
            p.wait_for_selector("#loadHud")
            p.wait_for_function("()=>Number(document.getElementById('speed').innerText)>10")
            capture("drive")
            assert "运动" in p.inner_text("#loadHud")
            p.keyboard.press("t")
            assert p.is_hidden("#loadHud")
            p.keyboard.press("v")
            p.wait_for_selector('#chassisLab [data-test="recent"][aria-pressed="true"]')
            assert "运动" in p.inner_text("#chassisLab [data-title]")
            t0=p.inner_text("#time")
            p.click('[data-signal="vertical"]')
            assert "垂向" in p.inner_text("#chassisLab [data-metric]")
            p.click('[data-signal="roll"]')
            p.click("#chassisLab [data-play]")
            p.wait_for_timeout(350)
            assert p.inner_text("#time")==t0
            capture("recent")
            p.keyboard.press("v")
            p.wait_for_selector("#chassisLab",state="hidden")
            assert p.url.endswith("#loop")
            p.goto(URL+"/drive.html#chassis")
            p.wait_for_selector("#chassisLab[open]")
            assert p.get_attribute('[data-test="recent"]','disabled') is None
            p.click("#chassisLab [data-back]")
            p.click("#settings")
            with p.expect_download() as download:
                p.click("#save")
            data = json.loads(download.value.path().read_text(encoding="utf-8"))
            assert data["chassis"]["ticks"][-1][1:4]==["sport","broken",False]
            assert len(data["chassis"]["ticks"])==len(data["ticks"])
            p.click("#closeSettings")
            for width,height in [(1280,720),(940,768),(781,680),(700,580),(390,844),(320,640)]:
                p.set_viewport_size({"width":width,"height":height})
                assert p.evaluate("document.querySelector('header').scrollWidth<=innerWidth"), width
                if width in [390,1280]:
                    capture("hud-"+str(width))
                    p.click("#chassis")
                    capture(str(width))
                    bounds=p.locator("#chassisLab").evaluate("d=>[d.clientWidth,d.scrollWidth,d.clientHeight,d.scrollHeight]")
                    print(width,bounds)
                    assert bounds[0]==bounds[1],bounds
                    p.click("#chassisLab [data-back]")
            assert not errors,errors
            print("PASS chassis UI")
        finally:
            if errors: print(errors)
            browser.close()

if __name__=="__main__":
    main()

