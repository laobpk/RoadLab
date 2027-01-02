"""Local Chrome check for the paired following experiment, with no hardware."""
import re
from playwright.sync_api import expect, sync_playwright
from drive_package import BUILD, OUTPUT
from server import URL


def check(browser, offline):
    page=browser.new_page(offline=offline,viewport=dict(width=1440,height=940))
    errors=[]
    page.on('pageerror',lambda e: errors.append(str(e)))
    page.add_init_script("""Object.defineProperty(navigator,'getGamepads',{value:()=>[]});
        localStorage.setItem('roadlab.03.model','2027')""")
    page.set_default_timeout(20000)
    url=OUTPUT.as_uri() if offline else URL+'/drive.html'
    page.goto(url+'#pace')
    page.wait_for_selector('#paceLab[open]')
    panel=page.locator('#paceLab')
    click=page.click
    def values(row):
        return page.locator(f'#pcStats tr:nth-child({row}) td').all_inner_texts()[1:]
    assert page.inner_text('#pcFoot').startswith('2025')
    assert page.evaluate("localStorage.getItem('roadlab.03.model')")=='2027'
    assert values(1)[1]=='0.0%' and values(1)[0]!='0.0%'
    assert values(8)==['0 次','0 次']
    at_fork=page.inner_text('#pcReadings')
    assert '松油滑行' in at_fork and '制动' in at_fork
    if offline:
        out=BUILD/'pace'
        out.mkdir(exist_ok=True,parents=True)
        page.screenshot(path=out/'pace.png')
    for kind in ('sustained','stop'):
        click(f'#pcKind button[data-kind="{kind}"]')
        assert page.inner_text('#pcReadings')==at_fork
        assert values(8)==['0 次','0 次']
        assert all(v!='0.0%' for v in values(1))
    assert values(3)==['0.0 km/h']*2
    page.select_option('#pcWet','wet')
    page.locator('#pcGap').fill('75')
    assert page.inner_text('#pcMetres')=='75 m' and values(8)==['0 次','0 次']
    click('#pcStart')
    click('#pcPlay')
    expect(page.locator('#pcSeek')).to_have_value(re.compile(r'[1-9]\d+'))
    click('#pcPlay')
    click('#pcFork')
    assert page.input_value('#pcSeek')=='180'
    click('#pcScale')
    assert page.locator('#pcSeek').get_attribute('max')=='480'
    page.locator('#pcPlot').click(position=dict(x=150,y=85))
    assert page.input_value('#pcSeek')!='180'
    click('#pcKind button[data-kind="steady"]')
    assert page.is_disabled('#pcBrake') and page.is_disabled('#pcFork')
    assert values(1)==['0.0%','0.0%']
    for w,h in [(1280,720),(390,844),(340,720)]:
        page.set_viewport_size(dict(width=w,height=h))
        assert panel.evaluate('d=>d.scrollWidth<=d.clientWidth'),w
    page.set_viewport_size(dict(width=1440,height=940))
    click('#pcClose')
    page.wait_for_url(lambda target: not target.endswith('#pace'))
    click('#trips')
    click('#paceTrip')
    assert panel.is_visible()
    page.keyboard.press('Escape')
    page.wait_for_selector('#paceLab',state='hidden')
    page.evaluate("location.hash='pace'")
    page.wait_for_selector('#paceLab[open]')
    assert not errors,errors
    print('Pace UI passed', 'offline' if offline else 'localhost')
    page.close()


if __name__=='__main__':
    with sync_playwright() as pw:
        browser=pw.chromium.launch(channel='chrome',args=['--mute-audio','--enable-unsafe-swiftshader'])
        check(browser,True)
        check(browser,False)
        browser.close()
