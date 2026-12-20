"""Offline link review for one extracted ADAS Recorder session. Python 3.10+.

    python -B -X utf8 obd_review.py --demo
    python -B -X utf8 obd_review.py PATH_TO_SESSION [--out DIRECTORY]

No coordinates, raw timestamps, device names or session identifiers are exported.
Rates are based on valid replies, not the requested poll interval.
"""
import argparse
from bisect import bisect_left, bisect_right
from collections import Counter
import csv
import json
import os
import re
import shutil
from math import isfinite
from pathlib import Path
from tempfile import TemporaryDirectory
from zipfile import BadZipFile, ZipFile


ROOT = Path(__file__).resolve().parent
HEADER = 'sent_ns,received_ns,connection,pid,signal,value,unit,status'.split(',')
NS = 1_000_000_000
BINS = 56
CHANNELS = {
    '0D': ('speed', 'km/h', 255),
    '0C': ('rpm', 'rpm', 16383.75),
    '49': ('pedal_d', '%', 100),
    '4A': ('pedal_e', '%', 100),
    '4B': ('pedal_f', '%', 100),
    '5A': ('pedal_relative', '%', 100),
    '11': ('throttle', '%', 100),
}
LINK_EVENTS = {'connecting', 'connected', 'disconnected', 'timeout', 'permission_denied',
               'bluetooth_off', 'unavailable', 'stopped', 'io_error', 'unsupported'}
ERRORS = {'timeout', 'no_data', 'stopped', 'io_error', 'error', 'invalid', 'invalid_response',
          'parse_error', 'ambiguous', 'negative', 'malformed', 'unsupported', 'bus_error'}


def local_file(directory, name):
    # Metadata is descriptive only. Do not follow paths from the session or links.
    path = directory / name
    if path.is_symlink() or path.resolve().parent != directory:
        raise ValueError(f'{name} 必须位于会话目录内')
    return path


def ns(value):
    if isinstance(value, str) and value.isascii() and value.isdecimal() and len(value) <= 19:
        value = int(value)
    return value if type(value) is int and 0 <= value < 2**63 else None


def percentile(ordered, p):
    if not ordered:
        return None
    i = (len(ordered)-1)*p
    k = int(i)
    return round(ordered[k]+(ordered[min(k+1,len(ordered)-1)]-ordered[k])*(i-k), 3)


