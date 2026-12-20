"""Offline policy invariants, including a deliberately infeasible case."""
import unittest
from itertools import product
from decision_cases import cases
from studio import centre,preview,validate
from planner import sense,clearance

def modes(d):return {mode:i/50 for i,mode,_ in d['transitions']}

class PlannerTests(unittest.TestCase):
    def setUp(self):
        self.scenes={c['id']:c for c in cases()}

    def test_pass_and_return(self):
        c=self.scenes['pass']
        d=preview(c)
        self.assertEqual(d,preview(c))
        steps=modes(d)
        self.assertLess(steps['pass'],steps['return'])
        self.assertGreater(steps['cruise'],steps['return'])
        f=d['frames'][-1]
        self.assertAlmostEqual(f[0]-centre(f[1],d['world']),0,delta=.15)
        self.assertGreater(f[1],f[9][0][1]+12)
        self.assertNotIn('contact',d['score'])
        self.assertIn('contact',preview(dict(c,policy='cruise'))['score'])
        self.assertLess(preview(dict(c,policy='follow'))['score']['distance'],f[1])

    def test_fast_rear_changes_timing(self):
        d=preview(self.scenes['wait'])
        self.assertEqual(d['decisions'][0]['rear'],27.5)
        self.assertIn('快速',d['decisions'][0]['reason'])
        self.assertGreater(modes(d)['pass'],modes(preview(self.scenes['pass']))['pass']+2)
        start=d['frames'][int(modes(d)['pass']*25)]
        self.assertGreater(start[9][-1][1],start[1]+20)
        self.assertFalse(clearance([(-40,12,1)],18,18))
        self.assertTrue(clearance([(-40,31,1)],18,18))

    def test_closure(self):
        d=preview(self.scenes['bypass'])
        self.assertNotIn('work',d['score'])
        self.assertIn('bypass',modes(d))
        self.assertGreater(d['frames'][round(modes(d)['return']*25)][1],139)
        x,s=d['frames'][-1][:2]
        self.assertAlmostEqual(x-centre(s,d['world']),3.6,delta=.15)
        stopped=preview(self.scenes['stop'])
        self.assertNotIn('bypass',modes(stopped))
        self.assertIn('park',modes(stopped))
        self.assertLess(stopped['score']['distance']+2.25,94)
        self.assertEqual(stopped['score']['endSpeed'],0)

    def test_solid_line(self):
        d=preview(self.scenes['solid'])
        self.assertEqual(set(modes(d)),{'follow'})
        self.assertIn('实线',d['decisions'][0]['reason'])
        self.assertNotIn('contact',d['score'])

    def test_when_too_late_record_incident(self):
        d=preview(dict(world=dict(egoLane=1,work=12,speed=25),policy='plan'))
        self.assertIn('work',d['score'])
        self.assertEqual(d['score']['peakDecel'],7)

    def test_observation_boundary(self):
        w=validate(dict(work=150,bend=0))
        tracks=sense(w,[0,0,15,0],[dict(s=125,v=8,x=0),dict(s=-76,v=20,x=-3.6),dict(s=10,x=1.8,v=12)])
        self.assertEqual(tracks,{-1:[],0:[(10,12,3)],1:[(10,12,3)]})
        with self.assertRaises(ValueError):validate(dict(egoLane=1,cars=[dict(lane=1,s=0,v=17)]))
        with self.assertRaises(ValueError):preview(dict(world={},policy='invalid'))

    def test_manual_takeover(self):
        c=self.scenes['wait']
        d=preview(dict(c,keys=[[105,0,-1]]))
        self.assertEqual(d['frames'][:53],preview(c)['frames'][:53])
        self.assertIsNone(d['decisions'][53])
        self.assertEqual(d['frames'][-1][2],0)
        self.assertNotIn('pass',modes(d))

    def test_speed_and_bend_matrix(self):
        for name,v,b in product(('pass','wait','bypass','stop'),(10,15,20,25,30),(-12,0,12)):
            with self.subTest(scene=name,v=v,bend=b):
                d=preview(dict(world=dict(self.scenes[name]['world'],speed=v,bend=b),policy='plan'))
                self.assertFalse({'contact','work','outside'}.intersection(d['score']))
                self.assertEqual(len(d['decisions']),501)
                self.assertLessEqual(d['score']['peakDecel'],7)
                self.assertTrue(all(abs(b[5]-a[5])<=.00382 for a,b in zip(d['frames'],d['frames'][1:])))

if __name__=='__main__':unittest.main()
