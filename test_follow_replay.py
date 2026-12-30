"""Synthetic 15 Hz cut-ins. No camera files, measured speed, or GPU."""
from math import exp
import unittest

from follow_replay import replay
from test_interaction import LINES


HZ = 15
FIRST = 21


def side_car(x, elapsed=0):
    width = 80 * exp(.18 * max(0, elapsed))
    bottom = 209 + .48*(width-80)
    return [x-width/2, bottom-.5*width, x+width/2, bottom, .94]


def cut_in(closing=False):
    """The same side car enters and hides the original lead in both variants."""
    rows = []
    for i in range((117 if closing else 180) + 1):
        t = i / HZ
        x = max(300, 455 - 30*t)
        boxes = [side_car(x, t-3.3 if closing else 0)]
        if t < 3.8:
            boxes.append([282.5, 168, 317.5, 190, .95])
        rows.append([t, boxes, LINES])
    return rows, [rows[FIRST][0], *rows[FIRST][1][0][:4]]


class FollowReplayTests(unittest.TestCase):
    def test_stable_cut_in_can_take_over_and_clear_the_extra_coast(self):
        rows, seed = cut_in()
        steps = replay(rows, seed)
        self.assertEqual([s['time'] for s in steps], [r[0] for r in rows[FIRST:]])
        self.assertTrue(any(s['active'] for s in steps if s['time'] < 3.8))
        releases = [s for s in steps if s['state'] == 'follow']
        self.assertTrue(releases, 'no handoff despite a stable new lead')
        first = releases[0]
        self.assertGreater(first['time'], 5)
        self.assertEqual(first['role'], 'target')
        self.assertEqual(first['target'], rows[-1][1][0][:4])
        self.assertIsNone(first['lead'])
        self.assertFalse(any(s['active'] for s in steps if s['time'] >= first['time']))

    def test_lateral_motion_stops_but_new_lead_keeps_approaching(self):
        rows, seed = cut_in(closing=True)
        steps = replay(rows, seed)
        self.assertTrue(any(s['active'] for s in steps if s['time'] < 3.8))
        self.assertTrue(any(s['role'] == 'target' for s in steps if s['time'] > 6))
        self.assertNotIn('follow', [s['state'] for s in steps])
        self.assertTrue(steps[-1]['active'])

    def test_target_loss_does_not_clear_the_extra_coast(self):
        rows, seed = cut_in()
        # The old lead is still observable. It cannot stand in for the lost car.
        for row in rows[40:]:
            row[1] = [[282.5, 168, 317.5, 190, .95]]
        steps = replay(rows, seed)
        self.assertTrue(any(s['active'] for s in steps if s['time'] < 40/HZ))
        self.assertNotIn('follow', [s['state'] for s in steps])
        self.assertTrue(all(s['target'] is None for s in steps if s['time'] >= 40/HZ))

    def test_missing_markings_during_handoff_are_not_a_release(self):
        rows, seed = cut_in()
        for row in rows[65:]:
            row[2] = []
        steps = replay(rows, seed)
        self.assertTrue(any(s['active'] for s in steps))
        self.assertNotIn('follow', [s['state'] for s in steps])

    def test_time_hole_cannot_complete_a_pending_release(self):
        rows, seed = cut_in()
        steps = replay(rows[:73] + rows[120:122], seed)
        self.assertTrue(any(s['active'] for s in steps if s['time'] < 5))
        self.assertNotIn('follow', [s['state'] for s in steps])

    def test_withdrawal_restores_original_lead(self):
        rows, seed = cut_in()
        for row in rows[2*HZ:]:
            x = min(455, 395 + 30*(row[0]-2))
            row[1] = [side_car(x), [282.5, 168, 317.5, 190, .95]]
        steps = replay(rows, seed)
        self.assertTrue(any(s['active'] for s in steps if s['time'] <= 2))
        releases = [s for s in steps if s['state'] == 'follow']
        self.assertTrue(releases)
        self.assertGreater(releases[0]['time'], 3)
        self.assertTrue(all(s['role'] == 'lead' for s in releases))

    def test_one_miss_interrupts_confirmation_without_filling_the_frame(self):
        rows, seed = cut_in()
        base = replay(rows, seed)
        tick = next(s['time'] for s in base if s['state'] == 'follow')
        missing = round(tick*HZ)-1
        rows[missing][1].clear()
        steps = replay(rows, seed)
        self.assertIsNone(steps[missing-FIRST]['target'])
        self.assertTrue(steps[missing-FIRST]['active'])
        releases = [s for s in steps if s['state'] == 'follow']
        self.assertTrue(releases)
        self.assertGreater(releases[0]['time'], tick+.4)

    def test_untracked_nearer_vehicle_interrupts_confirmation(self):
        rows, seed = cut_in()
        for _, boxes, _ in rows[80:]:
            boxes.append([314, 215, 355, 244, .97])
        steps = replay(rows, seed)
        self.assertTrue(any(s['active'] for s in steps))
        self.assertNotIn('follow', [s['state'] for s in steps])

    def test_fresh_closing_after_handoff_can_restart_caution(self):
        rows, seed = cut_in()
        for t, boxes, _ in rows[8*HZ:]:
            boxes[0] = side_car(300, t-8)
        steps = replay(rows, seed)
        self.assertTrue(any(s['state'] == 'follow' for s in steps if s['time'] < 8))
        self.assertTrue(all(s['active'] and s['state'] != 'follow'
                            for s in steps if s['time'] >= 10))

    def test_prefix_does_not_depend_on_future_or_box_order(self):
        rows, seed = cut_in()
        full = replay(rows, seed)
        for end in (FIRST+1, 46, 75, 90, 116):
            with self.subTest(end=end):
                self.assertEqual(replay(rows[:end], seed), full[:end-FIRST])
        reversed_boxes = [[t, boxes[::-1], lines] for t, boxes, lines in rows]
        self.assertEqual(replay(reversed_boxes, seed), full)


if __name__ == '__main__':
    unittest.main()
