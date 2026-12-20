import json, tempfile, unittest
from pathlib import Path
from unittest.mock import patch
import city_runs as jobs
from city import TYPES,TICKS,compare,scenario,decide,world,overlap,observe

class CityTest(unittest.TestCase):
    def test_bounds(self):
        for invalid in [dict(start=-1),dict(count=0),dict(count=1.1),dict(count=True),dict(kind='oops'),
                        dict(start=2**31-1,count=2)]:
            with self.assertRaises(ValueError):jobs.parse(invalid)
        for invalid in ('../x','abc','1'*18,'1'*20):
            with self.assertRaises(ValueError):jobs.folder(invalid)
        with self.assertRaises(ValueError):jobs.replay(dict(seed=2,kind='bike',engine='old'))

    def test_signals_and_contacts(self):
        c=scenario(1005,'red')
        self.assertEqual([world(c,c['at']+d)[1] for d in (-.1,.2,1.1)],['green','yellow','red'])
        door=scenario(1015,'door')
        ego=(0,door['station'],0,0)
        self.assertFalse(overlap(ego,world(door,0)[0]))
        self.assertTrue(overlap(ego,world(door,5)[0]))
        self.assertFalse(overlap(ego,None))
        self.assertFalse(overlap(ego,world(scenario(1015,'ped'),0)[0]))
        self.assertEqual(observe(0,[0,0,10,0],(0,120,0,0,1,2,0),None)[1],None)

    def test_no_future_packets_and_reconstruct_decisions(self):
        for k in TYPES:
            d=jobs.replay(dict(kind=k,seed=1015));c=d['cfg']
            for mode in 'ab':
                rows=d[mode]['rows']
                self.assertLessEqual(len(rows),TICKS+1)
                self.assertEqual(rows[-1]['i'],d[mode]['times'].get('failure',TICKS))
                divert=False
                for i,f in enumerate(rows):
                    age=f['age']
                    if age is not None:
                        self.assertGreaterEqual(age,c['delay'])
                        self.assertEqual((i-age)%5,0)
                        self.assertFalse(c['gapStart']<=i-age<c['gapStart']+c['gap'])
                        src=rows[i-age]
                        visible=observe(i-age,src['ego'][:4],src['body'],src['light'])
                        self.assertEqual((f['seen'],f['seenLight']),visible[1:])
                    if i%5==0:
                        packet=None if age is None else (i-age,f['seen'],f['seenLight'])
                        goal,divert,why=decide(f['ego'][:4],packet,i,c['speed'],
                            c['station'] if k=='red' else None,mode=='b',divert)
                        self.assertEqual((round(goal,3),why,divert),(f['request'],f['reason'],f['divert']))
                    self.assertEqual(f['applied'],rows[i-c['lag']]['request'] if i>=c['lag'] else 0)

    def test_regression_and_counterfactual(self):
        d=jobs.replay(dict(kind='bike',seed=1064))
        self.assertEqual(d['tag'],'regression')
        self.assertEqual(d['b']['times']['failure'],303)
        self.assertEqual(d['checks']['capture'][2],'ok')
        self.assertEqual(d['checks']['lag'][2],'regression')
        self.assertEqual(jobs.compact(d),jobs.compact(compare(scenario(1064,'bike'))))
        self.assertEqual(jobs.compact(compare(scenario(1015,'ped')))[2],'fixed')

    def test_pause_restart(self):
        with tempfile.TemporaryDirectory() as tmp,patch.object(jobs,'STORE',Path(tmp)):
            cfg=jobs.parse(dict(count=4))
            path='1'*19
            p=iter(range(40))
            part=jobs.sweep(path,cfg,stop=lambda:next(p)==11)
            self.assertEqual(part['done'],11)
            done=jobs.sweep(path,cfg,resume=True)
            match=jobs.sweep('2'*19,cfg)
            self.assertEqual(match['rows'],done['rows'])
            self.assertEqual(len(done['rows']),28)
            self.assertEqual(len(jobs.history()),2)
            with self.assertRaises(ValueError):jobs.sweep(path,dict(cfg,start=10),resume=True)

    def test_archived_regressions(self):
        found=0
        for item in jobs.history():
            if item['cfg']['engine']!=jobs.FINGERPRINT:continue
            report=json.loads((jobs.folder(item['id'])/'summary.json').read_bytes())
            for r in report['rows']:
                if r[2]=='regression':
                    self.assertEqual(r,jobs.compact(compare(scenario(r[1],r[0]))))
                    found+=1
        if not found:self.skipTest('No saved regressions')

