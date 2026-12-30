"""Synthetic causal checks. Neither trip data nor a GPU is required."""
import unittest

from interaction import predict
from shadow_policy import decide
from test_interaction import LINES


def scene(lead_width=35, lead_bottom=190, growth=0, drop=0, center=300,
          x=455, speed=-30, side_growth=0):
    rows = []
    for i in range(46):
        t = i/15
        mid, w = x+speed*t, 80+side_growth*t
        span, b = lead_width+growth*t, lead_bottom+drop*t
        boxes = [[mid-w/2, 169, mid+w/2, 209, .94],
                 [center-span/2, b-span*.6, center+span/2, b, .95]]
        rows.append([t, boxes, LINES])
    return rows


def snapshot(rows):
    t, boxes, _ = rows[18]
    return predict(rows, t, [t, *boxes[0][:4]])


class ShadowPolicyTests(unittest.TestCase):
    def test_same_right_car_different_lead(self):
        cut_in = decide(snapshot(scene()))
        farther = decide(snapshot(scene(125, 236)))
        self.assertEqual((cut_in['action'], cut_in['source']), ('coast', 'side'))
        self.assertLess(cut_in['projectedGap'], cut_in['gap'])
        self.assertAlmostEqual(cut_in['gapRate'], -.375)
        self.assertEqual((farther['action'], farther['source']), ('hold', None))
        self.assertEqual(cut_in['gap'], farther['gap'])

    def test_lead_strength_changes_response(self):
        moderate = decide(snapshot(scene(90, 218, 15, 6)))
        strong = decide(snapshot(scene(80, 216, 40, 18)))
        self.assertEqual((moderate['action'], moderate['source']), ('coast', 'lead'))
        self.assertEqual((strong['action'], strong['source']), ('brake', 'lead'))
        self.assertEqual(strong['leadGrowth'], 31.25)
        self.assertEqual(strong['leadDrop'], 18)
        self.assertEqual(strong['leadSeconds'], 1.2)

    def test_uncertain_order_does_not_cancel_independent_lead_evidence(self):
        same_depth = snapshot(scene(65, 193, 16, 12))
        self.assertEqual(same_depth['order'], 'unknown')
        decision = decide(same_depth)
        self.assertEqual((decision['source'], decision['action']), ('lead', 'coast'))

    def test_single_cues_and_lateral_motion_cannot_trigger_brake(self):
        for rows in (scene(80, 225, 40, 0), scene(125, 216, 0, 18)):
            self.assertEqual(decide(snapshot(rows))['action'], 'hold')
        for rows in (scene(80, 216, 40, 18, center=355), scene(80, 216, 40, 18, x=420)):
            self.assertEqual(decide(snapshot(rows))['action'], 'coast')
        self.assertEqual(decide(snapshot(scene(x=500, speed=-95)))['action'], 'coast')

    def test_unstable_or_missing_evidence_is_not_a_clear_path(self):
        for missing in ('lead', 'markings', 'occlusion', 'ambiguous'):
            rows = scene(80, 216, 40, 18) if missing != 'ambiguous' else scene(78, 209)
            if missing == 'lead':
                rows[18][1].pop()
            if missing == 'markings':
                for row in rows:
                    row[2] = []
            if missing == 'occlusion':
                rows[15][1].clear()
            decision = decide(snapshot(rows))
            self.assertEqual(decision['action'], 'unknown', missing)
            self.assertTrue(decision['reason'])
            self.assertIsNone(decision['source'])

    def test_stationary_center_or_isolated_size_jump_is_insufficient(self):
        rows = scene(x=425, speed=0, side_growth=24)
        p = decide(snapshot(rows))
        self.assertLess(p['gapRate'], 0)
        self.assertEqual(p['action'], 'hold')
        rows = scene(105, 220)
        rows[18][1][1] = [234, 148, 366, 237, .95]
        self.assertEqual(decide(snapshot(rows))['action'], 'hold')

    def test_future_and_extraneous_labels_cannot_change_response(self):
        rows = scene()
        expected = decide(snapshot(rows[:19]))
        for _, boxes, _ in rows[19:]:
            boxes.clear()
        f = snapshot(rows)
        f.update(note='司机刹车', gps=[[1.3, 0]], mode='motion', checks=[{}])
        f['leadTrail'].append([1.3, 200, 120, 400, 260])
        self.assertEqual(decide(f), expected)

    def test_partial_or_stale_history_never_raises_brake(self):
        for item in ('leadTrail', 'targetTrail'):
            f = snapshot(scene(80, 216, 40, 18))
            del f[item][4:10]
            self.assertEqual(decide(f)['action'], 'unknown')
            f = snapshot(scene(80, 216, 40, 18))
            f[item].pop()
            self.assertEqual(decide(f)['action'], 'unknown')


if __name__ == '__main__':
    unittest.main()
