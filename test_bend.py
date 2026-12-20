"""Vision-only steering invariants and deterministic replay of saved masks."""
import unittest, json, math
from lane_lab import fit_lane, integrate, evaluate, CAMERA
from vision import STORE, configure

class BendTests(unittest.TestCase):
    def test_fit_and_rejection(self):
        self.assertIsNone(fit_lane([]))
        for sign in [-1,1]:
            runs=[]
            for y in range(189,313,3):
                z=705/(y-160)
                for line in (-5.4,-1.8,1.8,5.4):
                    u=320+470*(line+sign*.003*z*z)/z
                    runs.extend([y,u-2,u+2])
            fit=fit_lane(runs)
            self.assertAlmostEqual(fit['coeff'][2],sign*.003,places=5)
            self.assertAlmostEqual(fit['width'],3.6,places=5)
            self.assertIsNone(fit_lane([v for j,v in enumerate(runs) if j%12 in (3,4,5)]))

    def test_delayed_steering_and_loss(self):
        cfg=configure(dict(scene='bend',delay=200))
        cfg['speed']=15
        @CAMERA
        def impulse(t,ego,target,c):
            if t:return 0
            c[2]=.004
            return 1
        frames=integrate(cfg,impulse)
        self.assertTrue(all(f[18]==0 for f in frames[:10]))
        self.assertGreater(frames[10][18],0)
        self.assertEqual(frames[20][18],0)
        self.assertAlmostEqual(frames[10][0],0)
        self.assertGreater(frames[11][0],0)
        off=integrate(cfg,CAMERA(lambda *_:0))
        self.assertTrue(all(r[0]==0 for r in off))
        self.assertEqual(evaluate(off,10,False)[1]['firstExit'],.88)

    def test_rebuild_from_masks(self):
        count=0
        for p in STORE.glob('*/run.json'):
            d=json.loads(p.read_bytes())
            if d['cfg']['scene']!='bend':continue
            fits=[fit_lane(o['runs']) for o in d['samples']]
            self.assertEqual(fits,[o['fit'] for o in d['samples']])
            it=iter(fits)
            @CAMERA
            def camera(t,ego,target,c):
                fit=next(it)
                if not fit:return 0
                c[0],c[1],c[2]=fit['coeff']
                return 1
            # The solver receives no bend amplitude, direction, map or expected path.
            cfg=dict(profile='custom',times=d['cfg']['times'],speed=d['cfg']['speed'])
            self.assertEqual(integrate(cfg,camera),d['frames'])
            count+=1
        if not count:self.skipTest('Run vision.py --scene bend first')

    def test_mirror(self):
        runs=[json.loads(p.read_bytes()) for p in STORE.glob('*/run.json')]
        paired={d['cfg']['bend']:d for d in runs if d['cfg']['scene']=='bend' and not d['blind']
                and not d['cfg']['dashed'] and d['profile']=='five' and d['cfg']['speed']==15
                and d['cfg']['times'][0][1]==.2}
        if not all(k in paired for k in [-10,10]):self.skipTest('Need both directions')
        for sign in [-1,1]:
            d=paired[sign*10]
            self.assertGreater(sign*d['frames'][10][18],0)
            self.assertLess(d['score']['maxError'],.45)
            self.assertIsNone(d['score']['firstExit'])
            self.assertGreater(d['score']['minMargin'],0)
            self.assertTrue(any(f[18]*sign<-.004 for f in d['frames']))
