"""Synthetic matching tests with no camera, model or trip dependencies."""
from copy import deepcopy
import unittest

from interaction_check import group_follow


TARGET = [372,150,461,208]
LEAD = [284,162,312,183]


def shifted(box, dx):
    x,y,r,b = box
    return [x+dx,y,r+dx,b]


def frame(n, *boxes):
    return [n/15,[list(box)+[.9] for box in boxes],[]]


class FollowTests(unittest.TestCase):
    def test_tracks_through_order_changes_and_returns_observed_boxes(self):
        rows = []
        for i in range(1,31):
            pair = [shifted(TARGET,-2*i),shifted(LEAD,-i/10)]
            rows.append(frame(i,*(pair if i%2 else pair[::-1])))
        before = deepcopy(rows)
        second,first = group_follow(rows,0,TARGET,LEAD,[2,1])
        self.assertEqual(first['target'],shifted(TARGET,-30))
        self.assertEqual(second['lead'],shifted(LEAD,-3))
        self.assertEqual(second['targetReason'],'')
        self.assertEqual(second['leadReason'],'')
        self.assertEqual(rows,before)
        self.assertEqual(group_follow(rows[:15],0,TARGET,LEAD,[1]),[first])

    def test_single_miss_not_filled_and_short_recovery_allowed(self):
        rows = [frame(1,LEAD),frame(2,LEAD),frame(3,TARGET,LEAD)]
        miss,recovered = group_follow(rows,0,TARGET,LEAD,[1/15,3/15])
        self.assertIsNone(miss['target'])
        self.assertTrue(miss['targetReason'])
        self.assertEqual(recovered['target'],TARGET)

    def test_omitted_ptses_and_missing_initial_vehicle(self):
        rows = [frame(1,LEAD),frame(3,TARGET,LEAD)]
        missing,present = group_follow(rows,0,None,LEAD,[2/15,.200001])
        self.assertEqual(missing['time'],2/15)
        self.assertIsNone(missing['lead'])
        self.assertIsNone(present['target'])
        self.assertEqual(present['time'],.2)
        self.assertEqual(present['lead'],LEAD)

    def test_short_gap_cannot_turn_into_long_reacquisition(self):
        for rows in ([frame(4,TARGET)], [frame(1),frame(2),frame(3),frame(4,TARGET)]):
            end, = group_follow(rows,0,TARGET,None,[4/15])
            self.assertIsNone(end['target'])
            self.assertTrue(end['targetReason'])

    def test_near_tie_cannot_be_resolved_by_detection_order(self):
        options = [shifted(TARGET,-3),shifted(TARGET,3)]
        for boxes in [options,options[::-1]]:
            rows = [frame(1,*boxes,LEAD),frame(2,TARGET,LEAD)]
            end, = group_follow(rows,0,TARGET,LEAD,[2/15])
            self.assertIsNone(end['target'])
            self.assertEqual(end['lead'],LEAD)

    def test_foreground_vehicle_can_hide_the_other_permanently(self):
        far = [310,155,330,175]
        near = [331,130,402,220]
        rows = [frame(1,shifted(near,-10),far),frame(2,near,far)]
        for first,second,hidden in [(near,far,'lead'),(far,near,'target')]:
            end, = group_follow(rows,0,first,second,[2/15])
            self.assertIsNone(end[hidden])
            self.assertIn('遮挡',end[hidden+'Reason'])
            self.assertIn(near,[end['lead'],end['target']])

    def test_ambiguous_or_identical_seeds_cannot_share_one_vehicle(self):
        end, = group_follow([frame(1,TARGET)],0,TARGET,TARGET,[1/15])
        self.assertIsNone(end['lead'])
        self.assertIsNone(end['target'])

    def test_unusable_or_clipped_detections(self):
        edge = [548,150,637,208]
        for box in [shifted(edge,3)+[.9],edge+[.2],LEAD+[.9],
                    [555,170,545,187,.9], [558,155,float('nan'),192,.8]]:
            end, = group_follow([[.067,[box],[]]],0,edge,None,[.067])
            self.assertIsNone(end['target'])

    def test_invalid_order_rejected(self):
        with self.assertRaises(ValueError):
            group_follow([frame(2),frame(1)],0,TARGET,None,[1])
        with self.assertRaises(ValueError):
            group_follow([],0,TARGET,None,[0])


if __name__=='__main__':
    unittest.main()
