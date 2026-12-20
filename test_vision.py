import json, unittest, hashlib
from vision import CAMERA, STORE, RangeEstimator, Perception, configure, encode_log
from engine import simulate
from vision_jobs import resource

class VisionTests(unittest.TestCase):
    def test_no_hidden_truth(self):
        @CAMERA
        def miss(t,ego,target,out):
            return 0
        rows=simulate(dict(scene='cut'),camera=miss)
        self.assertTrue(all(r[10:14]==[-1,0,0,2] for r in rows))
        self.assertTrue(all(r[-1]==-2.5 for r in rows[40:]))
        self.assertNotEqual(rows,simulate(dict(scene='cut')))

    def test_delay_and_miss(self):
        @CAMERA
        def probe(t,ego,target,out):
            if t==0:
                out[0],out[1],out[2]=0,11,3
                return 1
            return 0
        rows=simulate(dict(delay=200),camera=probe)
        self.assertEqual(rows[9][10],-1)
        self.assertEqual(rows[10][12],11)
        self.assertEqual(rows[10][-1],-8)
        self.assertEqual(rows[14][12],11)
        self.assertEqual(rows[15][10],-1)
        self.assertEqual(rows[15][13],2)
        @CAMERA
        def bad(t,ego,target,out):
            out[1]=float('nan')
            return 1
        with self.assertRaises(ValueError):simulate({},camera=bad)

    def test_geometry(self):
        est=RangeEstimator()
        def box(gap):
            return [[320-437/gap,160,320+437/gap,160+705/gap,.9]]
        self.assertAlmostEqual(est.estimate(0,box(25))['gap'],25)
        self.assertAlmostEqual(est.estimate(1,box(20))['closing'],5)
        self.assertIsNone(est.estimate(1.2,[]))
        self.assertEqual(est.estimate(1.4,box(13))['closing'],0)
        self.assertIsNone(est.estimate(1.7,box(2)))
        self.assertIsNone(resource('../server.py'))
        with self.assertRaises(ValueError):configure(dict(profile='custom',times=[[1,.5]]))

    def test_cached_runs(self):
        files=sorted(STORE.glob('*/run.json'))
        if not files:self.skipTest('No local runs')
        for p in files:
            run=json.loads(p.read_bytes())
            samples=run['samples']
            self.assertEqual(len(samples),run['score']['samples'])
            self.assertEqual([encode_log(s) for s in samples],[json.loads(r) for r in (p.parent/'perception.jsonl').read_bytes().splitlines()])
            for s in samples:
                self.assertEqual(s['sha256'],hashlib.sha256((p.parent/s['image']).read_bytes()).hexdigest())
                if s['masked']: self.assertIsNone(s['hit'])
            j=0
            for i,r in enumerate(run['frames']):
                while j<len(samples) and samples[j]['b']<=i/50+1e-9: j+=1
                s=samples[j-1] if j else None
                hit=s and s['hit']
                if hit:
                    self.assertAlmostEqual(r[10],i/50-s['a'])
                    self.assertEqual(r[12],hit['gap'])
                    self.assertEqual(r[11],hit['x'])
                else:self.assertEqual(r[10],-1)

    def test_model(self):
        import numpy as np
        net=Perception()
        pred=net.infer(np.zeros((360,640,3),np.uint8),.35)
        self.assertFalse(pred['boxes'])
        with self.assertRaises(ValueError):net.infer(np.zeros((640,360,3),np.uint8),.35)
        for p in STORE.glob('*/run.json'):
            run=json.loads(p.read_bytes())
            if run['cfg']['scene']!='cut' or run['threshold']!=.35:continue
            sample=run['samples'][0]
            im=net.cv.imdecode(np.frombuffer((p.parent/sample['image']).read_bytes(),np.uint8),1)
            result=net.infer(im[:,:,::-1],.35)
            self.assertEqual(result['boxes'],sample['boxes'])
            self.assertEqual(result['runs'],sample['runs'])
            self.assertTrue(result['boxes'])
            break
