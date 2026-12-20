"""Isolated browser checks for per-vehicle learning, garage changes and old records."""
import json
import re

from playwright.sync_api import sync_playwright, expect
from drive_package import OUTPUT
from server import URL


def records():
    tags = ['city.dry'] * 20 + ['mountain.dry'] * 15 + ['highway.wet'] * 16
    tags += ['trial', 'link', 'legacy']
    fields = 'time x z speed accel steer gas brake gap limit yawRate turning collision'.split()
    rows = [[i/5, 0, i, 21 if i == 0 else 16, 0, 0, .1, 0, None, 20, 0, 0, 0]
            for i in range(len(tags))]
    return dict(schema='roadlab-manual-v1', hz=5, fields=fields, contexts=tags, rows=rows,
                modelIds=['2025'] * len(rows))


def check(browser, url, offline):
    p = browser.new_page(viewport=dict(width=1440, height=900))
    errors = []
    p.set_default_timeout(15000)
    p.on('pageerror', lambda e: errors.append(str(e)))
    p.on('dialog', lambda dialog: dialog.accept())
    p.add_init_script("Object.defineProperty(navigator, 'getGamepads', {value:()=>[]})")
    p.add_init_script("if(!localStorage.getItem('roadlab.03.model')) localStorage.setItem('roadlab.03.model','2025')")
    p.goto(url + '#style')
    p.wait_for_selector('.ri-style[open]')
    st = p.locator('.ri-style')
    def get(key):
        return p.evaluate("k=>JSON.parse(localStorage.getItem('roadlab.drive.'+k))", key)

    def load(data, message):
        st.locator('input[type=file]').set_input_files(dict(
            name='synthetic.json', mimeType='application/json', buffer=json.dumps(data).encode()))
        st.locator('[data-note]', has_text=message).wait_for()

    def download(sel):
        with p.expect_download() as dl:
            p.click(sel)
        return json.loads(dl.value.path().read_bytes())

    def metric(part):
        return st.locator('[data-metric=cruise] ' + part).inner_text()

    def switch(road, wet):
        st.locator(f'[data-road={road}]').click()
        st.locator(f'[data-road-wet="{int(wet)}"]').click()

    def change_car(model):
        st.locator('[data-close]').click()
        p.click('#garage')
        p.click(f'#garageLab [data-model="{model}"]')
        p.click('#garageLab [data-apply]')
        p.click('#style')
        expect(st.locator('[data-style-car]')).to_contain_text(model)

    assert '湾岸市区' in st.locator('[data-current]').inner_text()
    assert '2025' in st.locator('[data-style-car]').inner_text()
    switch('highway', True)
    st.locator('[data-trial]').click()
    st.locator('[data-comparison] tbody tr:nth-child(2)').wait_for()
    assert '舒缓示例' in st.locator('[data-comparison] tbody').inner_text()
    assert st.locator('[data-apply]').is_disabled()
    assert get('rows') is None and get('styles.2.2025') is None
    data = records()
    load(data, '按路况重新拟合')
    assert metric('output') == '1.00' and metric('b') == '0.90'
    assert get('styles.2.2025') is None
    st.locator('[data-apply]').click()
    assert metric('output') == '0.90'
    assert list(get('styles.2.2025')) == ['highway.wet']
    switch('city', False)
    assert '超速排除 1' in st.locator('[data-filter]').inner_text()
    assert metric('output') == '1.00'
    st.locator('[data-apply]').click()
    assert metric('output') == '0.89'
    st.locator('summary').click()
    for scope, n in [('all', 54), ('legacy', 1), ('trial', 1), ('link', 1), ('group', 20)]:
        st.locator('[data-history-scope]').select_option(scope)
        assert st.locator('[data-history-count]').inner_text() == f'共 {n} 点'
    exported = download('[data-export]')
    assert exported['selected'] == 'city.dry'
    assert exported['selectedModel'] == '2025' and exported['modelIds'] == data['modelIds']
    assert exported['contexts'] == data['contexts'] and exported['rows'] == data['rows']
    assert exported['styles']['mountain.dry'] is None
    assert exported['styles']['highway.wet']['cruise'] == .897
    old = {'city.dry': {**exported['styles']['city.dry'], 'cruise': .76}}
    p.evaluate("v=>localStorage.setItem('roadlab.drive.styles.1',JSON.stringify(v))", old)
    p.reload()
    p.wait_for_selector('#load', state='hidden')
    p.click('#style')
    assert metric('output') == '0.89'
    switch('mountain', False)
    assert metric('output') == '1.00' and metric('b') == '0.90'
    switch('highway', False)
    assert metric('output') == '1.00' and metric('b') == '—'
    switch('highway', True)
    assert metric('output') == '0.90'
    st.locator('[data-default]').click()
    assert list(get('styles.2.2025')) == ['city.dry']
    load({**data, 'contexts': ['city.wet']}, '文件无效')
    assert get('roadtags')['tags'] == data['contexts']
    switch('city', False)
    load({**data, 'modelIds': ['2027']}, '文件无效')
    assert get('roadtags')['modelIds'] == data['modelIds']
    del data['modelIds']
    # No implicit attribution from a top-level model or the garage.
    load({**data, 'selectedModel': '2025'}, '旧记录缺少车型')
    assert metric('b') == '—'
    unknown = download('[data-export]')
    assert unknown['modelIds'] == [None] * 54 and unknown['rows'] == data['rows']
    assert unknown['contexts'] == data['contexts']
    del data['contexts']
    load(data, '旧记录缺少路况')
    switch('city', False)
    assert metric('b') == '—' and metric('output') == '0.89'
    load(exported, '按路况重新拟合')
    assert list(get('styles.2.2025')) == ['city.dry']
    assert metric('b') == '0.89'
    change_car('2027')
    switch('city', False)
    assert metric('b') == '—' and metric('output') == '1.00'
    assert st.locator('[data-apply]').is_disabled()
    st.locator('summary').click()
    st.locator('[data-copy]').click()
    assert metric('output') == '0.76'
    assert get('styles.2.2027') == old and get('styles.1') == old
    assert get('styles.2.2025')['city.dry']['cruise'] == .888
    change_car('2025')
    switch('city', False)
    assert metric('output') == '0.89' and metric('b') == '0.89'
    st.locator('[data-close]').click()
    if not offline:
        p.wait_for_selector('#style:text("个人风格")')
        p.select_option('#sky', 'rain')
        p.wait_for_selector('#style:text("驾驶风格")')
        p.keyboard.down('w')
        p.wait_for_selector('#driver:text("人工")')
        expect(p.locator('#speed')).to_have_text(re.compile(r'^(1[3-9]|[2-9]\d|\d{3})$'), timeout=14000)
        p.keyboard.up('w')
        p.click('#style')
        assert '市区 · 湿地' in st.locator('[data-current]').inner_text()
        assert metric('output') == '1.00'
        tags = get('roadtags')['tags']
        assert len(tags) > 54 and set(tags[54:]) == {'city.wet'}
        assert get('roadtags')['modelIds'] == ['2025'] * len(tags)
        st.locator('[data-close]').click()
        p.click('#settings')
        session = download('#save')
        index = session['columns'].index('styleContext')
        assert session['ticks'][-1][index] == 'city.wet'
        assert session['profile']['cruise'] == 1 and session['styles']['city.dry']['cruise'] == .888
        p.goto(url + '&trip=bridge#bridge')
        p.wait_for_selector('#load', state='hidden')
        p.click('#style')
        assert '环湾高速' in st.locator('[data-current]').inner_text()
    assert not errors, errors
    p.close()
    print('Style panel, trial, garage isolation, persistence and legacy records OK', url)


if __name__ == '__main__':
    with sync_playwright() as pw:
        browser = pw.chromium.launch(channel='chrome', args=['--mute-audio'])
        check(browser, URL + '/drive.html?v=119', False)
        check(browser, OUTPUT.resolve().as_uri(), True)
        browser.close()
