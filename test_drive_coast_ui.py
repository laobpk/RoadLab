"""Muted Chromium integration check. No OS devices, no playback, no stored profile."""
from playwright.sync_api import sync_playwright,expect
from drive_package import OUTPUT, BUILD
from server import URL
from read_sound_mark import read_mark
import wave
import numpy as np

OUT=BUILD/'audio'
def run(browser,offline):
    page=browser.new_page(viewport=dict(width=1440,height=900))
    errors=[]
    page.on('pageerror',lambda e:errors.append(str(e)))
    page.on('requestfailed',lambda r:errors.append(r.url[:80]))
    page.on('console',lambda m:print('browser',m.text[:180]) if m.type=='error' else None)
    page.add_init_script("""Object.defineProperty(navigator,'getGamepads',{value:()=>[]});
     window.createdAudio=0; const Native=window.AudioContext;
     window.AudioContext=class extends Native {constructor(...args){super(...args);window.createdAudio++}}""")
    page.set_default_timeout(12000)
    page.goto((OUTPUT.as_uri() if offline else URL+'/drive.html?v=16')+'#coast')
    page.wait_for_selector('#coast[open]')
    page.wait_for_function("()=>document.querySelectorAll('#csPhotos img').length===3 && [...document.querySelectorAll('#csPhotos img')].every(i=>i.naturalWidth>0)")
    click,key=page.click,page.keyboard.press
    assert page.evaluate('createdAudio')==0 and not page.is_checked('#sound')
    def snap(filename):
        if not offline:
            page.mouse.move(1,1)
            page.screenshot(path=OUT/('coast-'+filename+'.jpg'),quality=92)
    def mark(label,full=False):
        with page.expect_download(timeout=4200) as save:
            key('j')
        path=save.value.path()
        data=read_mark(path)
        with wave.open(str(path),'rb') as f:
            assert f.getsampwidth()==2 and f.getnchannels()==2
            count=f.getnframes()
            assert count/f.getframerate()==data['seconds']<=8
            if full:assert data['seconds']==8
            x=np.frombuffer(f.readframes(count),'<i2')
            assert np.max(abs(x))>100 and np.max(abs(x))<32500
        print('mark',label,data['seconds'],len(data['ticks']),data['ticks'][-1])
        assert data['ticks'][-1]['volume']==52
        assert all(0<=s['time']<8.02 for s in data['ticks'])
        return data
    snap('room')
    for w,h in [(390,844),(350,670),(800,490),(1040,680),(1536,864)]:
        page.set_viewport_size(dict(width=w,height=h))
        if w==390:snap('mobile')
        assert page.evaluate("()=>{const r=document.getElementById('coast');return r.scrollWidth<=r.clientWidth+1}"),w
    page.set_viewport_size(dict(width=1440,height=900))
    page.locator('#csVolume').fill('52')
    assert page.input_value('#soundVolume')=='52'
    click('#playCoast')
    page.wait_for_selector('#coast',state='hidden')
    page.wait_for_selector('#ear')
    assert page.input_value('#sky')=='rain' and page.input_value('#engineVoice')=='idle'
    assert page.evaluate("document.body.classList.contains('cabin')")
    assert int(page.inner_text('#speed'))>45
    assert page.is_checked('#sound') and page.evaluate('createdAudio')==1
    if not offline:
        expect(page.locator('#soundZone')).to_have_text('隧道回声',timeout=15000)
        snap('inside')
        page.wait_for_function("()=>document.querySelector('#soundZone').innerText!=='隧道回声'",timeout=12000)
        page.wait_for_function("()=>document.querySelector('#time').textContent>='00:09'")
        ticks=mark('rain',True)['ticks']
        assert any(s['tunnel']>.9 for s in ticks)
    else:
        page.wait_for_function("()=>document.querySelector('#time').textContent>='00:01'")
        mark('file')
    key('b')
    click('[data-stop=span]')
    click('#playCoast')
    expect(page.locator('#soundZone')).to_have_text('桥面接缝')
    key('g')
    expect(page.locator('#paneState')).to_have_text('关窗')
    assert page.input_value('#soundWindow')=='100'
    click('#windowKey')
    expect(page.locator('#paneState')).to_have_text('开窗')
    click('#settings')
    page.select_option('#engineVoice','off')
    assert page.is_disabled('#soundBalance')
    page.locator('#soundWindow').fill('43')
    click('#closeSettings')
    key('b')
    click('[data-stop=ridge]')
    click('#playCoast')
    expect(page.locator('#soundZone')).to_have_text('左侧岩壁')
    assert page.input_value('#soundWindow')=='0'
    assert not page.evaluate("document.body.classList.contains('cabin')")
    key('g')
    expect(page.locator('#paneState')).to_have_text('关窗')
    assert page.evaluate("document.body.classList.contains('cabin')")
    click('#trips')
    click('#audition')
    key('Escape')
    page.wait_for_selector('#coast',state='hidden')
    assert page.evaluate('createdAudio')==1
    click('#settings')
    page.uncheck('#sound')
    click('#closeSettings')
    page.wait_for_selector('#ear',state='hidden')
    page.reload()
    page.wait_for_selector('#load',state='hidden')
    assert page.input_value('#engineVoice')=='off' and page.is_disabled('#soundBalance')
    assert not page.is_checked('#sound') and page.evaluate('createdAudio')==0
    if not offline:
        page.goto(URL+'/drive.html?v=16b#soundcheck')
        click('[data-s-start]')
        expect(page.locator('[data-s-source]')).to_have_text('地库实录')
        page.wait_for_function("()=>document.querySelector('.ga-tach').getAttribute('aria-valuenow')>1200")
        assert mark('garage')['ticks'][-1]['recording']>.9
    assert not errors,errors
    page.close()
    print('OK','file' if offline else 'localhost','all three drives, sound opt-in, mute and controls')

if __name__=='__main__':
    OUT.mkdir(exist_ok=True,parents=True)
    with sync_playwright() as pw:
        b=pw.chromium.launch(channel='chrome',args=['--mute-audio'])
        run(b,False)
        run(b,True)
        b.close()
