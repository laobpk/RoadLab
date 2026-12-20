"""Check the production DCT coast-down bench, replay, and trip telemetry."""
import json
from playwright.sync_api import sync_playwright
from drive_package import BUILD, OUTPUT
from server import URL

def check(browser, offline):
    p = browser.new_page(viewport={"width": 1440, "height": 900})
    p.set_default_timeout(20000)
    p.add_init_script("Object.defineProperty(navigator,'getGamepads',{value:()=>[]})")
    errors = []
    p.on("pageerror", lambda exc: errors.append(str(exc)))
    p.goto((OUTPUT.as_uri() if offline else URL + "/drive.html?v=181") + "#liftoff")
    lab = p.locator("#chassisLab")
    def snap(name):
        if not offline:
            p.mouse.move(3, 2)
            p.screenshot(path=BUILD/"proving"/("lift-" + name + ".jpg"), quality=94)
    def seek(i):
        lab.locator("[data-time]").evaluate("(e,i)=>{e.value=i;e.dispatchEvent(new Event('input'))}", i)
    try:
        lab.locator('[data-test="lift"][aria-pressed=true]').wait_for()
        assert "D5" in lab.locator("[data-pitch]").inner_text()
        assert "平路" in lab.locator("[data-title]").inner_text()
        assert "20.25 s" in lab.locator('[data-slope="1"]').inner_text()
        assert "545 N" in lab.locator('[data-force="overrunN"]').inner_text()
        snap("flat")
        for w,h in [(320,670),(390,844),(740,760),(866,640),(1024,720),(1440,900)]:
            p.set_viewport_size({"width":w,"height":h})
            assert lab.evaluate("d=>d.scrollWidth<=d.clientWidth+1"), w
            if w==390:
                snap("phone")
        seek(0)
        assert "170.0" in lab.locator("[data-speed]").inner_text()
        seek(300)
        assert "155.0" in lab.locator("[data-speed]").inner_text()
        assert "D7" in lab.locator("[data-pitch]").inner_text()
        lab.locator('[data-slope="2"]').click()
        assert "160.0" in lab.locator("[data-speed]").inner_text()
        assert "负值" in lab.locator("[data-detail]").inner_text()
        snap("descent")
        lab.locator("[data-initial]").select_option("120")
        assert "10.43 s" in lab.locator('[data-slope="1"]').inner_text()
        lab.locator("[data-play]").click()
        p.wait_for_function("()=>+document.querySelector('#chassisLab [data-time]').value>35")
        lab.locator('[data-test="brake"]').click()
        assert lab.locator("[data-forces]").is_hidden()
        assert lab.locator("[data-wet]").is_visible()
        lab.locator('[data-test="lift"]').click()
        lab.locator("[data-back]").click()
        p.wait_for_url("**#loop")
        p.keyboard.press("t")
        p.wait_for_function("()=>document.querySelector('.ch-lift-hud').textContent.includes('反拖')")
        p.wait_for_function("()=>document.querySelector('#time').textContent !== '00:00'")
        p.keyboard.press("v")
        lab.locator('[data-test="recent"][aria-pressed=true]').wait_for()
        assert "风阻" in lab.locator("[data-note]").inner_text()
        lab.locator("[data-back]").click()
        p.click("#settings")
        with p.expect_download() as ev:
            p.click("#save")
        chassis = json.loads(ev.value.path().read_text(encoding="utf8"))["chassis"]
        row = dict(zip(chassis["columns"],chassis["ticks"][-1],strict=True))
        assert row["modelId"]=="2025"
        assert all(isinstance(row[k],(float,int)) for k in ("overrunN","aeroN","gradeN","rollingN","throttle","braking"))
        assert not errors, errors
        print("PASS offline" if offline else "PASS live")
    except Exception:
        print(errors, lab.inner_text()[:900] if lab.count() else p.locator("body").inner_text()[:200])
        snap("error")
        raise
    finally:
        p.close()

if __name__ == "__main__":
    (BUILD/"proving").mkdir(parents=True, exist_ok=True)
    with sync_playwright() as pw:
        browser = pw.chromium.launch(channel="chrome", args=["--mute-audio"])
        check(browser, False)
        check(browser, True)
        browser.close()

