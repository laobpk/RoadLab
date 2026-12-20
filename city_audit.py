"""Rerun a saved batch and isolate every B-only failure for offline review."""
import argparse, csv, json
from collections import Counter
from city import TYPES, LABELS, scenario, compare
from city_runs import TAGS, FINGERPRINT, folder, history, compact, replay

def audit(run):
    root=folder(run)
    saved=json.loads((root/'summary.json').read_bytes())
    cfg=saved['cfg']
    if cfg['engine']!=FINGERPRINT:raise ValueError('引擎已改变，无法核对原批次')
    if len(saved['rows'])!=saved['done'] or saved['done']!=saved['total']:raise ValueError('请先完成批次')
    counts=Counter()
    tests=['capture','delay','lag','ideal']
    records=[]
    kinds=TYPES if cfg['kind']=='all' else [cfg['kind']]
    if len(kinds)*cfg['count']!=saved['total']:raise ValueError('场景总数不一致')
    for index,row in enumerate(saved['rows']):
        k,seed,tag=row[:3]
        if k!=kinds[index%len(kinds)] or seed!=cfg['start']+index//len(kinds):
            raise ValueError('种子序列不一致')
        match=compare(scenario(seed,k))
        if compact(match)!=row:raise ValueError(f'复跑结果不一致 {k} {seed}')
        counts[k,tag]+=1
        if tag!='regression':continue
        d=replay(dict(kind=k,seed=seed))
        c=d['cfg']
        cases=[d['checks'][name][7] or 'ok' for name in tests]
        records.append([k,seed,row[7],row[8]/50,row[9],c['delay']*20,c['lag']*20,c['gap']*20,
                        *cases,f'http://127.0.0.1:18798/city.html#{run}/{k}/{seed}/b'])
    for tag in TAGS:
        if sum(counts[k,tag] for k in kinds)!=saved['counts'].get(tag,0):raise ValueError('计数不一致')
    with (root/'regressions.csv').open('w',encoding='utf-8-sig',newline='') as f:
        writer=csv.writer(f)
        writer.writerow(['kind','seed','failure','time_s','speed_mps','delivery_ms','actuation_ms','drop_ms',
                         'no_drop','no_delivery_delay','no_actuation_delay','no_delays_or_drops','replay'])
        writer.writerows(records)
    report=[f'# 城市对照复验 · {run}', '',
            f"引擎 {FINGERPRINT}。重新计算 {saved['done']} 组，逐组核对两套策略的事件类别、首个失败时刻、末速和纵向进度，全部一致。",
            '', '| 场景 | 均通过 | 仅 A 失败 | 均失败 | 仅 B 失败 |',
            '|---|---:|---:|---:|---:|']
    for k in kinds:
        report.append('| '+LABELS[TYPES.index(k)]+' | '+' | '.join(str(counts[k,t]) for t in TAGS)+' |')
    report.append('| 总计 | '+' | '.join(str(saved['counts'].get(t,0)) for t in TAGS)+' |')
    report.extend(['','## 仅 B 失败的案例','','下表每列均为单独重新计算的 B 策略结果。每个链接打开本机对应的原始场景。','',
                   '| 回放 | 首次失败 | 无丢帧 | 无交付延迟 | 无执行延迟 | 三项清零 |','|---|---:|---:|---:|---:|---:|'])
    for row in records:
        name=f'{LABELS[TYPES.index(row[0])]} #{row[1]}'
        cells=['通过' if key=='ok' else '失败' for key in row[8:12]]
        report.append(f'| [{name}]({row[-1]}) | {row[3]:.2f} s | ' + ' | '.join(cells)+' |')
    report.extend(['','筛查样本刻意围绕冲突时刻生成。通过仅表示在九秒测试窗口内没有触发失败规则。事件标记和单项重跑不能替代因果证明。'])
    (root/'audit.md').write_text('\n'.join(report)+'\n',encoding='utf8')
    print(root/'audit.md',len(records),'regressions')

if __name__=='__main__':
    p=argparse.ArgumentParser()
    p.add_argument('run',nargs='?')
    arg=p.parse_args().run
    audit(arg or history()[0]['id'])

