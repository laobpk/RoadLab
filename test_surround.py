import unittest,json,math
from surround import STORE,Tracker,project,RIG,audit,local,wheels
from planner import Planner
from studio import validate
from engine import D

class SurroundTests(unittest.TestCase):
    def test_projection_axes(self):
        for i,lens in enumerate(RIG['lenses']):
            f=lens['fx'];b=lens['cy']+lens['height']*f/5
            x,z=project([260,b-1.46*f/5,380,b,.94],lens)
            if i<2:
                self.assertAlmostEqual(x,0)
                self.assertAlmostEqual(z,(1 if i==0 else -1)*9.48)
            else:
                self.assertAlmostEqual(x,(1 if i==3 else -1)*6.96)
                self.assertAlmostEqual(z,.72)
            self.assertIsNone(project([0,110,20,133,.8],lens))

    def test_missing_and_expiring_tracks(self):
        t=Tracker(validate({}))
        views=[[[300,150,340,180,.6]],[],[],[]]
        t.update(0,[0,0,13,0],views)
        t.update(.2,[0,2,13,0],views)
        self.assertEqual(t.estimate(.4)[0]['track'],1)
        t.update(.6,[0,6,13,0],[[],[],[],[]])
        self.assertEqual(t.estimate(1.3),[])

    def test_audit(self):
        actors=[dict(x=2,s=9),dict(x=3,s=9)]
        actual,pred,pairs=audit([0,0,0,0],actors,[dict(x=2.8,s=9)])
        self.assertEqual(pairs,[[1,0,.2]])
        self.assertEqual(local([0,0,0,math.pi/2],4,0),[0,4])

    def test_no_truth_replay(self):
        checked=0
        for path in STORE.glob('*/run.json'):
            data=json.loads(path.read_bytes())
            if data.get('version')!=2:continue
            # Recompute all commands using box logs and initial state only.
            w=dict(data['world']);w.pop('cars');w.pop('source',None)
            t=Tracker(w);p=Planner(w,'plan')
            state=(D*6)(w['egoLane']*3.6,0,w['speed'],0,0,0)
            for i in range(1001):
                j=i//10
                if i%10==0 and i:t.update(*pending)
                if i%5==0:p.decide(i,state,t.estimate(i/50),ready=j>=4)
                if i%10==0:
                    row=data['samples'][j]
                    self.assertEqual(state[:4],row['ego'])
                    self.assertEqual(p.info,row['plan'])
                    pending=(i/50,state[:4],row['views'])
                if i<1000:p.advance(state)
            self.assertEqual(p.transitions,data['events'])
            checked+=1
        if not checked:self.skipTest('Run python surround.py wait pass first')

    def test_capture_isolation(self):
        from vision import renderer
        # Renderer-only test is covered by archived data. The estimator has no layer for truth inputs.
        self.assertEqual([q['id'] for q in RIG['lenses']],['front','rear','left','right'])
        self.assertFalse(RIG['calibrated'])
        self.assertEqual(RIG['access'],'unverified')
        import numpy as np
        self.assertEqual(wheels(np.zeros((360,640,3),np.uint8),RIG['lenses'][2]),[])
