"""Publish a local whole-trip flow review from completed Daily caches. No inference."""
import argparse
import json
import os
from pathlib import Path
import webbrowser
from urllib.parse import quote

import flow_route
import flow_release
import flow_visibility
import anticipation_report
import lamp_review
from gpu_replay import DAY, OUTPUT, ROOT, SESSIONS, atomic, key
from merge_signal import regular_rows
from traffic_flow import analyze, passage, SPAN


def completed(cache,version=None,*,lights=False):
    folder = SESSIONS / cache.parent.name
    if not DAY.fullmatch(folder.name) or not (folder/'camera.mp4').is_file():
        return None
    try:
        data = json.loads(cache.read_bytes())
        if not data.get('rows') or data.get('key') != key(folder, []):
            raise ValueError('Daily 缓存过期或不完整')
        trip = analyze(data)
    except (OSError, KeyError, ValueError, TypeError, AttributeError) as exc:
        print(f'跳过 {folder.name}，{exc}')
        return None
    try:
        video = quote(Path(os.path.relpath(folder/'camera.mp4', OUTPUT)).as_posix())
    except ValueError:
        video = (folder/'camera.mp4').as_uri()
    trip.update(id=folder.name, video=video, daily=(cache.parent/'index.html').is_file())
    if version:
        trip['_research']=anticipation_report.review(cache,data,trip,version)
        # Post-selection only. Do not put future box tracks into the
        # camera-only cache or let them influence which examples are paired.
        rows=list(regular_rows(data['rows']))
        flow_visibility.review(rows,trip['_research'])
        flow_release.review(rows,trip['_research'])
        try:
            trip['_research']['lamps']=lamp_review.build(cache,data,trip,lamp_review.version(version),
                                                        extract=lights)
        except (ValueError,ImportError,RuntimeError,OSError) as exc:
            print(folder.name,'跳过灯光复核，保留原有分析',exc,flush=True)
    return trip


def compare(trips):
    traces = {t['id']: flow_route.load(SESSIONS/t['id']) for t in trips}
    for trip in trips:
        name = trip['id']
        for i in trip['picks']:
            window = trip['wins'][i]
            start = window['start']
            window['pairs'] = []
            for other in trips:
                dest = other['id']
                if name[:8] == dest[:8]:
                    continue
                match = flow_route.match(traces[name], start, start+SPAN, traces[dest])
                if match:
                    detail = passage(other,match['start'],match['end'])
                    if detail:
                        window['pairs'].append(dict(id=dest, road=match['metres'], profile=match['profile'],
                                                    samples=match['samples'], window=detail))


def publish(*,lights=False):
    trips = []
    version = anticipation_report.source_version()
    for cache in sorted(OUTPUT.glob('*/analysis.json')):
        trip = completed(cache,version,lights=lights)
        if trip:
            trips.append(trip)
    if not trips:
        return None
    compare(trips)
    anticipation_report.publish(trips,OUTPUT)
    for t in trips:
        del t['_times']
    template = (ROOT/'flow.html').read_text(encoding='utf8')
    if template.count('/*REPORT*/null') != 1:
        raise ValueError('全程通行模板缺少数据入口')
    raw = json.dumps(trips, ensure_ascii=False, separators=(',',':'), allow_nan=False)
    page = OUTPUT/'flow.html'
    atomic(page,template.replace('/*REPORT*/null', raw.replace('<','\\u003c')))
    # Only link completed ordinary reports after the target is available.
    for t in trips:
        index = OUTPUT/t['id']/'index.html'
        if t['daily']:
            html = index.read_text(encoding='utf8')
            if '<!--FLOW-->' in html:
                link = f'<a href="../flow.html#{t["id"]}">全程通行 ↗</a>'
                atomic(index,html.replace('<!--FLOW-->',link,1))
        print(t['id'], '全程采样', t['frames'], '帧，稳速多车', len(t['picks']), '段，另日对照',
              sum(bool(t['wins'][i]['pairs']) for i in t['picks']), '段')
    print('全程通行报告',page,flush=True)
    return page


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description='复用本机已完成的 Daily 行程，复盘全程通行')
    parser.add_argument('--open',action='store_true')
    parser.add_argument('--lights',action='store_true',help='从本机原片补齐缺失的灯区统计')
    args = parser.parse_args()
    path = publish(lights=args.lights)
    if not path:
        raise SystemExit('没有完整分析与对应原片。请先运行 RoadLab-Daily.cmd。')
    if args.open:
        webbrowser.open(path.as_uri())
