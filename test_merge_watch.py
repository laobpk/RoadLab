"""Synthetic checks for temporal order, track isolation, and visual evidence."""
import unittest
from unittest.mock import patch
from merge_signal import observe, regular_rows
from merge_watch import link, right_boundary, run, summarize

LINES = [[y,370+2*(y-212),382+2*(y-212)] for y in [191,202,212,223,234]]


def scenario(centers=(464,454,444,434,424), flashes=(4,12), lines=LINES, lead=False):
    rows=[]
    for i,c in enumerate(centers):
        boxes=[[c-40,156,c+40,212,.95]]
        if lead:
            boxes.append([245,139,355,240,.9])
        rows.append([i*.5,boxes,lines])
    stream=[]
    for n in range(25):
        x=centers[n//5]
        obs=[[x-14,175,20,9,4]] if any(0<=n-f<2 for f in flashes) else []
        stream.append([n/10,obs])
    return rows,stream


class WatchTests(unittest.TestCase):
    def test_future_cannot_create_past_alert(self):
        rows,stream=scenario()
        tr,=run(rows,stream)
        self.assertEqual(tr.watch,1)
        self.assertEqual(tr.decision,1.3)
        for n in range(1,len(stream)+1):
            cut=stream[n-1][0]
            prefix,=run([row for row in rows if row[0]<=cut],stream[:n])
            self.assertEqual(prefix.watch,1 if cut>=1 else None)
            self.assertEqual(prefix.decision,1.3 if cut>=1.3 else None)

    def test_distinguishes_box_in_front_without_suppressing(self):
        for lead in (True,False):
            report=summarize(run(*scenario(lead=lead)),2.5)
            event,=report['events']
            self.assertEqual(event['kind'],'joint')
            self.assertEqual(event['context'],'lead' if lead else 'unknown')

    def test_no_promotion_with_steady_light_or_nonclosing_vehicle(self):
        for args in [dict(centers=[430]*5),dict(flashes=range(3,21)),dict(flashes=(5,)),
                     dict(flashes=(3,19)),dict(lines=[])]:
            tracks=run(*scenario(**args))
            self.assertFalse(summarize(tracks,2.5)['events'])
        rows,stream=scenario()
        for _,lights in stream:
            if lights:
                x,y,*tail=lights[0]
                lights.append([x+40,y,*tail])
        self.assertFalse(summarize(run(rows,stream),2.5)['events'])

    def test_motion_path_tolerates_saturated_tail_lights(self):
        rows,stream=scenario(centers=[445,435,422,407,388])
        for _,lights in stream:
            if lights:
                lights[0][2:]=[800,46,40]
        event,=summarize(run(rows,stream),2.5)['events']
        self.assertEqual(event['kind'],'motion')
        self.assertEqual(event['flashes'],[])

    def test_repeat_signal_when_already_close_to_boundary(self):
        tr,=run(*scenario(centers=[424,411,393,385,375]))
        self.assertIsNotNone(tr.decision)
        self.assertLess(tr.samples[2][6],.25)

    def test_lane_loss_or_frame_gap_blocks_promotion(self):
        rows,stream=scenario()
        rows[1][2]=[]
        # No decision while a missing measurement is still in the 3-sample window.
        self.assertIsNone(run(rows,stream[:20])[0].decision)
        self.assertEqual(run(rows,stream)[0].decision,2.0)
        rows,stream=scenario()
        self.assertIsNone(run(rows,stream[:7]+stream[10:])[0].decision)
        self.assertIsNone(right_boundary(LINES[:2]))
        self.assertIsNone(right_boundary([[y,a+95,b+95] for y,a,b in LINES]))

    def test_never_carry_tracks_across_conflicts_or_missing_box(self):
        box=[372,156,460,212,.9]
        a=link([], [box],0,None)
        self.assertIsNot(link(a,[box],1,None)[0],a[0])
        split=link(a,[box,box],.5,None)
        self.assertTrue(all(t is not a[0] for t in split))
        self.assertEqual(link(a,[],.5,None),[])

    def test_regular_sampling_and_no_future_roi(self):
        rows,stream=scenario()
        rows=rows[1:]
        rows.insert(1,[.6,[],[]])
        self.assertEqual([t for t,*_ in regular_rows(rows)],[.5,1,1.5,2])
        with patch('merge_signal.components',return_value=['observed']):
            result=list(observe([(t,None) for t in [.1,.4,.5,.6,1.,2.6]],rows))
            self.assertEqual([bool(c) for _,c in result],[False,False,True,True,True,False])


if __name__=='__main__':
    unittest.main()
