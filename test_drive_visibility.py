"""Front-camera evidence on real WebGL frames. Run with python test_drive_visibility.py."""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from statistics import median
from threading import Thread

from playwright.sync_api import sync_playwright


class Static(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


SCRIPT = """async () => {
    const {visibilityFromPixels: score} = await import('/drive_visibility.js');
    const {makeNet} = await import('/drive_net.js');
    const {RoadTrip} = await import('/drive_sim.js');
    const {createView} = await import('/drive_view.js');
    const {selectChassis} = await import('/drive_dynamics.js');
    const {makePassTraffic} = await import('/drive_passing.js');
    selectChassis('2025');
    const net = makeNet(), road = net.express, trip = new RoadTrip(net, 34, 'squall');
    const view = createView(document.querySelector('canvas'), net);
    view.traffic.reset(0);
    const capture = () => view.draw(trip, 0, true).getContext('2d').getImageData(0, 0, 640, 360);
    const rows = [];
    let previous, since = 0, first;
    for (let i = 0; i < 65 * 60; i++) {
        trip.tick(1/60, []);
        if (i % 15) continue;
        const name = trip.weather;
        if (name !== previous) {
            view.weather(name, Boolean(previous));
            since = i;
            previous = name;
        }
        const pixels = capture();
        first ??= pixels;
        // Labels are for evaluation only. Exclude the 1.5 s crossfade from
        // per-class statistics, but still test output ranges during transitions.
        rows.push([i - since >= 90 ? name : 'transition', score(pixels)]);
    }
    const paired = [];
    for (const [distance, dir, r, lead] of [
        [2170, 1, 6.1, 0], [2577, 1, 2.45, 0], [2923, -1, 2.45, 0],
        [3511, 1, 6.1, 0], [3870, -1, 2.45, 0], [2200, 1, 6.1, 25],
        [2770, 1, 6.1, 15], [3360, 1, 6.1, 40]
    ]) {
        const s = road.entry + distance, p = road.at(s, r * dir), c = trip.car;
        Object.assign(c, {x:p.x, y:p.y, z:p.z, yaw:p.yaw + (dir < 0 ? Math.PI : 0),
                          grade:p.grade * dir, dir, roadR:r * dir, roadS:s, v:30});
        if (lead) {
            const flow = makePassTraffic(road, c, false, lead), actors = flow(0, 0, c);
            Object.assign(actors[0], {v:30, tint:0x195db2});
            view.traffic.setEncounter(flow, actors, c);
        }
        for (const name of ['day','damp','rain','storm','water','night','wetnight']) {
            view.weather(name);
            trip.weather = name;
            paired.push([name, score(capture())]);
        }
    }
    const invalid = [null, {}, new ImageData(360,640), new Uint8Array(8)];
    for (const value of [0, 128, 255, 'gradient']) {
        const flat = new ImageData(640,360);
        for (let i = 0; i < flat.data.length; i += 4) {
            const shade = value === 'gradient' ? 215 - Math.floor(i / 2560) * .4 : value;
            flat.data[i] = flat.data[i+1] = flat.data[i+2] = shade;
            flat.data[i+3] = 255;
        }
        invalid.push(flat);
    }
    const blocked = new ImageData(first.data.slice(), 640, 360);
    blocked.data.fill(0, 160 * 2560, 195 * 2560);
    invalid.push(blocked);
    if (JSON.stringify(score(first.data)) !== JSON.stringify(rows[0][1]))
        throw Error('Identical pixels produced different readings after a scene change');
    return {rows, paired, invalid:invalid.map(score)};
}"""


def check(samples):
    readings = {}
    for label, result in samples:
        if label in ('night', 'wetnight'):
            assert not result['valid'], result
            continue
        for key in ('quality', 'visibility', 'water'):
            assert 0 <= result[key] <= 1, (label, result)
        assert result['valid'], (label, result)
        readings.setdefault(label, []).append(result)
    visibility, water = {}, {}
    for name, values in readings.items():
        if name == 'transition':
            continue
        visibility[name] = median(m['visibility'] for m in values)
        water[name] = median(m['water'] for m in values)
        print(name, len(values), 'visibility %.2f water %.2f' % (visibility[name], water[name]))
        if name in ('damp', 'rain', 'day'):
            assert max(m['water'] for m in values) < .55
    assert visibility['damp'] > visibility['storm'] + .15
    assert visibility['rain'] > visibility['water'] + .2
    assert water['water'] > .55 and water['storm'] < .45


def test_front_pixels():
    web = Path(__file__).resolve().parent / 'web'
    with ThreadingHTTPServer(('127.0.0.1', 0), partial(Static, directory=str(web))) as http:
        Thread(target=http.serve_forever, daemon=True).start()
        try:
            with sync_playwright() as pw:
                browser = pw.chromium.launch(channel='chrome', args=['--enable-unsafe-swiftshader'])
                page = browser.new_page()
                errors = []
                page.on('pageerror', lambda exc: errors.append(str(exc)))
                page.on('console', lambda msg: errors.append(msg.text) if msg.type == 'error' else None)
                page.route('**/favicon.ico', lambda route: route.fulfill(status=204))
                page.goto(f'http://127.0.0.1:{http.server_port}/drive.css')
                page.set_content('<canvas style="width:320px;height:180px"></canvas>')
                data = page.evaluate(SCRIPT)
                browser.close()
                assert not errors, errors
        finally:
            http.shutdown()
    assert all(not r['valid'] and r['quality'] == 0 for r in data['invalid'])
    assert len(data['rows']) == 260
    check(data['rows'])
    check(data['paired'])


if __name__ == '__main__':
    test_front_pixels()
