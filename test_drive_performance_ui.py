"""Check both 2025 benches, without real pedals or a running journey."""
from playwright.sync_api import sync_playwright
from drive_package import OUTPUT, BUILD
from server import URL

TARGET = BUILD / 'performance'
TARGET.mkdir(exist_ok=True, parents=True)


def check(browser, offline):
    page = browser.new_page(viewport={'width': 1440, 'height': 900})
    page.set_default_timeout(20000)
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.add_init_script("""Object.defineProperty(navigator,'getGamepads',{value:()=>[]});
         localStorage.setItem('roadlab.03.model','2027')""")
    url = (OUTPUT.as_uri() if offline else URL + '/drive.html') + '?v=118#'
    lab = page.locator('#chassisLab')
    read = lambda key: lab.locator('[data-' + key + ']').inner_text()
    click = lambda key: lab.locator('[data-' + key + ']').click()
    active = lambda key: lab.locator('[data-' + key + ']').get_attribute('aria-pressed') == 'true'

    def capture(key):
        if not offline:
            page.mouse.move(5, 5)
            page.screenshot(path=TARGET/(key + '.jpg'), quality=94)

    def layouts(name):
        capture(name)
        for w, h in [(1100, 720), (860, 720), (820, 730), (390, 844), (320, 700), (1440, 900)]:
            page.set_viewport_size(dict(width=w, height=h))
            assert lab.evaluate('e=>e.scrollWidth<=e.clientWidth+1'), w
            if name == 'brake' and w >= 860:
                assert lab.evaluate('e=>e.scrollHeight<=e.clientHeight+1'), w
            if w in (1100, 390):
                capture(name + str(w))

    def film(percent):
        assert active(f'film="{percent}"')
        distance = float(lab.locator('[data-stop="wet"] span:last-child').inner_text().split()[0])
        target = 31.57 * (1 + percent / 100) if percent else 61.97
        assert abs(distance - target) < .03, (distance, target)
        return distance

    def tyre(name, distance, stop):
        assert active('stop="wet"') and active(f'tyre="{name}"')
        assert lab.locator('[data-tyre][aria-pressed="true"]').count() == 1
        position = float(read('roll').split()[1])
        speed = float(read('speed').split()[0])
        if stop <= distance:
            assert speed == 0 and position == stop and '提前' in read('tyre-info')
        else:
            assert abs(position - distance) < .16 and speed > 0
            assert read('speed') in read('tyre-info')

    try:
        page.goto(url + 'pull')
        lab.locator('[data-test="pull"][aria-pressed="true"]').wait_for()
        assert read('elapsed') == '10.87 s' and read('reference') == '10.88 s'
        assert '12.64 s' in read('note') and '6.15 s' in read('note')
        assert '快 0.01 s' in read('delta')
        lab.locator('[data-ambient]').select_option('cold')
        assert read('elapsed') == '10.99 s' and read('reference') == '11.34 s'
        assert '1.323' in read('density')
        capture('cold')
        lab.locator('[data-ambient]').select_option('mild')
        assert 'D4' in read('pitch')
        layouts('pull')
        for k in (0, 60, 80, 100, 120, 140, 160):
            click(f'kmh="{k}"')
            assert abs(float(read('speed').split()[0])-k) < .3
            assert abs(float(read('kw="dragKw"')) - .5*1.22762*.27*2.20644*(k/3.6)**3/1000) < .2
        capture('fast')
        lab.locator('[data-source]').select_option('dyno')
        assert '9.28 s' == read('elapsed')
        assert lab.locator('[data-curve]').is_visible()
        assert '160.' in read('speed') or '159.9' in read('speed')
        assert lab.locator('[data-kw="engineKw"]').is_hidden()
        click('kmh="120"')
        assert 'D4' in read('pitch')
        assert float(read('kw="wheelKw"')) > 160
        layouts('dyno')
        lab.locator('[data-source]').select_option('road')
        assert read('elapsed') == '10.87 s'
        assert lab.locator('[data-kw="engineKw"]').is_visible()
        click('test="stop100"')
        assert '31.57 m' in read('stop="dry"')
        stop = film(35)
        assert '82.25 m' in read('stop="half"')
        assert 'MC6' in read('note')
        layouts('brake')
        for name, distance in [('MC7', 43.95), ('SC7', 41.25)]:
            key = f'tyre="{name}"'
            assert f'{distance:.2f} m' in read(key)
            click(key)
            tyre(name, distance, stop)
        capture('tyres')
        # Changing the film keeps the same reference. Both marks now land
        # at the stopped frame, but only the chosen one may be highlighted.
        click('film="30"')
        stop = film(30)
        tyre('SC7', 41.25, stop)
        click('tyre="MC7"')
        tyre('MC7', 43.95, stop)
        click('film="0"')
        tyre('MC7', 43.95, film(0))
        assert '30%' in read('note') and 45 < float(read('speed').split()[0]) < 65
        click('stop="dry"')
        assert not active('tyre="MC7"')
        click('atmark')
        assert read('speed') == '0.0 km/h' and '31.57 m' in read('roll')
        click('stop="wet"')
        assert float(read('speed').split()[0]) > 60
        click('film="35"')
        assert active('atmark') and abs(float(read('roll').split()[1]) - 31.57) < .16
        assert 40 < float(read('speed').split()[0]) < 55
        capture('wet')
        click('stop="half"')
        assert float(read('speed').split()[0]) > 70
        click('film="30"')
        click('film="0"')
        click('test="lift"')
        assert lab.locator('[data-film="30"]').is_hidden()
        assert lab.locator('[data-tyre="MC7"]').is_hidden()
        assert lab.locator('[data-atmark]').is_hidden()
        assert lab.locator('[data-kw="engineKw"]').is_hidden()
        click('test="weave"')
        assert lab.locator('[data-wet]').is_visible()
        click('back')
        page.wait_for_url('**#loop')
        page.goto(url + 'stop100')
        page.reload()
        lab.locator('[data-test="stop100"][aria-pressed="true"]').wait_for()
        film(30)
        assert page.evaluate("localStorage.getItem('roadlab.03.model')") == '2027'
        page.goto(url + 'dyno')
        lab.locator('[data-test="pull"][aria-pressed="true"]').wait_for()
        assert '9.28 s' == read('elapsed')
        assert not errors, errors
        print('offline' if offline else 'online', 'braking, road and dyno passed')
    finally:
        page.close()


if __name__ == '__main__':
    with sync_playwright() as pw:
        browser = pw.chromium.launch(channel='chrome', args=['--mute-audio'])
        check(browser, False)
        check(browser, True)
        browser.close()

