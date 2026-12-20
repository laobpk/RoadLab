import json, unittest
from faults import Health, mask, config, DEFAULT, STORE, CAMS
from planner import Planner
from surround import Tracker
from engine import D

class FaultTests(unittest.TestCase):
    def test_invalid(self):
        for kw in [dict(kind='x'),dict(camera='hood'),dict(start=5,end=5),dict(end=51),
                   dict(end=True),dict(case='future'),dict(start=-1),dict(end=1.5)]:
            with self.assertRaises(ValueError):config(kw)

    def test_schedule(self):
        cfg,_=config(dict(start=3,end=6,camera='left'))
        self.assertEqual(mask(cfg,2),[False]*4)
        self.assertEqual(mask(cfg,3),[False,False,True,False])
        self.assertEqual(mask(cfg,6),[False]*4)
        cfg,_=config(dict(camera='all',kind='pulse',start=1,end=10))
        self.assertEqual([n for n in range(50) if all(mask(cfg,n))],[1,4,7])
        self.assertFalse(any(mask(dict(cfg,kind='clean'),1)))

    def test_duplicate_blank_and_recovery(self):
        h=Health()
        for n in range(4):h.receive(n,[n]*4)
        self.assertTrue(h.ready)
        self.assertEqual(h.receive(4,[3,None,4,5]),[False,False,True,False])
        self.assertTrue(h.degraded)
        for n in range(5,8):
            h.receive(n,[n]*4)
            self.assertFalse(h.ready)
        h.receive(8,[8]*4)
        self.assertTrue(h.ready)
        self.assertFalse(h.degraded)
        self.assertEqual(h.recovery,1.8)

    def test_commit_window(self):
        _,w=config(DEFAULT)
        for offset,mode in [(-.4,'abort'),(-1.5,'pass')]:
            p=Planner(w,'plan')
            p.begin('pass',0,0,16,-1)
            p.decide(50,[offset,0,16,0],[],ready=False,blind=True,front_lost=True)
            self.assertEqual(p.active,mode)
            self.assertLessEqual(p.cmd,-2)

    def test_reconstruct_from_delivered_boxes(self):
        checked=0
        for path in STORE.glob('*/run.json'):
            d=json.loads(path.read_bytes())
            if d['version']!=1:continue
            road={k:v for k,v in d['world'].items() if k not in ('cars','source')}
            if d['cfg']['kind']=='clean':
                self.assertEqual(d['a']['score'],d['b']['score'])
                for a,b in zip(d['a']['rows'],d['b']['rows'],strict=True):
                    self.assertEqual({k:v for k,v in a.items() if k!='image'},
                                     {k:v for k,v in b.items() if k!='image'})
            for key in 'ab':
                branch=d[key]
                plan=Planner(road,'plan')
                tracker=Tracker(road)
                state=(D*6)(road['egoLane']*3.6,0,road['speed'],0,0,0)
                h=Health()
                for i in range(501):
                    if i%10==0:
                        j=i//10
                        row=branch['rows'][j]
                        self.assertEqual(state[:4],row['ego'])
                        if j:
                            ok=h.receive(j-1,row['stamps'])
                            for valid,boxes in zip(ok,row['views'],strict=True):
                                if not valid:self.assertFalse(boxes)
                            tracker.update((j-1)/5,last,row['views'])
                        last=state[:4]
                        self.assertEqual(row['good'],h.good)
                    if i%5==0:
                        plan.decide(i,state,tracker.estimate(i/50),ready=h.ready if key=='b' else i>=40,
                                    blind=key=='b' and h.degraded,front_lost=key=='b' and not h.good[0] and i>=10)
                    if i%10==0:self.assertEqual(plan.info,row['plan'])
                    if i<500:plan.advance(state)
                self.assertEqual(plan.transitions,branch['events'])
                self.assertEqual(h.rejected,branch['score']['rejected'])
                checked+=1
        if not checked:self.skipTest('Run python faults.py for replay verification')

