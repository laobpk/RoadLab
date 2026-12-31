"""Synthetic causal and retrospective checks for the offline traffic review."""
from copy import deepcopy
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

import anticipation_report as report
import flow_anticipation as model
from test_interaction import LINES


def sequence(n=7, adjacent=False):
    rows=[]
    for i in range(n):
        w,b=36+4*i,199+2*i
        boxes=[[300-w/2,b-28,300+w/2,b,.92]]
        if adjacent:
            x=300+160+3.6*(b-212)
            boxes.append([x-w/2,b-28,x+w/2,b,.89])
        rows.append([i*.5,boxes,LINES])
    return rows


def candidate(t,v=96,prior=1,state='quiet'):
    return dict(t=t,v=v,prior=prior,state=state)


class EarlyTests(unittest.TestCase):
    def test_causal_identity_and_onset(self):
        rows=sequence(adjacent=True)
        result=list(model.observe(rows))
        self.assertEqual([p['state'] for p in result[:3]],['unknown']*3)
        self.assertEqual(result[3]['state'],'joint')
        self.assertEqual(result[3]['side'],'R')
        self.assertEqual(result[-1]['since'],1.5)
        for i in range(len(rows)):
            self.assertEqual(list(model.observe(rows[:i+1])),result[:i+1])
        rows[4][1]=[]
        modified=list(model.observe(rows))
        self.assertEqual(result[:4],modified[:4])
        self.assertEqual(modified[-1]['state'],'unknown')

    def test_discontinuity_ambiguity_and_lane_loss(self):
        for kind in ('gap','two','no_lines','replacement'):
            rows=sequence(4)
            if kind=='gap':
                rows[-1][0]+=.6
            elif kind=='two':
                rows[1][1].append(rows[1][1][0][:])
            elif kind=='no_lines':
                rows[-1][2]=[]
            else:
                rows[-1][1]=[[245,160,355,230,.95]]
            self.assertEqual(list(model.observe(rows))[-1]['state'],'unknown',kind)

    def test_one_motion_component_is_insufficient(self):
        for kind in ('width','down','reversal'):
            rows=sequence(4)
            for _,boxes,_ in rows:
                b=boxes[0]
                if kind=='width':
                    b[3]=199
                if kind=='down':
                    b[0],b[2]=282,318
            if kind=='reversal':
                rows[-1][1][0][0:3]=[281,170,319]
            self.assertEqual(list(model.observe(rows))[-1]['state'],'quiet',kind)

    def test_evaluation_uses_last_nonfuture_frame(self):
        g=[[i,100 if i!=7 else 92] for i in range(10)]
        before=dict(t=2.55,state='closing',since=2.05)
        after=dict(t=3.001,state='joint',since=3.001)
        case,=list(model.tests_at_fixes([g],[before,after]))
        self.assertEqual((case['state'],case['seen'],case['since']),('closing',2.55,2.05))
        self.assertEqual((case['delta'],case['drop'],case['low']),(8,True,7))
        stale,=list(model.tests_at_fixes([g],[dict(before,t=2.25),after]))
        self.assertEqual(stale['state'],'unknown')
        g[2][1]=95
        self.assertFalse(list(model.tests_at_fixes([g],[before])))
        g[2][1]=100
        g[5][0]=5.6
        self.assertFalse(list(model.tests_at_fixes([g],[before])))

    def test_drop_marker_does_not_rearm_in_same_fall(self):
        g=list(enumerate([100,99,95,92,90,86,82,80,79,78,77,78,79,84,86,83,77]))
        self.assertEqual([(e['t'],e['threshold']) for e in model.falls([g])],[(0,3),(14,16)])

    def test_dedup_and_matching_do_not_depend_on_outcomes(self):
        cases=[candidate(0),candidate(4,v=98),candidate(18,state='closing'),
               candidate(19,state='joint'),candidate(29,state='joint'),candidate(45,prior=5),
               candidate(54,v=101),candidate(64,v=104)]
        result=model.comparisons(cases)
        self.assertEqual([p['cue']['t'] for p in result],[18,29])
        self.assertEqual([p['control']['t'] for p in result],[0,54])
        changed=deepcopy(cases)
        for c in changed:
            c['drop']=c['t']%2==0
        self.assertEqual([p['control']['t'] for p in model.comparisons(changed)],[0,54])

    def test_sweep_already_started(self):
        case=dict(t=12,end=18)
        model.annotate(case,[dict(t=11,start=10,side='L'),dict(t=13,start=11.5,side='R')])
        self.assertFalse(case['cross']['later'])
        self.assertEqual(case['cross']['side'],'R')

    def test_camera_imu_order_uses_first_observation_not_gps_tick(self):
        result=dict(comparisons=[dict(cue=dict(t=7,seen=6.8,since=5.3,cross=dict(t=8)))],
                    lateral=[dict(t=8,side='R')])
        with TemporaryDirectory() as d, patch.object(report,'SESSIONS',Path(d).parent), \
                patch.object(report,'evaluate',return_value=result) as evaluate, \
                patch.object(report,'evidence',return_value=[dict(first=6.1,agree=True)]):
            path=Path(d)/'analysis.json'
            data=dict(rows=[],key='k')
            for _ in range(2):
                out=report.review(path,data,dict(groups=[]),'v1')
                self.assertEqual(out['comparisons'][0]['cue']['offset'],.8)
            self.assertEqual(evaluate.call_count,1)
            (Path(d)/'imu.csv').touch()
            report.review(path,data,dict(groups=[]),'v1')
            self.assertEqual(evaluate.call_count,2)

    def test_no_physical_input_and_no_data(self):
        result=model.evaluate([],[])
        self.assertEqual(result['misses'],[])
        self.assertEqual(report._summary([result])['timing']['n'],0)


if __name__=='__main__':
    unittest.main()
