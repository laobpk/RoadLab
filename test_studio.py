import unittest
from studio import validate,preview,Traffic,hazards,ramp,centre
from joint import integrate,CAMERA
from vision import configure

class StudioTests(unittest.TestCase):
    def test_schema(self):
        for bad in (dict(tunnel=50,branch='exit'),dict(cars=[dict(lane=0,s=4,v=1)]),
                    dict(cars=[dict(lane=0,s=42,v=1,role='cut')]),dict(weather='hail'),
                    dict(speed=float('nan')),dict(cars=[dict(lane=1,s=21,v=17,role='exit')])):
            with self.assertRaises(ValueError):validate(bad)
        self.assertEqual(validate(dict(cars=[]))['cars'],[])

    def test_passing(self):
        w=dict(cars=[dict(lane=0,s=24,v=20),dict(lane=0,s=43,v=9,role='stay')])
        d=preview(dict(world=w))
        self.assertEqual(d,preview(dict(world=w)))
        self.assertEqual([e[2] for e in d['events']],['pass','return'])
        self.assertLess(d['frames'][90][-1][0][0],-3.55)
        self.assertAlmostEqual(d['frames'][-1][-1][0][0],0)
        self.assertGreater(d['frames'][-1][-1][0][1],d['frames'][-1][-1][1][1])

    def test_branch_and_hazards(self):
        w=validate(dict(branch='fork',junction=50,bend=-5,work=230,
                        cars=[dict(lane=1,s=35,v=17,role='exit')]))
        d=preview(dict(world=w))
        self.assertEqual(d['events'][0][2],'exit')
        x,s=d['frames'][250][-1][0][:2]
        self.assertAlmostEqual(x,centre(s,w)+ramp(s,w),places=2)
        self.assertEqual(hazards(w,[x,s]),(False,False))
        self.assertTrue(hazards(w,[centre(230,w)+3.6,230])[1])
        self.assertTrue(hazards(w,[centre(s,w)-8,s])[0])

    def test_actions(self):
        w=dict(speed=15,cars=[dict(lane=0,s=40,v=0,role='stay')])
        d=preview(dict(world=w))
        self.assertTrue(any(r[8] for r in d['frames']))
        manual=preview(dict(world=w,keys=[[25,0,-1]]))
        self.assertEqual(manual['frames'][:13],d['frames'][:13])
        self.assertFalse(any(r[8] for r in manual['frames']))
        self.assertEqual(manual['frames'][-1][2],0)

    def test_traffic_sees_ego(self):
        w=validate(dict(cars=[dict(lane=0,s=-28,v=15,role='stay')]))
        stopped,moving=Traffic(w),Traffic(w)
        for i in range(350):
            stopped.tick(i,[0,0,0,0])
            moving.tick(i,[0,i*.36,18,0])
        self.assertLess(stopped.frames[-1][0]['s'],-4.5)
        self.assertGreater(moving.frames[-1][0]['s'],60)

    def test_observer_isolated_from_steering(self):
        cfg=configure(dict(scene='joint',profile='five'))
        cfg.update(event='studio',speed=16)
        model=Traffic(validate(dict(bend=12,cars=[dict(lane=0,s=19,v=4)])))
        seen=[]
        @CAMERA
        def sensor(tick,ego,delta,m):
            seen.append((tick,len(model.frames)))
            return 0
        actual=integrate(cfg,sensor,model)
        self.assertEqual(seen,[(i,i+1) for i in range(0,1001,10)])
        self.assertEqual(len(model.frames),1001)
        self.assertEqual(actual,integrate(cfg,CAMERA(lambda *_:0)))
        self.assertEqual(actual[-1][0],0)

    def test_brake_cut(self):
        w=dict(cars=[dict(lane=0,s=85,v=16,role='brake',at=2.1),dict(lane=1,s=32,v=14,role='cut',at=5)])
        d=preview(dict(world=w))
        self.assertEqual(d['events'],[[105,0,'brake'],[250,1,'cut']])
        self.assertEqual(d['frames'][210][-1][1][0],0)
        self.assertTrue(d['frames'][55][-1][0][3])

if __name__=='__main__':unittest.main()
