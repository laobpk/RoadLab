"""Offline follow-up tests. No camera files, GPS fixes or GPU needed."""
from copy import deepcopy
import unittest

from flow_anticipation import observe
from flow_release import review
from test_flow_anticipation import sequence


def samples(shape):
    rows=sequence(16)
    if shape=='opening':
        # Grow to the midpoint and come back, with the same centre axis.
        for j in range(10,16):
            rows[j][1]=deepcopy(rows[18-j][1])
    if shape=='level':
        for j in range(4,16):
            rows[j][1]=deepcopy(rows[3][1])
    return rows


def data(rows):
    cue=dict(t=1.7,seen=1.5,end=7.7,delta=3.0,drop=False)
    return dict(comparisons=[dict(cue=cue,control=dict(t=47.2,state='quiet'))],
                observations=list(observe(rows)),lateral=[])


def check(rows,case=None):
    case=data(rows) if case is None else case
    review(rows,case)
    return case['comparisons'][0]['cue']['release']


class ReleaseTests(unittest.TestCase):
    def test_same_speed_outcome_can_hide_opposite_motion(self):
        for kind in ('opening','closing','level'):
            rows=samples(kind)
            case=data(rows)
            before=deepcopy(case)
            result=check(rows,case)
            self.assertEqual(result['kind'],kind)
            self.assertEqual([p[0] for p in result['trail']],[row[0] for row in rows[3:]])
            self.assertEqual(result['t'],rows[-1][0])
            del case['comparisons'][0]['cue']['release']
            self.assertEqual(case,before)
            case['comparisons'][0]['cue'].update(delta=22,drop=True)
            self.assertEqual(result,check(rows,case))

    def test_one_component_or_one_frame_cannot_confirm_opening(self):
        for mode in ('bottom','width','dip','peak'):
            rows=samples('level' if mode in ('dip','peak') else 'opening')
            if mode in ('dip','peak'):
                box=rows[-1 if mode=='dip' else 8][1][0]
                shift=6 if mode=='peak' else -6
                box[0]-=shift
                box[2]+=shift
                box[3]+=shift
            else:
                for row in rows[4:]:
                    box=row[1][0]
                    if mode=='bottom':
                        box[0],box[2]=276,324
                    else:
                        box[3]=205
            self.assertEqual(check(rows)['kind'],'level',mode)

    def test_no_stitching_across_disappearance_or_ambiguous_identity(self):
        for mode in ('missing','ambiguous','time','early_end'):
            rows=samples('opening')
            if mode=='missing':
                rows[8][1]=[]
            elif mode=='ambiguous':
                rows[8][1].append(rows[8][1][0].copy())
            elif mode=='time':
                del rows[8]
            else:
                del rows[8:]
            result=check(rows)
            self.assertEqual(result['kind'],'lost',mode)
            self.assertEqual(result['trail'][-1][0],3.5)
            self.assertEqual(result['t'],dict(time=4.5,early_end=3.5).get(mode,4))

    def test_lane_context_must_return(self):
        rows=samples('opening')
        rows[6][2]=rows[7][2]=[]
        self.assertEqual(check(rows)['kind'],'opening')
        rows[8][2]=[]
        self.assertEqual(check(rows)['kind'],'lost')
        rows=samples('opening')
        rows[-1][2]=rows[-2][2]=[]
        self.assertEqual(check(rows)['kind'],'lost')

    def test_lateral_change_is_not_a_release(self):
        rows=samples('opening')
        for j,(_,boxes,_) in enumerate(rows[4:]):
            for edge in (0,2):
                boxes[0][edge]+=6*(j+1)
        self.assertEqual(check(rows)['kind'],'lateral')
        rows=samples('opening')
        case=data(rows)
        case['lateral']=[dict(t=4.23)]
        result=check(rows,case)
        self.assertEqual(result['kind'],'lateral')
        self.assertEqual(result['t'],4.23)
        self.assertEqual(result['trail'][-1][0],4.0)

    def test_stop_at_original_window_boundaries(self):
        rows=samples('opening')
        baseline=check(rows)
        rows.append([8.0,[],[]])
        case=data(rows)
        case['lateral']=[dict(t=1.4),dict(t=7.71)]
        self.assertEqual(check(rows,case),baseline)
        case['comparisons'][0]['cue']['seen']=1.51
        with self.assertRaises(ValueError):
            check(rows,case)

    def test_continuous_boxes_link_separate_cues_but_not_across_a_gap(self):
        rows=sequence(33)
        for missing in (False,True):
            if missing:
                rows[16][1]=[]
            case=data(rows)
            case['comparisons'].append(dict(cue=dict(t=10.2,seen=10,end=16.2)))
            review(rows,case)
            a,b=[p['cue']['release'] for p in case['comparisons']]
            self.assertNotIn('prevSeen',a)
            self.assertEqual(b.get('prevSeen'),None if missing else 1.5)
            self.assertEqual(a['kind'],b['kind'])
            self.assertEqual(b['kind'],'closing')


if __name__=='__main__':
    unittest.main()
