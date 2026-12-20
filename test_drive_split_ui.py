"""Smoke test the merge-at-divider lab and opt-in reactions in an isolated profile."""
import json
from playwright.sync_api import sync_playwright
from server import URL
from drive_package import OUTPUT, BUILD

OUT = BUILD / "split"
OUT.mkdir(exist_ok=True, parents=True)


def run(browser, offline):
    p = browser.new_page(viewport=dict(width=1440, height=900))
    p.set_default_timeout(15000)
    errors = []
    p.on("pageerror", lambda e: errors.append(str(e)))
    p.add_init_script("Object.defineProperty(navigator,'getGamepads',{value:()=>[]})")
    p.goto((OUTPUT.as_uri() if offline else URL + "/drive.html?v=112") + "#split")
    wait, txt, click, select = p.wait_for_selector, p.inner_text, p.click, p.select_option
    wait("#load", state="hidden")
    wait("#split:visible")
    assert "03 右后 · 蓝车左前" in txt("#spHeadline")
    assert "黄车加速" in txt("#spMarks")
    if not offline:
        p.screenshot(path=OUT/"desk.jpg", quality=96)
    click("#spDecision")
    assert txt("#spState") == "决策点"
    click("#spPlay")
    wait('#spState:text("首次接触")')
    select("#sp-assist", "early")
    assert "未接触" in txt("#spHeadline") and "自动制动" in txt("#spMarks")
    click('#spMarks button:text("自动制动")')
    assert txt("#spState") == "蓝车自动制动"
    select("#sp-assist", "late")
    assert "03 右后" in txt("#spHeadline") and "自动制动" in txt("#spMarks")
    select("#sp-right", "empty")
    assert p.is_disabled("#sp-assist") and p.is_disabled("#sp-lag")
    assert "进入辅路" in txt("#spHeadline") and txt("#spRightSpeed") == "—"
    select("#sp-left", "yield")
    assert "进入主路" in txt('[data-strategy="check"]')
    click("#spRandom")
    seed = p.input_value("#spSeed")
    assert 0 < int(seed) < 1000000
    def values():
        return ([p.input_value("#sp-"+k) for k in ["left","right","assist","lag","room"]],
                txt("#spCases"),txt("#spMarks"))
    original = values()
    click("#spOriginal")
    p.fill("#spSeed", seed)
    click("#spLoad")
    assert values() == original
    click("#spQuiz")
    assert txt("#spRightSpeed") == "?" and p.is_hidden("#spControls")
    assert p.is_disabled("#spTimeRange") and p.is_hidden("#spMarks")
    assert "接触" not in txt("#spCases") and "进入" not in txt("#spCases")
    click('[data-strategy="check"]')
    assert txt("#spRightSpeed") != "?" and p.is_visible("#spControls")
    assert p.input_value("#spSeed")
    click("#spOriginal")
    for w, h in [(1100,700),(390,844)]:
        p.set_viewport_size(dict(width=w,height=h))
        assert p.eval_on_selector("#split","e=>e.scrollWidth===e.clientWidth")
        if not offline:
            p.screenshot(path=OUT/f"split-{w}.jpg",quality=94)
    p.set_viewport_size(dict(width=1440,height=900))
    p.keyboard.press("Escape")
    wait("#split", state="hidden")
    p.wait_for_url("**#city")
    click("#settings")
    assert not p.is_checked("#temperOn") and p.is_hidden("#temperRow")
    p.check("#temperOn")
    click("#temperNew")
    assert 1 <= int(p.input_value("#temperSeed")) <= 999999
    p.fill("#temperSeed","2")
    click("#closeSettings")
    click("#trips")
    click("#turnTrip")
    wait('#road:text("滨海连接线")')
    p.keyboard.press("f")
    wait('#driver:text("人工驾驶")')
    click("#trips")
    click("#splitTrip")
    wait("#split:visible")
    t = txt("#time")
    click("#spRandom")
    click("#spClose")
    wait("#resume:visible")
    assert txt("#time") == t and "滨海连接线" in txt("#road")
    click("#resume")
    click("#settings")
    assert p.input_value("#temperSeed") == "2" and p.is_checked("#temperOn")
    with p.expect_download() as dl:
        click("#save")
    data = json.loads(dl.value.path().read_bytes())
    assert data["trafficResponses"]["seed"] == 2 and data["expedition"] == "turn"
    p.uncheck("#temperOn")
    assert p.is_hidden("#temperRow")
    click("#closeSettings")
    p.evaluate("location.hash='split'")
    wait("#split:visible")
    p.evaluate("location.hash='sight'")
    wait("#split",state="hidden")
    wait("#sightChoices:visible")
    if not offline:
        p.goto(URL+"/drive.html?v=112&traffic=2&split=press#split")
        wait("#split:visible")
        assert p.input_value("#sp-right")=="contest" and p.input_value("#sp-lag")=="5.5"
        assert "蓝车抢位" in txt("#spMarks") and "右后" in txt("#spHeadline")
        select("#sp-right","steady")
        assert "未接触" in txt("#spHeadline")
        click("#spOriginal")
        assert p.input_value("#sp-lag")=="4.5"
        click("#spClose")
        click("#settings")
        assert p.is_checked("#temperOn") and p.input_value("#temperSeed")=="2"
    assert not errors,errors
    p.close()
    print("OK", "offline" if offline else "online", "comparison, blind choice, seeds, trip restore, export, routing")


if __name__ == "__main__":
    with sync_playwright() as pw:
        b = pw.chromium.launch(channel="chrome",args=["--mute-audio"])
        run(b,False)
        run(b,True)
        b.close()
