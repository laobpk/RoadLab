import unittest
from shadow_review import counts, response, review
from test_shadow_policy import scene, snapshot


class ReviewTests(unittest.TestCase):
    def test_speed_measurement_is_a_delayed_raw_sample(self):
        gps = [[i+.7, 90-i] for i in range(16)]
        m = response(gps, 5)
        self.assertEqual(m['start'], 4)
        self.assertEqual(m['points'][4], [.7, 85])
        self.assertEqual(m['points'][-1], [6.7, 79])
        self.assertEqual(m['delta'], -6)
        at = response(gps, 5.7)
        self.assertEqual(at['points'][at['start']], [0, 85])

    def test_no_extrapolation_through_a_hole_or_end_of_trip(self):
        gps = [[i, 100] for i in range(15)]
        for rows in ([], gps[6:], gps[:9], gps[:7]+gps[8:], [[1.2*i, 95] for i in range(16)]):
            self.assertIsNone(response(rows, 4))
        m = response(gps[:2]+gps[4:], 5)
        self.assertEqual(m['start'], 1)
        self.assertEqual(m['delta'], 0)

    def test_future_speed_changes_only_the_review(self):
        case = dict(steps=[snapshot(scene()), snapshot(scene(125, 236))])
        review([case], [])
        expected = case['shadow']
        self.assertEqual(case['measured'], [None,None])
        case.update(mode='motion',note='停车',checks=[{'order':'between'}])
        review([case], [[i, 110-i*5] for i in range(10)])
        self.assertEqual(case['shadow'], expected)
        self.assertEqual(case['measured'][0]['delta'], -30)
        self.assertEqual(counts([case]),dict(actions=dict(hold=1,coast=0,brake=0,unknown=0),measured=1))
        self.assertEqual(counts([])['measured'], 0)


if __name__ == '__main__':
    unittest.main()
