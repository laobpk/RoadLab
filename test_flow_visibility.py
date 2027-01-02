"""Synthetic observability checks on the four frames ending at the cue."""
from copy import deepcopy
import unittest

from flow_anticipation import observe
from flow_visibility import review, _visibility
from test_distance_context import FAR, LEAD
from test_flow_anticipation import sequence
from test_interaction import LINES


def inspect(rows):
    history=list(observe(rows))
    cue=dict(t=1.8,seen=1.5)
    pair=dict(cue=cue,control=dict(t=14))
    research=dict(comparisons=[pair],observations=history)
    original=deepcopy(research)
    review(rows,research)
    result=cue.pop('visibility')
    assert research==original
    return result


class VisibilityTests(unittest.TestCase):
    def test_only_current_and_previous_frames(self):
        rows=sequence(12,adjacent=True)
        baseline=inspect(rows[:4])
        rows[4:]=[[2,[],[]],[2.5,[FAR],LINES]]
        self.assertEqual(inspect(rows),baseline)
        self.assertEqual(baseline['marks'],4)
        self.assertEqual(baseline['span'],[191,234])
        self.assertEqual(baseline['joint'],4)

    def test_same_vehicle_required(self):
        rows=sequence(4,adjacent=True)
        rows[1][1].pop()
        v=inspect(rows)
        self.assertIsNone(v['side'])
        self.assertIsNone(v['joint'])

    def test_trajectory_and_lane_assignment_are_distinct(self):
        rows=sequence(4,adjacent=True)
        rows[1][2]=[]
        self.assertEqual(inspect(rows)['joint'],3)
        # A large adjacent box can be tracked but straddles the projected lane.
        for i,(_,boxes,_) in enumerate(rows):
            b=boxes[1]
            b[0]-=43+2*i
            b[2]+=43+2*i
        v=inspect(rows)
        self.assertEqual(v['marks'],3)
        self.assertEqual(v['joint'],0)
        self.assertEqual(v['side'],0)

    def test_stationary_relative_neighbor(self):
        rows=sequence(4,adjacent=True)
        for _,boxes,_ in rows[1:]:
            boxes[1]=rows[0][1][1][:]
        v=inspect(rows)
        self.assertEqual(v['side'],4)
        self.assertIsNone(v['joint'])

    def test_projection_belongs_to_the_highlighted_neighbor(self):
        rows=sequence(4,adjacent=True)
        for i,(_,boxes,_) in enumerate(rows):
            bottom=201+2*i
            x=300-160-3.6*(bottom-212)
            half=64+4*i
            boxes.append([x-half,bottom-40,x+half,bottom,.9])
        self.assertEqual(list(observe(rows))[-1]['side'],'L')
        v=inspect(rows)
        self.assertEqual(v['side'],4)
        self.assertEqual(v['joint'],0)

    def test_partial_line_support_and_projection(self):
        def sample(boxes,lines=LINES):
            rows=[[i/2,boxes,lines] for i in range(4)]
            return _visibility(rows,LEAD[:4])
        # At the two extreme rows keep only one of the two lane markings.
        clipped=[LINES[0][:3],*LINES[1:-1],[LINES[-1][0],*LINES[-1][3:]]]
        self.assertEqual(sample([LEAD],clipped)['span'],[202,223])
        self.assertEqual(sample([LEAD,FAR])['far'],dict(kind='projection',outside=True))
        self.assertEqual(sample([LEAD])['far'],dict(kind='missing'))
        self.assertEqual(sample([LEAD],[])['far'],dict(kind='unsupported'))
        hidden=[290,169,312,184,.84]
        self.assertEqual(sample([LEAD,hidden])['far'],dict(kind='overlap',percent=59,extra=7))

    def test_misaligned_anchors_are_rejected(self):
        rows=sequence(4)
        for seen in (1.49,2.0):
            data=dict(comparisons=[dict(cue=dict(t=1.8,seen=seen))],observations=list(observe(rows)))
            with self.assertRaises(ValueError):
                review(rows,data)


if __name__=='__main__':
    unittest.main()
