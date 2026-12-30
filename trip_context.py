"""Join private driver recollections with measured events only for offline review."""
import hashlib
import json
import math
from pathlib import Path
import time

from recorder_paths import ROOT
import stop_pairs

NOTES = ROOT / 'private' / 'trip-notes'


def report_stamp(folder, cache, focus):
    """The report changes independently of expensive detector results."""
    digest = hashlib.sha256()
    digest.update(str((folder, cache.stat().st_mtime_ns, cache.stat().st_size)).encode())
    for path in (ROOT/'gpu_trip.html', ROOT/'gpu_replay.py', Path(__file__), Path(stop_pairs.__file__)):
        digest.update(path.read_bytes())
    notes = NOTES / (folder.name + '.json')
    if not focus and notes.is_file():
        digest.update(notes.read_bytes())
    return digest.hexdigest()


def _time(t, duration):
    if type(t) not in (int, float) or not 0 <= t <= duration or not math.isfinite(t):
        raise ValueError('时间超出原片范围')
    return t


def annotated_events(data, session, notes):
    """Join on exact motion anchor, never by ordinal position or nearest timestamp."""
    events = [dict(e) for e in data['events']]
    pairs = stop_pairs.pair_stops(events, data['gps'])
    for event in events:
        if event['peak'] in pairs:
            event['stop'] = pairs[event['peak']]
    if not notes:
        return events
    if notes['session'] != session or notes['sourceFrames'] != data['sourceFrames']:
        raise ValueError('行程或帧数不匹配')
    duration = data['duration']
    existing = {e['peak']:e for e in events}
    used = set()
    for item in notes['items']:
        t = _time(item['peak'], duration)
        if t in used or not item['label'].strip():
            raise ValueError('复核点重复或无标题')
        used.add(t)
        if 'window' in item:
            start,end = (_time(x,duration) for x in item['window'])
            if t in existing or not start <= t < end or end-start > 60:
                raise ValueError('补充片段时间无效')
            event = dict(start=start,end=end,peak=t,title='补充片段',detail=item['detail'])
            events.append(event)
            if item.get('native') is True:
                event['native'] = True
        else:
            event = existing.get(t)
            if event is None or event['title'] != item['motion']:
                raise ValueError('原选段已变化，请核对时间和运动标签')
        event['label'] = item['label']
        for k in ('driver','observation','hypothesis'):
            if item.get(k):
                if not isinstance(item[k],str):
                    raise ValueError('复核文字格式错误')
                event[k] = item[k]
        event['marks'] = [[_time(x,duration), str(label)] for x,label in item.get('marks',[])]
        if 'trace' in item:
            trace = item['trace']
            imu = [[_time(x,duration),float(y)] for x,y in trace['imu']]
            if (len(imu)<2 or not all(math.isfinite(y) for _,y in imu)
                    or not all(0 < b[0]-a[0] <= .15 for a,b in zip(imu,imu[1:]))
                    or imu[0][0] < event['start'] or imu[-1][0] > event['end']):
                raise ValueError('IMU 局部曲线不连续或超出复核区间')
            flashes = [[_time(a,duration),_time(b,duration)] for a,b in trace['flashes']]
            crossing = _time(trace['crossing'],duration)
            if (not imu[0][0] <= crossing <= imu[-1][0] or
                    not all(imu[0][0] <= a < b <= imu[-1][0] for a,b in flashes)):
                raise ValueError('标记超出局部曲线')
            event['trace'] = dict(imu=imu,flashes=flashes,crossing=crossing)
        if item.get('featured') is True:
            event['featured'] = True
    return sorted(events, key=lambda e:e['peak'])


def missing_frames(video, windows, known, detector):
    """Decode only marked intervals. Grid samples already present are reused by exact PTS."""
    import av
    with av.open(str(video)) as media:
        stream = media.streams.video[0]
        stream.thread_type = 'AUTO'
        stream.thread_count = 3
        for start,end in windows:
            media.seek(int(start/stream.time_base),stream=stream)
            for frame in media.decode(stream):
                t = round(float(frame.pts*frame.time_base),6)
                if t >= end:
                    break
                if t < start or t in known:
                    continue
                rgb = frame.reformat(width=640,height=360,format='rgb24',interpolation='AREA').to_ndarray()
                boxes,lines = detector.infer(rgb)
                known.add(t)
                yield [t,boxes,lines]


def decorate(data, folder, destination, get_detector, focus, atomic):
    if focus or not data.get('events'):
        return data
    notes = NOTES / (folder.name + '.json')
    try:
        spec = json.loads(notes.read_text(encoding='utf-8-sig')) if notes.is_file() else None
        events = annotated_events(data, folder.name, spec)
    except (KeyError, TypeError, ValueError, AttributeError) as exc:
        print(f'行程 {folder.name} 的附注未加载，保留自动选段。{exc}', flush=True)
        events = annotated_events(data, folder.name, None)
    report = dict(data,events=events,session=folder.name)
    windows = [[e['start'],e['end']] for e in events if e.get('native')]
    if not windows:
        return report
    # Written separately so a changed note never dirties the base analysis.
    cache = destination/'extra-frames.json'
    extra = {}
    if cache.is_file():
        try:
            extra = json.loads(cache.read_text(encoding='utf8'))
        except ValueError:
            pass
    if not isinstance(extra,dict) or extra.get('key') != data['key'] or extra.get('windows') != windows:
        detector = get_detector()
        started = time.perf_counter()
        known = {row[0] for row in data['rows']}
        fresh = list(missing_frames(folder/'camera.mp4',windows,known,detector))
        extra = dict(key=data['key'],windows=windows,rows=fresh,audit=detector.audit,
                     seconds=round(time.perf_counter()-started,2))
        atomic(cache,json.dumps(extra,separators=(',',':'),allow_nan=False))
        print('原帧补充复核',folder.name,len(fresh),'帧',flush=True)
    report['rows'] = sorted(data['rows']+extra['rows'],key=lambda r:r[0])
    report['extraFrames'] = len(extra['rows'])
    report['seconds'] = data['seconds'] + extra['seconds']
    return report
