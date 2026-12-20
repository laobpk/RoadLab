import unittest
from engine import simulate, report, phone, PROFILES, ROOT
import json

class TestRoadLab(unittest.TestCase):
    def test_cases(self):
        for case in ('cut','brake','park'):
            frames=simulate(dict(scene=case))
            self.assertEqual(len(frames),1001)
            self.assertEqual(frames,simulate(dict(scene=case)))
            self.assertGreater(report(frames)['gap'],0)
        self.assertTrue(report(simulate(dict(scene='brake',profile='gap')))['contact'])

    def test_closed_loop(self):
        normal=simulate({})
        branch=simulate(dict(keys=[[0,0,0,0],[130,1,0,-1],[170,0,0,0]]))
        self.assertEqual(branch[:130],normal[:130])
        self.assertEqual(branch[130][:13],normal[130][:13])
        self.assertLess(branch[170][1],normal[170][1])
        self.assertGreater(branch[170][12],normal[170][12])
        self.assertTrue(report(simulate(dict(keys=[[0,1,1,1]])))['edge'])

    def test_observations(self):
        rows=simulate(dict(delay=200))
        self.assertEqual(rows[9][10],-1)
        self.assertAlmostEqual(rows[10][12],42)
        self.assertAlmostEqual(rows[10][10],.2)
        rows=simulate(dict(profile='gap'))
        self.assertEqual(rows[210][13],2)
        self.assertEqual(rows[330][13],1)
        for p,path in PROFILES.items():
            if not path.exists(): continue
            schedule=phone(path)
            self.assertEqual(simulate(dict(profile=p)),simulate(dict(profile='custom',times=schedule)))
            for i,row in enumerate(simulate(dict(profile=p))):
                allowed=[t for t,ready in schedule if ready<=i*.02+1e-9]
                self.assertAlmostEqual(row[10],i*.02-allowed[-1] if allowed else -1)

    def test_bad_inputs(self):
        for cfg in (dict(delay=float('nan')),dict(keys=[]),dict(keys=[[1,0,0,0]]),
                    dict(profile='custom',times=[[0,1],[.5,.7]]),dict(scene='bogus'),dict(start=10)):
            with self.assertRaises(ValueError): simulate(cfg)

    def test_batch(self):
        path=ROOT/'build/metadrive.json'
        if not path.exists(): self.skipTest('Optional MetaDrive batch missing')
        for row in json.loads(path.read_text()):
            self.assertEqual(report(simulate(row)),row['native'])
            self.assertEqual(report(row['frames']),row['metadrive'])
            self.assertGreater(row['frames'][-1][1],50)
            self.assertEqual(row['frames'][0][2],24)

if __name__=='__main__': unittest.main()