def summarize(pid, requests, span, runtime):
    # Requests are already in recorder order. Only within-connection pairs
    # enter the cadence calculation. A reconnection still counts as a gap.
    good = [(rx, conn, val, (rx-tx)/1e6) for tx,rx,conn,val,status in requests if status == 'ok']
    gaps = [b[0]-a[0] for a,b in zip(good,good[1:])]
    local = [gap for gap,a,b in zip(gaps,good,good[1:]) if a[1] == b[1]]
    rtt = sorted(s[3] for s in good)
    values = [s[2] for s in good]
    bins = [[0,0] for _ in range(BINS)]
    lo,hi = span
    for _,rx,_,_,status in requests:
        bucket = min(BINS-1,(rx-lo)*BINS//max(hi-lo,1))
        bins[bucket][status != 'ok'] += 1
    return {
        'signal': CHANNELS[pid][0], 'unit': CHANNELS[pid][1],
        'attempts': len(requests), 'successes': len(good),
        'failures': dict(Counter(row[-1] for row in requests if row[-1] != 'ok')),
        'minimum': min(values, default=None), 'maximum': max(values, default=None),
        'full_hz': len(good)/runtime if runtime and requests else None,
        'interval_hz': len(local)*NS/sum(local) if local else None,
        'p50_rtt_ms': percentile(rtt,.50), 'p95_rtt_ms': percentile(rtt,.95),
        'max_gap_s': max(gaps)/NS if gaps else None,
        'max_same_connection_gap_s': max(local)/NS if local else None,
        'cross_connection_gaps': len(gaps)-len(local),
        'bins': bins if requests else [],
    }


def coverage(path, replies, column, tolerance_ms, kind=None):
    """Fraction of successful receptions near at least one actual sensor sample."""
    if not replies or not path.is_file():
        return None
    # Difference array keeps the extra space proportional to OBD samples,
    # independent of IMU rate. Never interpolate across a sensor outage.
    delta = [0]*(len(replies)+1)
    tolerance = tolerance_ms*1_000_000
    count = 0
    with path.open(encoding='utf-8-sig',newline='') as f:
        for row in csv.DictReader(f):
            if kind and row.get('type') != kind:
                continue
            stamp = ns(row.get(column))
            if stamp is not None:
                count += 1
                delta[bisect_left(replies,stamp-tolerance)] += 1
                delta[bisect_right(replies,stamp+tolerance)] -= 1
    active = matched = 0
    for difference in delta[:-1]:
        active += difference
        matched += active > 0
    return {'tolerance_ms':tolerance_ms, 'samples':count, 'matched':matched,
            'fraction':matched/len(replies) if count else None}


def read_session(directory):
    directory = Path(directory).resolve()
    metadata = json.loads(local_file(directory,'session.json').read_text(encoding='utf-8-sig'))
    if not isinstance(metadata,dict) or metadata.get('obdSchema',1) != 1:
        raise ValueError('无法识别会话或 OBD 格式版本')
    start = ns(metadata.get('startedElapsedNs'))
    stop = ns(metadata.get('obdStoppedElapsedNs'))
    complete = (start is not None and stop is not None and stop > start
                and metadata.get('obdComplete', True) is True)
    source = local_file(directory,'obd.csv')
    events = Counter()
    attempts = set()
    connected = set()
    channels = {pid:[] for pid in CHANNELS}
    advertised = {pid:set() for pid in CHANNELS}
    replies = []
    invalid = 0
    first = last = None
    prior_connection = 0
    if source.is_file() and source.stat().st_size:
        with source.open(encoding='utf-8-sig',newline='') as f:
            rows = csv.reader(f)
            if next(rows,[]) != HEADER:
                raise ValueError('obd.csv 的表头与版本 1 不符')
            for row in rows:
                if len(row) != len(HEADER):
                    invalid += 1
                    continue
                sent,received,connection,pid,signal,value,unit,status = row
                tx,rx,conn = ns(sent),ns(received),ns(connection)
                if (tx is None or rx is None or not conn or rx < tx or conn < prior_connection
                        or not status or (last is not None and rx < last)
                        or (start is not None and tx < start) or (complete and rx > stop)):
                    invalid += 1
                    continue
                if first is None:
                    first = tx
                last,prior_connection = rx,conn
                attempts.add(conn)
                if signal == 'link' and not pid:
                    events[status if status in LINK_EVENTS else 'other'] += 1
                    if status == 'connected':
                        connected.add(conn)
                    continue
                if not pid and signal.startswith('pid_'):
                    key = signal[4:]
                    if key in CHANNELS and status in ('supported','unsupported','unknown'):
                        advertised[key].add(status)
                    else:
                        invalid += 1
                    continue
                if pid not in CHANNELS:  # adapter setup and support bitmap queries
                    invalid += int(status == 'ok')
                    continue
                expected,dimension,maximum = CHANNELS[pid]
                number = None
                if status == 'ok':
                    try:
                        number = float(value)
                    except ValueError:
                        number = None
                    if (signal != expected or unit != dimension or number is None or
                            not isfinite(number) or not 0 <= number <= maximum or
                            (channels[pid] and rx == channels[pid][-1][1])):
                        invalid += 1
                        continue
                    replies.append(rx)
                    connected.add(conn)
                elif status not in ERRORS:
                    status = 'other'
                channels[pid].append((tx,rx,conn,number,status))
    if not source.is_file():
        state = 'missing' if metadata.get('obdCsv') else 'absent'
    elif first is None:
        state = 'invalid' if invalid else 'empty'
    elif replies:
        state = 'data'
    elif connected:
        state = 'no_replies'
    else:
        state = 'no_link'
    span = (start,stop) if complete else (first or 0,last or 0)
    runtime = (stop-start)/NS if complete else None
    return {
        'schema':'roadlab.obd.review.1', 'synthetic':metadata.get('obdSynthetic') is True,
        'incomplete':metadata.get('obdComplete') is False,
        'transport':metadata.get('obdTransport') if metadata.get('obdTransport') in ('BLE','SPP') else None,
        'state':state, 'duration_s':runtime, 'plot_span_s':(span[1]-span[0])/NS,
        'connections_attempted':len(attempts), 'connections_with_link':len(connected),
        'link_events':dict(events), 'rejected_rows':invalid, 'successes':len(replies),
        'channels':{pid:dict(summarize(pid,rows,span,runtime),
                            advertised=sorted(advertised[pid])) for pid,rows in channels.items()},
        'nearby':{
            'gps':coverage(local_file(directory,'gps.csv'),replies,'location_elapsed_ns',600),
            'accel':coverage(local_file(directory,'imu.csv'),replies,'sensor_timestamp_ns',50,'accel'),
            'gyro':coverage(local_file(directory,'imu.csv'),replies,'sensor_timestamp_ns',50,'gyro'),
        },
    }


def read_input(source):
    """Accept an original session or one Recorder export. Never unpack media or user paths."""
    source = Path(source)
    if source.is_dir():
        return read_session(source)
    if source.suffix.lower() != '.zip':
        raise ValueError('请选择会话目录或手机导出的 ZIP')
    limits = {'session.json': 4, 'obd.csv': 128, 'gps.csv': 64, 'imu.csv': 1024}
    with ZipFile(source) as archive, TemporaryDirectory() as tmp:
        parents = set()
        records = {}
        for item in archive.infolist():
            parent,_,name = item.filename.rpartition('/')
            if name not in limits:
                continue
            # Standard export has one YYYYMMDD_HHMMSS folder. Also accept a flat ZIP.
            if (parent and not re.fullmatch(r'[0-9]{8}_[0-9]{6}',parent)) or item.filename.startswith('/'):
                raise ValueError('压缩包中存在非标准会话路径')
            if item.file_size > limits[name]*1024*1024 or (item.flag_bits & 1):
                raise ValueError('会话文件过大或加密，请使用已解压的会话目录')
            parents.add(parent)
            if name in records or len(parents)>1:
                raise ValueError('一次只能导入一组会话，请检查是否有重复文件')
            records[name] = item
        if 'session.json' not in records:
            raise ValueError('压缩包中未找到 session.json')
        required = limits if 'obd.csv' in records else ['session.json']
        for name in required:
            if name not in records:
                continue
            with archive.open(records[name]) as src, (Path(tmp)/name).open('xb') as dest:
                shutil.copyfileobj(src,dest,1024*1024)
        return read_session(tmp)


def demo():
    """Deterministic synthetic traffic through the exact same file reader."""
    with TemporaryDirectory() as tmp:
        p = Path(tmp)
        (p/'session.json').write_text(json.dumps(dict(obdSynthetic=True,obdSchema=1,obdCsv='obd.csv',
            startedElapsedNs=0,obdStoppedElapsedNs=56*NS)),encoding='utf-8')
        with (p/'obd.csv').open('w',encoding='utf-8',newline='') as f:
            log = csv.writer(f)
            log.writerow(HEADER)
            for conn,begin,end in [(1,0,23),(2,29,56)]:
                log.writerow([begin*NS,begin*NS,conn,'','link','','','connecting'])
                log.writerow([begin*NS,(begin+1)*NS,conn,'','link','','','connected'])
                for pid in CHANNELS:
                    state = 'supported' if pid in ('0D','0C','49','11') else 'unsupported'
                    log.writerow([(begin+1)*NS,(begin+1)*NS,conn,'','pid_'+pid,'','',state])
                for sec in range(begin+1,end):
                    for slot,pid in enumerate(('0D','0C','49','11','49')):
                        tx = sec*NS+slot*200_000_000
                        rx = tx+(60+(sec*13+slot*17)%120)*1_000_000
                        status = 'no_data' if pid == '11' and 36<=sec<41 else 'ok'
                        value = {'0D':sec%33,'0C':900+sec*12,'49':(sec*3)%37,'11':sec%20+5}[pid]
                        signal,unit,_ = CHANNELS[pid]
                        log.writerow([tx,rx,conn,pid,signal,value if status=='ok' else '',unit,status])
                log.writerow([end*NS,end*NS,conn,'','link','','','disconnected' if conn==1 else 'stopped'])
        (p/'gps.csv').write_text('location_elapsed_ns\n'+''.join(f'{i*NS}\n' for i in range(56)),encoding='utf-8')
        (p/'imu.csv').write_text('sensor_timestamp_ns,type\n'+''.join(
            f'{i*25_000_000},{kind}\n' for i in range(56*40) for kind in ('accel','gyro')),encoding='utf-8')
        return read_session(p)


def write_report(result, destination):
    destination.mkdir(parents=True,exist_ok=True)
    summary = json.dumps(result,allow_nan=False,ensure_ascii=False,indent=2)
    template = (ROOT/'obd_report.html').read_text(encoding='utf-8')
    page = template.replace('/*SUMMARY*/null',summary.replace('<','\\u003c'))
    for name,content in [('summary.json',summary),('index.html',page)]:
        path = local_file(destination.resolve(),name)
        path.write_text(content,encoding='utf-8')


def main():
    cli = argparse.ArgumentParser(description='读取单次采集目录，生成本地 OBD 链路报告')
    cli.add_argument('session',type=Path,nargs='?',help='手机导出的 ZIP 或已解压的会话目录')
    cli.add_argument('--demo',action='store_true',help='用合成数据演示一次断线与重连')
    cli.add_argument('--pick',action='store_true',help='选择手机导出的 ZIP')
    cli.add_argument('--open',action='store_true',help='完成后在默认浏览器打开本地报告')
    cli.add_argument('--out',type=Path,help='输出目录，默认 build/obd，演示默认 build/obd/demo')
    args = cli.parse_args()
    if sum(map(bool, (args.demo,args.session,args.pick))) != 1:
        cli.error('请选择会话目录、ZIP 或 --demo')
    if args.pick:
        from tkinter import Tk, filedialog
        window = Tk()
        window.withdraw()
        selected = filedialog.askopenfilename(title='选择 ADAS Recorder 导出的单次行程',
                                              filetypes=[('ADAS Recorder','*.zip')])
        window.destroy()
        if not selected:
            return
        args.session = Path(selected)
    out = args.out or ROOT/'build'/'obd'/('demo' if args.demo else '')
    if args.session and out.resolve().is_relative_to(args.session.resolve()):
        cli.error('输出目录必须位于原始会话目录外')
    try:
        result = demo() if args.demo else read_input(args.session)
        write_report(result,out)
    except (OSError,ValueError,csv.Error,BadZipFile,NotImplementedError) as e:
        cli.error(str(e))
    print('合成演示' if result['synthetic'] else '会话报告', '· 有效回包',result['successes'],
          '· 跳过异常行',result['rejected_rows'])
    print(out/'index.html')
    print(out/'summary.json')
    if args.open:
        page = (out/'index.html').resolve()
        if os.name == 'nt':
            os.startfile(page)
        else:
            import webbrowser
            webbrowser.open(page.as_uri())


if __name__ == '__main__':
    main()
