"""Live RoadLab 1.3 check. Use a fresh browser and keyboard simulation only."""
import csv
import io
import json
import math
import os
import re
from pathlib import Path

from playwright.sync_api import expect, sync_playwright


BUILD = Path(__file__).resolve().parent / "build"
URL = os.getenv("ROADLAB_URL", "http://127.0.0.1:18799").rstrip("/")


def run():
    BUILD.mkdir(exist_ok=True)
    with sync_playwright() as pw:
        browser = pw.chromium.launch(channel="msedge", args=["--enable-unsafe-swiftshader"])
        p = browser.new_page(viewport={"width": 1440, "height": 900})
        p.set_default_timeout(24000)
        errors = []
        p.on("pageerror", lambda error: errors.append(str(error)))
        p.add_init_script("Object.defineProperty(navigator,'getGamepads',{value:()=>[]})")
        p.route("**/drive/wheel", lambda r: (errors.append("Unexpected WinMM request"), r.abort()))

        def download(selector):
            with p.expect_download() as d:
                p.click(selector)
            return d.value.path().read_text(encoding="utf-8")

        def shot(name):
            p.mouse.move(2, 2)
            p.screenshot(path=BUILD / f"drive13-{name}.png")

        p.goto(URL + "/drive.html#mountain")
        p.wait_for_selector("#load", state="hidden")
        p.click("#settings")
        p.select_option("#rate", "4")
        p.click("#closeSettings")
        p.click("#shadow")
        p.click("[data-sh=record]")
        p.wait_for_selector("#shadowHud")
        p.keyboard.down("w")
        try:
            expect(p.locator("#speed")).to_have_text(re.compile(r"^(3[4-9]|[4-9]\d|\d{3})$"), timeout=20000)
        finally:
            p.keyboard.up("w")
        p.wait_for_selector('[data-sh=live]:text("已达标")')
        p.click("[data-sh=stop]")
        track = json.loads(download("[data-sh=export]"))
        covered = track["rows"][-1][1] - track["rows"][0][1]
        assert track["schema"] == "roadlab.shadow.1" and covered >= 40
        for learned, title in [(False, "基准"), (True, "学习")]:
            p.set_checked("[data-sh=apply]", learned)
            p.click("[data-sh=play]")
            p.wait_for_selector(f'#shadowHud [data-sh=mode]:text("{title}对照")')
            if not learned:
                expect(p.locator("#distance")).to_have_text(re.compile(r"^0\.0[1-9] km"))
                shot("ghost")
            p.wait_for_selector(f'#shadowPanel [data-sh=summary]:text("{title}试跑")')
            print(p.inner_text("[data-sh=summary]"))
        assert "与基准相比" in p.inner_text("[data-sh=summary]")
        assert p.is_visible("[data-sh=actual]")
        shot("shadow")
        p.click("[data-sh=close]")
        # Continue through the first bend, then freeze both exports on the same physics step.
        expect(p.locator("#distance")).to_have_text(re.compile(r"^0\.(2[1-9]|[3-9]\d) km"), timeout=30000)
        p.click("#settings")
        trip = json.loads(download("#save"))
        p.click("#feedback")
        p.wait_for_selector('.road-feedback [data-source-label]:text("驾驶回放")')
        assert p.is_disabled(".road-feedback [data-pulse]")
        samples = list(csv.DictReader(io.StringIO(download("[data-fb-export]"))))
        assert len(samples) == 481 and all(row["source"] == "drive" for row in samples)
        assert math.isclose(float(samples[-1]["t_s"]) - float(samples[0]["t_s"]), 8)
        peak = max(abs(float(row["align_nm"])) for row in samples)
        assert peak > .01, peak
        shot("feedback")
        chassis = trip["chassis"]
        assert chassis["hz"] == 5 and chassis["order"] == ["FL", "FR", "RL", "RR"]
        ticks = chassis["ticks"]
        assert trip["contacts"] == 0 and trip["density"] == 0
        assert len(ticks) == len(trip["ticks"]) >= 40
        by_time = {round(float(row["t_s"]), 6): row for row in samples}
        checked = 0
        for chassis_tick, pose in zip(ticks, trip["ticks"]):
            tick = dict(zip(chassis["columns"], chassis_tick, strict=True))
            assert tick["t"] == pose[0]
            for key in ["loadN", "travelM", "utilization", "roadM"]:
                assert len(tick[key]) == 4 and all(math.isfinite(x) for x in tick[key])
            row = by_time.get(round(tick["t"], 6))
            if row:
                checked += 1
                assert math.isclose(tick["alignNm"], float(row["align_nm"]), abs_tol=1e-8)
                for j, wheel in enumerate(chassis["order"]):
                    for key, suffix, scale in [("loadN", "load_n", 1), ("utilization", "util", 1), ("roadM", "road_mm", 1000)]:
                        assert math.isclose(tick[key][j]*scale, float(row[wheel.lower()+"_"+suffix]), abs_tol=1e-8)
        p.click("[data-fb-close]")
        p.keyboard.press("v")
        assert p.locator("#chassisLab [data-time]").get_attribute("max")=="480"
        assert p.inner_text("#chassisLab [data-clock]")=="8.00 / 8 s"
        p.click('[data-signal="roll"]')
        shot("replay")
        p.click("#chassisLab [data-back]")
        p.click("#trips")
        p.click('[data-journey="loop"]')
        p.click("#settings")
        assert p.input_value("#density") == "1", "The empty shadow run must not disable traffic in the next journey"
        assert checked >= 40 and not errors, (checked, errors)
        print(f"Shadow {covered:.1f} m, {len(track['rows'])} samples. Feedback {len(samples)} frames, "
              f"peak {peak:.2f} N m. Chassis {len(ticks)} ticks, {checked} cross-checked. No page errors.")
        browser.close()


if __name__ == "__main__":
    run()
