"""Synthetic 1 Hz motion traces. No recordings, location data or GPU needed."""
from copy import deepcopy
import unittest

from stop_pairs import pair_stops


def trip(offset=0):
    speeds = [44, 41, 37, 30, 21, 13, 6] + [0, .7, 0]*5 + [2, 8, 18, 26, 34, 40, 45]
    gps = [[float(offset+i), speed] for i, speed in enumerate(speeds)]
    events = [{'title': '明显减速', 'peak': offset+4.5},
              {'title': '低速提速', 'peak': offset+25.0}]
    return events, gps


class StopPairTests(unittest.TestCase):
    def test_both_anchors_use_one_pair_with_observed_boundaries(self):
        events, gps = trip()
        before = deepcopy((events, gps))
        result = pair_stops(events, gps)
        self.assertEqual(set(result), {4.5, 25})
        self.assertIs(result[4.5], result[25])
        self.assertEqual(result[25], dict(start=7, end=21, approach=4.5, departure=25))
        self.assertEqual((events, gps), before)

    def test_unselected_approach_uses_a_measured_sample_only(self):
        events, gps = trip()
        events[0]['title'] = '指定复核'
        result = pair_stops(events, gps)
        self.assertEqual(set(result), {25})
        k = int(result[25]['approach'])
        self.assertLess(k, 7)
        self.assertLess(gps[k][1], gps[k-1][1])
        self.assertEqual(gps[k][0], result[25]['approach'])

    def test_missing_samples_on_arrival_during_stop_and_at_launch(self):
        for index in [6, 7, 14, 21, 22, 24]:
            with self.subTest(index=index):
                events, gps = trip()
                del gps[index]
                self.assertEqual(pair_stops(events, gps), {})

    def test_no_approach_short_stop_or_later_stop(self):
        events, gps = trip()
        self.assertEqual(pair_stops(events, gps[7:]), {})
        for i in range(7, 18):
            gps[i][1] = 5
        self.assertEqual(pair_stops(events, gps), {})
        events, gps = trip()
        gps[23][1] = 0
        self.assertEqual(pair_stops(events, gps), {})

    def test_two_stops_and_overlapping_candidates_are_not_reused(self):
        events, gps = trip()
        other, later = trip(len(gps))
        events += [{'title': '低速提速', 'peak': 27.0},
                   {'title': '明显减速', 'peak': 2.0}]
        result = pair_stops(other+events, gps+later)
        self.assertEqual(set(result), {4.5, 25, 33.5, 54})
        self.assertIs(result[33.5], result[54])
        self.assertIsNot(result[4.5], result[54])
        # A late low-speed peak alone cannot claim an earlier departure.
        self.assertEqual(pair_stops([dict(title='低速提速', peak=29.0)], gps+later), {})

    def test_slowdown_before_reacceleration_does_not_link(self):
        events, gps = trip()
        gps = [[float(i), v] for i, v in enumerate([42, 36, 26, 19, 12])]+trip(5)[1]
        events[0]['peak'] = 1.5
        events[1]['peak'] = 30.0
        result = pair_stops(events, gps)
        self.assertEqual(set(result), {30})
        self.assertGreater(result[30]['approach'], 5)

    def test_empty_inputs_and_unrelated_events(self):
        events, gps = trip()
        self.assertEqual(pair_stops(events, []), {})
        self.assertEqual(pair_stops([], gps), {})
        self.assertEqual(pair_stops(events[:1], gps), {})


if __name__ == '__main__':
    unittest.main()
