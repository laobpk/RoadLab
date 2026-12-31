"""Synthetic projected roles for the uncalibrated 640 x 360 camera."""
from copy import deepcopy
import unittest

from distance_context import classify
from test_interaction import LINES

LEAD = [245,165,303,201,.91]
FAR = [300,169,322,184,.84]
LEFT = [151,163,201,202,.88]
RIGHT = [399,163,449,202,.88]


def roles(*boxes, lines=LINES):
    return classify([1.25,list(boxes),lines])


class DistanceContextTests(unittest.TestCase):
    def test_separate_visible_vehicles_in_detector_order(self):
        row = [0,[RIGHT,FAR,LEFT,LEAD],LINES]
        before = deepcopy(row)
        self.assertEqual(classify(row),['side','far','side','lead'])
        self.assertEqual(row,before)
        self.assertEqual(roles(LEAD,FAR),['lead','far'])

    def test_single_visible_vehicle_and_missing_support(self):
        self.assertEqual(roles(),[])
        self.assertEqual(roles(LEAD),['lead'])
        self.assertEqual(roles(FAR),['lead'])
        self.assertEqual(roles(LEFT,RIGHT),['side','side'])
        self.assertEqual(roles(LEAD,FAR,lines=[]),['unknown']*2)
        self.assertEqual(roles(LEAD,FAR,lines=[r[:3] for r in LINES]),['unknown']*2)

    def test_farther_but_in_next_lane(self):
        distant_right = [348,167,370,184,.93]
        border = [317,167,339,184,.93]
        self.assertEqual(roles(LEAD,distant_right,border),['lead','side','unknown'])

    def test_wrong_size_weak_score_or_obscured(self):
        cases = [[297,156,341,184,.92], [300,169,322,184,.53],
                 [281,169,303,184,.91], [298,171,306,182,.95]]
        for vehicle in cases:
            with self.subTest(vehicle=vehicle):
                self.assertEqual(roles(LEAD,vehicle),['lead','unknown'])
        # An overlapping duplicate in addition to the two candidate cars.
        self.assertEqual(roles(LEAD,FAR,FAR),['lead','unknown','unknown'])

    def test_no_promotion_if_front_ambiguous_or_straddling(self):
        other = [293,165,355,202,.88]
        wide = [202,150,348,201,.83]
        self.assertEqual(roles(FAR,LEAD,other),['unknown']*3)
        self.assertEqual(roles(FAR,wide),['unknown']*2)

    def test_relative_width_and_bottom_must_agree(self):
        # Both fit well inside the projected lane and are separately visible.
        # Here the far car would be 73% as wide as the lead.
        self.assertEqual(roles([267,178,297,201,.91],FAR),['lead','unknown'])
        # Sufficient width separation, insufficient depth separation.
        self.assertEqual(roles(LEAD,[308,179,330,196,.89]),['lead','unknown'])

    def test_implausible_convergence_or_camera_rotation(self):
        for ml,mr in [(1.1,1.1),(2.5,1.1)]:
            lines = [[y,215-ml*(y-212),225-ml*(y-212),375+mr*(y-212),385+mr*(y-212)]
                     for y in (191,202,212,223,234)]
            self.assertEqual(roles(LEAD,RIGHT,FAR,lines=lines),['unknown']*3)


if __name__=='__main__':
    unittest.main()
