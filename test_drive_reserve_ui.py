"""Exercise the two reserve presentations in a clean browser profile."""
import json
from playwright.sync_api import sync_playwright
from server import URL
from drive_package import OUTPUT, BUILD

OUT = BUILD / 'reserve'
OUT.mkdir(parents=True,exist_ok=True)


def run(b, offline=False):
    page=b.new_page(viewport=dict(width=1440,height=900))
    page.set_default_timeout(18000)
    errors=[]
    page.on('pageerror',lambda e:errors.append(str(e)))
    page.add_init_script("Object.defineProperty(navigator,'getGamepads',{value:()=>[]})")
    base=(OUTPUT.as_uri() if offline else URL+'/drive.html')+'?v=113'
    wait, click, text = page.wait_for_selector, page.click, page.inner_text
    page.goto(base+'&split=reserve#split')
    wait('#split:visible')
    assert page.input_value('#sp-room')=='16'
    assert '35.0 m' in text('#spMild') and '21.7 m' in text('#spHard')
    assert '0.60 s' in text('#spWait')
    assert '触及绿带' in text('[data-strategy="check"]')
    assert '原道停住' in text('[data-strategy="reserve"]')
    if not offline:
        page.screenshot(path=OUT/'desk.jpg',quality=96)
    click('#spDecision')
    assert '提前减速' in text('#spHeadline')
    assert '0.55 s' in text('#spWait')
    click('#spMarks button:text("结束")')
    assert '2.5 米' in text('#spCaption')
    click('[data-strategy="check"]')
    click('#spDecision')
    assert '强刹' in text('#spWait')
    click('#spMarks button:text("接触")')
    assert '绿带' in text('#spHeadline')
    click('#spCompare')
    page.locator('#sp-kmh').press('End')
    assert '60.0' in text('#spKmh')
    assert float(text('#spMild').split()[1])>50
    page.locator('#sp-kmh').press('Home')
    assert '32.0' in text('#spKmh')
    assert float(text('#spMild').split()[1])<20
    click('#spCompare')
    page.select_option('#sp-right','empty')
    assert '进入辅路' in text('[data-strategy="reserve"]')
    click('#spQuiz')
    assert text('#spRightSpeed')=='?' and page.is_hidden('#spMarks')
    assert not page.is_visible('[data-strategy="reserve"]')
    click('[data-strategy="stop"]')
    assert page.is_visible('[data-strategy="reserve"]')
    click('#spCompare')
    for w,h in [(1100,700),(390,844),(340,720)]:
        page.set_viewport_size(dict(width=w,height=h))
        assert page.eval_on_selector('#split','e=>e.scrollWidth===e.clientWidth')
        if not offline:
            page.screenshot(path=OUT/f'width-{w}.jpg',quality=93)
    page.set_viewport_size(dict(width=1440,height=900))
    page.goto(base+'&reserve=1#passing')
    wait('#passLab:visible')
    assert page.is_checked('[data-ot-near]') and not page.is_checked('[data-ot-fast]')
    assert text('[data-ot-distance]')=='44'
    click('[data-ot-start]')
    wait('[data-ot-reserve]:visible')
    if not offline:
        page.screenshot(path=OUT/'pass.jpg',quality=95)
    page.locator('#rate').evaluate("e=>e.value='4'")
    wait('[data-ot-verdict]:visible',timeout=45000)
    with page.expect_download() as dl:
        click('[data-ot-save]')
    data=json.loads(dl.value.path().read_bytes())
    assert data['success'] and not data['contacts'] and data['config']['near']
    gaps=[f['reserve']['front'] for f in data['frames'] if f['reserve']]
    assert min(gaps)<0 and max(gaps)>0
    assert all(not f['reserve'] for f in data['frames'] if f['phase']=='left')
    if not offline:
        (OUT/'highway.json').write_text(json.dumps(data,ensure_ascii=False),encoding='utf8')
    print('offline' if offline else 'online',data['events'][:3],min(gaps),max(gaps))
    assert not errors,errors
    page.close()


if __name__=='__main__':
    with sync_playwright() as pw:
        b=pw.chromium.launch(channel='chrome',args=['--mute-audio'])
        run(b)
        run(b,True)
        b.close()
