"""Check the selection boundary, missing-detection intervention and weak cues."""
from copy import deepcopy
import unittest

from follow_report import encounters
from follow_replay import replay
from interaction_data import FOLLOW_SECONDS, windows
from test_follow_replay import cut_in
from test_interaction import LINES


def approach(seed):
    return dict(time=seed[0], seed=seed, track=1, early=True, mode='approach', journey=[])


def opening(lead_closing=False, rise=True):
    rows = []
    for i in range(81):
        t = i/15
        w = 70-7*t
        b = 202-2.5*t if rise else 202
        # Move left fast enough to approach the lane even as the box shrinks.
        x = 423-19*t
        grow = 5*t if lead_closing else 0
        boxes = [[x-w/2, b-30, x+w/2, b, .99],
                 [285-grow/2, 160, 315+grow/2, 181+grow, .97]]
        rows.append([t,boxes,LINES])
    return rows, [rows[21][0], *rows[21][1][0][:4]]


class FollowReportTests(unittest.TestCase):
    def test_every_approach_gets_the_same_horizon(self):
        a = approach([10])
        interval, = windows([a],90)
        self.assertAlmostEqual(interval[0],7.8)
        self.assertAlmostEqual(interval[1],10+FOLLOW_SECONDS+.01)
        self.assertEqual(windows([a],14), [[7.8,14]])

    def test_gps_and_later_trigger_are_review_only(self):
        rows,seed = cut_in()
        early = approach(seed)
        late = dict(early,early=False,mode='motion',time=4.2)
        first, = encounters([early],rows,[])
        second, = encounters([early,late],rows,[[2,88],[3,91]])
        self.assertIsNone(first['selected'])
        self.assertEqual(second['selected'],4.2)
        self.assertNotEqual(first['gps'],second['gps'])
        for key in ('frames','markers','dropout'):
            self.assertEqual(first[key],second[key])

    def test_one_box_intervention_does_not_change_the_real_data(self):
        rows,seed = cut_in()
        original = deepcopy(rows)
        case, = encounters([approach(seed)],rows,[])
        self.assertEqual(rows,original)
        trial = case['dropout']
        self.assertEqual(trial['role'],'target')
        i = case['markers']['release']
        self.assertTrue(all(f['proof'] < .8 for f in case['frames'][:i]))
        self.assertEqual(case['frames'][i]['proof'],.8)
        self.assertEqual(trial['tick'],i-1)
        self.assertGreater(trial['release'],i)
        self.assertEqual(trial['proof'][i-1],0)
        self.assertEqual(trial['states'][i-1],'unknown')
        self.assertNotEqual(trial['states'][i],'follow')
        self.assertEqual(trial['states'][:i-1],[r['state'] for r in case['frames'][:i-1]])
        memory = trial['memory']
        self.assertTrue(memory['reused'])
        self.assertIsNone(memory['discarded'])
        self.assertEqual(memory['states'][:i],trial['states'][:i])
        self.assertEqual(memory['proof'][i-1],0)
        self.assertEqual(memory['states'][i],'verify')
        self.assertAlmostEqual(memory['proof'][i],trial['proof'][i-2]/2,delta=.01)
        self.assertLess(i,memory['release'])
        self.assertLess(memory['release'],trial['release'])

    def test_prior_seed_is_not_a_decision_timestamp(self):
        rows,seed = cut_in()
        early = dict(approach(seed),time=rows[23][0])
        case, = encounters([early],rows,[])
        self.assertEqual(case['frames'][0]['time'],rows[23][0])
        self.assertEqual(case['frames'][0]['target'],rows[23][1][0][:4])

    def test_memory_fallback_is_timestamped_only_after_evidence_breaks(self):
        rows,seed = cut_in()
        first, = encounters([approach(seed)],rows,[])
        released = first['frames'][first['markers']['release']]['time']
        for row in rows:
            if released+.1 < row[0] < released+.45:
                row[2] = []
        case, = encounters([approach(seed)],rows,[])
        trial = case['dropout']
        memory = trial['memory']
        self.assertTrue(memory['reused'])
        self.assertGreater(memory['discarded'],trial['tick']+1)
        self.assertFalse(case['frames'][memory['discarded']]['both'])
        self.assertEqual(memory['release'],trial['release'])

    def test_easing_needs_two_cues_and_a_quiet_lead(self):
        decisions = replay(*opening())
        easing = [s for s in decisions if s['state']=='ease']
        self.assertTrue(easing)
        self.assertTrue(all(s['active'] and not s['released'] for s in easing))
        for args in (dict(lead_closing=True),dict(rise=False)):
            states = replay(*opening(**args))
            self.assertNotIn('ease',[s['state'] for s in states])

    def test_anonymous_lead_does_not_transfer_after_prolonged_blindness(self):
        rows,seed = cut_in()
        for row in rows[50:95]:
            row[2] = []
        case, = encounters([approach(seed)],rows,[])
        self.assertIsNone(case['markers']['release'])
        self.assertIsNone(case['dropout'])


if __name__=='__main__':
    unittest.main()
