"""Offline playback, evidence masking and navigation in the generated report."""
from pathlib import Path
import sys
import time

from playwright.sync_api import sync_playwright


def verify(path):
    with sync_playwright() as pw:
        browser=pw.chromium.launch(channel='chrome',headless=True,args=['--mute-audio'])
        page=browser.new_page(offline=True,viewport=dict(width=1410,height=980))
        page.set_default_timeout(5000)
        errors=[]
        page.on('pageerror',lambda exc:errors.append(str(exc)))
        page.goto(path.resolve().as_uri())

        def ready():
            deadline=time.monotonic()+6
            while not page.evaluate("""!film.seeking && $('loading').hidden &&
                    Math.abs(now.t-stamp)<.002 && Math.abs(now.t-film.currentTime)<.002"""):
                if time.monotonic()>deadline:
                    raise AssertionError([errors,page.evaluate(
                        "[mode,index,which,film.currentTime,stamp,now?.t,film.readyState,$('loading').textContent]")])
                page.wait_for_timeout(30)

        count=masked=gyro=reviewed=traces=matched=visibility=0
        for mode,tab in enumerate(('anchor','pairs','miss')):
            page.click('#'+tab)
            n=page.locator('#list option').count()
            if not n:
                assert page.is_visible('#empty')
                continue
            for i in range(n):
                if i:
                    page.click('#next')
                versions=page.locator('#switches button')
                for j in range(versions.count()):
                    if j:
                        versions.nth(j).click()
                    ready()
                    count+=1
                    if mode!=1 or j:
                        assert page.evaluate("""$('visibility').hidden && !$('seenMarks').textContent &&
                            !$('seenSide').textContent && !$('seenFar').textContent""")
                    if mode==1:
                        assert page.evaluate("""hidden && to===zero && now.t<=zero && film.paused &&
                            $('play').hidden && $('after').disabled && $('yaw').hidden &&
                            $('release').hidden && !$('releaseTitle').textContent && !$('releasePrev').textContent &&
                            !$('releaseSteps').children.length && !$('releaseCases').options.length &&
                            events.every(e=>e.t<=zero && !['yaw','lateral','drop','peak'].includes(e.kind)) &&
                            !film.controls && frames.every(f=>f.t<=zero)""")
                        masked+=1
                        if not j:
                            visibility+=1
                            assert page.evaluate("""now.t===record.seen && !$('visibility').hidden &&
                                $('seenMarks').textContent.includes(record.visibility.marks+'/4') &&
                                (record.visibility.joint!=null)===(now.state==='joint') &&
                                $('seenSide').textContent && $('seenFar').textContent &&
                                !/随后|回落|事后/.test($('visibility').textContent)""")
                            earlier=page.locator('#visibility').inner_text()
                            if not i:
                                page.click('#before')
                                ready()
                                assert page.evaluate("""$('visibility').hidden && !$('seenFar').textContent""")
                                page.click('#zero')
                                ready()
                        page.click('#reveal')
                        ready()
                        assert page.evaluate('!hidden && to>zero && events.some(e=>e.kind==="drop")')
                        if j:
                            assert page.evaluate("$('release').hidden && !released()")
                        else:
                            reviewed+=1
                            assert page.locator('#visibility').inner_text()==earlier
                            assert page.evaluate("""!$('release').hidden && released()===record.release &&
                                $('releaseTitle').textContent.includes(record.release.label) &&
                                $('releaseNote').textContent===record.release.reason &&
                                $('releasePrev').hidden===(record.release.prevSeen==null) &&
                                record.release.trail[0][0]===now.t""")
                            page.click('#releaseEnd')
                            ready()
                            assert page.evaluate('now===near(frames,record.release.t)')
                            if page.is_visible('#releaseTrace'):
                                traces+=1
                                bars=page.locator('#releaseSteps button')
                                assert bars.count()==page.evaluate('record.release.trail.length')
                                step=bars.count()//2
                                bars.nth(step).click()
                                ready()
                                assert page.evaluate("""k=>now.t===record.release.trail[k][0] &&
                                    $('releaseRead').textContent===$('releaseSteps').children[k].title""",step)
                            if page.is_visible('#releaseTwin') and not matched:
                                matched+=1
                                kind,drop=page.evaluate('[record.release.kind,record.delta]')
                                page.click('#releaseTwin')
                                ready()
                                assert page.evaluate("""([kind,drop])=>!hidden && released().kind!==kind &&
                                    ['opening','closing'].includes(released().kind) && record.delta===drop""",[kind,drop])
                                page.select_option('#releaseCases',str(i))
                                ready()
                                assert page.evaluate("i=>!hidden && index===i && which===0",i)
                                page.set_viewport_size(dict(width=390,height=860))
                                assert page.evaluate('document.documentElement.scrollWidth<=390')
                                page.set_viewport_size(dict(width=1410,height=980))
                                page.click('#reveal')
                                ready()
                                assert page.evaluate("""hidden && $('release').hidden &&
                                    !$('releaseSteps').children.length && !$('releaseTwin').textContent""")
                                page.click('#reveal')
                                ready()
                    if mode==0:
                        event=page.evaluate('events.findIndex(e=>e.kind==="yaw")')
                        if event>=0:
                            page.locator('#events button').nth(event).click()
                            ready()
                            assert page.is_visible('#yaw')
                            gyro+=1
                if not i:
                    page.click('#zero')
                    ready()
                    page.click('#play')
                    page.wait_for_timeout(400)
                    assert page.evaluate('playing && !film.paused')
                    page.click('#play')
                    ready()
                    page.locator('#timeline').click(position=dict(x=110,y=39))
                    ready()
                    page.locator('#timeline').press('ArrowRight')
                    ready()
                    page.set_viewport_size(dict(width=390,height=860))
                    assert page.evaluate('document.documentElement.scrollWidth<=390')
                    page.set_viewport_size(dict(width=1410,height=980))
        page.click('#lights')
        lamps,spots,weak=page.evaluate('[allLights.length,spots.length,weak.length]')
        assert spots+weak==lamps
        assert page.locator('#list option').count()==(spots or weak)
        if weak:
            page.select_option('#lightFilter','weak')
            ready()
            assert page.locator('#list option').count()==weak
            assert page.evaluate("""!spot(lamp) && $('lampNote').textContent===lightReason(lamp)
                && events.every(e=>e.kind!=='light'||spot(e.raw))""")
            url=page.url
            page.reload()
            ready()
            assert page.url==url and page.evaluate("$('lightFilter').value==='weak'&&!spot(lamp)")
        page.select_option('#lightFilter','all')
        for i in range(lamps):
            if i:
                page.click('#next')
            ready()
            assert page.evaluate("""i=>!$('lampRow').hidden && lamp===record && allLights[i].cue===record &&
                location.hash==='#lights/'+i+'/0' && $('outcome').textContent.startsWith('事后核对') &&
                record.t===now.t && Math.abs(stamp-record.t)<.002 && $('lampSteps').children.length===4""",i)
            if not i or i%10==0:
                for j in range(4):
                    page.locator('#lampSteps button').nth(j).click()
                    ready()
                    assert page.evaluate("""j=>now.t===lamp.trail[j].t &&
                        $('outcome').textContent.startsWith(j===3?'事后核对':'对照帧')""",j)
        if lamps:
            page.set_viewport_size(dict(width=390,height=860))
            assert page.evaluate('document.documentElement.scrollWidth<=390')
        print('At-cue visibility unchanged after reveal:',visibility)
        print('Same-lead review:',reviewed,'cues,',traces,'tracks,',matched,'equal-drop navigation checks')
        print('Local lamp replay:',lamps,'candidates,',spots,'spots,',weak,'unresolved')
        assert not errors,errors
        browser.close()
        print(f'Anticipation UI passed: {count} selections, {masked} hidden futures, {gyro} IMU plots')


if __name__=='__main__':
    verify(Path(sys.argv[1]))
