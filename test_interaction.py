"""Synthetic prefix and relative ordering checks. No private footage or GPU."""
import unittest

from interaction import predict, rank
from interaction_data import windows, anchors
from interaction_report import make_case, stats
from merge_watch import Track

LINES = [[y,220-1.8*(y-212)-5,220-1.8*(y-212)+5,
          380+1.8*(y-212)-5,380+1.8*(y-212)+5] for y in (191,202,212,223,234)]


def make_rows(right=(83,209),lead=(35,190),lines=LINES):
    rows=[]
    for i in range(46):
        t=i/15
        x=432-13*t
        w,b=right
        boxes=[[x-w/2,b-40,x+w/2,b,.91]]
        if lead:
            w,b=lead
            boxes.append([300-w/2,b-38,300+w/2,b,.88])
        rows.append([t,boxes,lines])
    return rows


def freeze(rows,at=15):
    return predict(rows,1,[rows[at][0],*rows[at][1][0][:4]])


class InteractionTests(unittest.TestCase):
    def test_order_depends_on_both_vehicles(self):
        a=freeze(make_rows())
        b=freeze(make_rows(lead=(120,237)))
        self.assertEqual(a['target'],b['target'])
        self.assertEqual(a['order'],'between')
        self.assertEqual(b['order'],'beyond')
        self.assertEqual([x['slot'] for x in b['forecasts']],['beyond','beyond'])

    def test_conflict_short_history_and_missing_lead_are_not_clear_path(self):
        for kwargs in [dict(lines=[]),dict(lead=None),dict(lead=(80,195)),dict(lead=(35,220))]:
            s=freeze(make_rows(**kwargs))
            self.assertEqual(s['order'],'unknown')
            self.assertTrue(s['reason'])
        self.assertEqual(predict(make_rows()[12:],1,[1,377.5,169,460.5,209])['order'],'unknown')

    def test_prediction_uses_a_prefix_only(self):
        raw=make_rows()
        before=freeze(raw)
        self.assertEqual(before,freeze(raw[:16]))
        for row in raw[16:]:
            row[1].clear()
        self.assertEqual(before,freeze(raw))
        self.assertEqual(1,before['targetTrail'][-1][0])
        self.assertEqual(before['leadTrail'][-1][0],1)

    def test_old_observation_must_resolve_through_real_frames(self):
        rows=make_rows()
        self.assertEqual(freeze(rows,9)['target'],rows[15][1][0][:4])
        rows[12][1].clear()
        self.assertIsNone(freeze(rows,9)['target'])
        self.assertIsNone(freeze(rows,1)['target'])

    def test_unverified_outcomes_do_not_count_as_errors_or_success(self):
        raw=make_rows()
        anchor=dict(time=1,seed=[1,*raw[15][1][0][:4]],journey=[],early=True,mode='motion')
        complete=make_case(raw,anchor)
        missing=make_case(raw[:16],anchor)
        self.assertEqual(complete['steps'],missing['steps'])
        self.assertFalse(missing['checks'][0][0]['available'])
        for i in (0,1):
            s=stats([complete,missing],i)
            self.assertEqual((s['count'],s['inferred'],s['compared'],s['same'],s['paired']),(2,2,1,1,1))
            self.assertEqual(s['linear'],0)
            self.assertGreater(s['hold'],s['error'])

    def test_review_anchor_cannot_use_a_later_update(self):
        raw=make_rows()
        tr=Track(approach=.5,decision=1.05,samples=[[t,*b[0][:4],0,0] for t,b,_ in raw])
        early,late=anchors([tr])
        self.assertEqual(late['seed'][0],1)
        self.assertTrue(early['early'])
        self.assertLess(max(s[0] for s in late['journey']),late['time'])
        self.assertEqual(windows([early,late],3),[[0,3]])
        self.assertEqual(windows([],3),[])


if __name__=='__main__':
    unittest.main()
