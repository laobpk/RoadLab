"""Exercise the shipped audio graph, an isolated T300 and garage-to-drive handoff."""
from playwright.sync_api import sync_playwright
from drive_package import OUTPUT
from engine import ROOT
from server import URL

DIR=ROOT/'build/audio'

def run(browser,address,offline=False):
    page=browser.new_page(viewport={'width':1480,'height':920})
    errors=[]
    page.on('pageerror',lambda e: errors.append(str(e)))
    page.set_default_timeout(12000)
    page.add_init_script("""Object.defineProperty(navigator,'getGamepads',{value:()=>[]});
    window.gas=1;window.calls=0;
    const native=window.fetch.bind(window);
    window.fetch=(url,opts)=>{
      if(url!=='/drive/wheel')return native(url,opts);
      calls++;
      return Promise.resolve(new Response(JSON.stringify({status:'ok',message:'T300 RS GT',
       pads:[{id:'Thrustmaster T300RS · HID X Y Rz Slider',connected:true,axes:[0,1,gas,1],buttons:[],mapping:''}]})));
    };""")
    ev,click=page.evaluate,page.click
    def wait(condition):
        page.wait_for_function('()=>'+condition)
    page.goto(address+'#soundcheck')
    page.wait_for_selector('#garageLab[open] [data-s-bench]')
    assert not ev('calls') and page.is_disabled('[data-s-gas]')
    assert page.inner_text('[data-s-rpm]')=='0'
    if not offline:
        click('#garageLab [data-wheel]')
        page.wait_for_selector('[data-t-preset]')
        click('[data-t-preset]')
        click('[data-save]:enabled')
        page.wait_for_selector('[data-t300]',state='hidden')
        assert page.is_visible('[data-s-bench]') and page.is_disabled('[data-s-gas]')
        assert ev('calls>2')
    click('[data-s-start]')
    wait("document.querySelector('.ga-tach').getAttribute('aria-valuenow')>1200")
    assert page.inner_text('[data-s-source]')=='地库实录'
    if not offline:
        page.screenshot(path=DIR/'garage-sound.jpg',quality=93)
        wait("document.querySelector('[data-s-state]').innerText==='关闭'")
        assert page.inner_text('[data-s-source]')=='地库实录'
        wait("document.querySelector('[data-s-source]').innerText==='动态模拟'")
        ev('gas=-1')
    else:
        page.keyboard.down('w')
    wait("document.querySelector('.ga-tach').getAttribute('aria-valuenow')>3800")
    assert page.inner_text('[data-s-source]')=='动态模拟'
    click('[data-s-field=cabin]')
    click('[data-s-valve=closed]')
    wait("document.querySelector('[data-s-state]').innerText==='关闭'")
    assert page.inner_text('[data-s-level]')=='100%'
    if offline:
        page.keyboard.up('w')
        wait("document.querySelector('[data-s-level]').innerText==='0%'")
        assert not ev('calls')
    click('#garageLab [data-apply]')
    page.wait_for_selector('#garageLab',state='hidden')
    page.wait_for_timeout(440)
    assert page.inner_text('#driver')=='智驾中'
    if not offline:
        ev('gas=1')
        page.wait_for_timeout(220)
        ev('gas=-1')
        wait("document.querySelector('#driver').innerText!=='智驾中'")
        ev('gas=1')
    click('#settings')
    assert page.input_value('#soundVolume')=='75'
    page.locator('#soundVolume').fill('49')
    page.check('#sound')
    click('#closeSettings')
    page.wait_for_timeout(300)
    click('#settings')
    page.uncheck('#sound')
    page.reload()
    page.wait_for_selector('#load',state='hidden')
    assert page.input_value('#soundVolume')=='49'
    assert not errors,errors
    print('PASS', 'offline keyboard' if offline else 'T300 simulation, real-time cold start, release before rearming')
    page.close()

if __name__=='__main__':
    DIR.mkdir(parents=True,exist_ok=True)
    with sync_playwright() as pw:
        b=pw.chromium.launch(channel='chrome',args=['--mute-audio'])
        run(b,URL+'/drive.html')
        run(b,OUTPUT.as_uri(),True)
        b.close()
