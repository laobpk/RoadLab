"""Manual merge recording, eligibility and opt-out in a fresh local profile."""
import json

from playwright.sync_api import expect, sync_playwright

from drive_package import OUTPUT


def check(browser):
    page = browser.new_page(viewport={"width": 1380, "height": 860})
    page.set_default_timeout(25000)
    page.add_init_script("Object.defineProperty(navigator,'getGamepads',{value:()=>[]})")
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    click = page.click
    learn = page.locator("[data-ml-learn]")
    note = page.locator("[data-db-learn]")
    entries = page.locator("#mergeArchive .mr-body button")

    def reload_lab():
        page.reload()
        page.wait_for_selector("#mergeLab[open]")

    def drive(case, enabled=True):
        click(f"[data-case={case}]")
        click("[data-pilot=human]")
        click("[data-ml-start]")
        expect(page.locator("#mergeHud em")).to_contain_text("记录中" if enabled else "记录已暂停")
        # Perform the same brake input in both scenarios. An unnecessary brake
        # while the other car stays in lane should be recorded but not learned.
        def reach(t):
            page.wait_for_function(
                "t=>parseFloat(document.querySelector('#mergeHud span').textContent)>=t", arg=t
            )
        reach(2.1)
        page.keyboard.down("s")
        reach(2.85)
        page.keyboard.up("s")
        page.locator("#rate").evaluate("r=>r.value='4'")
        page.wait_for_selector("#debrief[open]")
        if enabled:
            expect(note).to_contain_text("已存本机")
            expect(note).to_contain_text("840 帧")
            expect(note).to_contain_text("驾驶风格 +70")
        else:
            expect(note).to_contain_text("驾驶记录已暂停")
        print(case, note.inner_text())

    def report():
        with page.expect_download() as download:
            click("[data-db-save]")
        return json.loads(download.value.path().read_text(encoding="utf8"))

    def counters():
        return page.evaluate("""()=>[
            JSON.parse(localStorage.getItem("roadlab.drive.rows")||"[]").length,
            JSON.parse(localStorage.getItem("roadlab.merge.leads.1")||"[]").length
        ]""")

    def style(samples):
        click("[data-ml-close]")
        click("#style")
        expect(page.locator("[data-usage]")).to_contain_text(f"{samples} 个样本")

    try:
        page.goto(OUTPUT.as_uri() + "#merge")
        expect(learn).not_to_be_checked()
        drive("decisive")
        expect(note).to_contain_text("让行学习未开启")
        first = report()
        assert first["mode"] == "human" and not first["config"]["blind"]
        manual = first["manual"]
        assert manual["hz"] == 60
        assert [sample[0] for sample in manual["samples"]] == list(range(1, 841))
        assert max(s[manual["columns"].index("brakeInput")] for s in manual["samples"]) == 1
        assert counters() == [70, 0]

        reload_lab()
        click("[data-ml-records]")
        expect(entries).to_have_count(1)
        entries.first.click()
        expect(note).to_contain_text("已存本机")
        assert report() == first
        click("[data-db-exit]")
        assert counters() == [70, 0]
        style(70)
        page.keyboard.press("Escape")
        page.keyboard.press("n")
        learn.check()
        reload_lab()
        expect(learn).to_be_checked()

        drive("decisive")
        expect(note).to_contain_text("已计入人工样本")
        click("[data-db-exit]")
        drive("parallel")
        expect(note).to_contain_text("未计入学习")
        expect(note).to_contain_text("黄车未在前方并入")
        click("[data-db-exit]")
        assert counters() == [210, 1]

        reload_lab()
        click("[data-ml-records]")
        expect(entries).to_have_count(3)
        expect(entries.first).to_contain_text("并行对照")
        entries.nth(1).click()
        expect(note).to_contain_text("已计入人工样本")
        click("[data-db-play]")
        click("[data-db-exit]")
        assert counters() == [210, 1], "replaying a drive must not duplicate a learning event"
        style(210)
        page.locator("[data-record]").uncheck()
        reload_lab()
        expect(learn).to_be_disabled()
        drive("decisive", enabled=False)
        reload_lab()
        expect(learn).to_be_disabled()
        click("[data-ml-records]")
        expect(entries).to_have_count(3)
        expect(entries.first).to_contain_text("并行对照")
        assert counters() == [210, 1]
        assert not errors, errors
        print("PASS: 3 manual replays, 210 style samples, 1 accepted timing, opt-out persisted.")
    finally:
        page.close()


if __name__ == "__main__":
    with sync_playwright() as pw:
        engine = pw.chromium.launch(channel="chrome", args=["--mute-audio"])
        try:
            check(engine)
        finally:
            engine.close()
