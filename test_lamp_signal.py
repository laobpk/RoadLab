"""No footage, GPS coordinates, GPU or external tools required."""
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch
import unittest

import numpy as np

import lamp_pixels
import lamp_signal
import lamp_review
from test_interaction import LINES


def chip(on=True):
    a=np.full((30,40,3),40,dtype=np.uint8)
    if on:
        a[3:5,13:27]=[250,55,70]
        a[9:14,2:10]=[251,20,58]
        a[9:14,30:38]=[251,20,58]
    return a


class Frame:
    def to_ndarray(self,format):
        assert format=='rgb24'
        return np.ones((720,1280,3),np.uint8)*25


def exercise(crops,change=None):
    rows=[[i/2,[[280,170,320,202,.95]],LINES] for i in range(len(crops))]
    if change:
        change(rows)
    return lamp_signal.run(rows,[[i,0] for i in range(len(rows))],np.stack(crops))


class LampTests(unittest.TestCase):
    def test_confirmation_needs_both_observations(self):
        imgs=[chip(False)]*2+[chip()]*5
        event,=exercise(imgs)
        self.assertEqual((event['onset'],event['t'],event['role']),(1,1.5,'lead'))
        self.assertEqual(exercise(imgs[:4]),[event])
        self.assertFalse(exercise(imgs[:3]))
        self.assertFalse(exercise([chip()]*7))

    def test_reject_amber_steady_and_one_sided(self):
        for kind in ('yellow','roof','side','constant','white','single'):
            a=chip()
            if kind=='yellow':
                a[9:14,2:10]=[255,151,0]
            elif kind=='roof':
                a[:8]=30
            elif kind=='side':
                a[:,-12:]=30
            elif kind=='constant':
                a[:]=40
            elif kind=='white':
                a[:]=255
            b=chip(False) if kind=='single' else a
            self.assertFalse(exercise([chip(False)]*2+[a,b]),kind)

    def test_reset_on_gap_ambiguity_and_lane_loss(self):
        for kind in ('missing','stale','lost','switch'):
            def modify(rows):
                if kind=='missing':
                    rows[2][2]=[]
                elif kind=='stale':
                    rows[3][0]=2.
                elif kind=='lost':
                    rows[1][1].append(rows[1][1][0])
                else:
                    rows[2][1]=[[257,160,343,211,.94]]
            self.assertFalse(exercise([chip(False)]*2+[chip()]*2,modify))

    def test_frame_clock_and_cache(self):
        rows=[[0,[],[]],[.502,[[281,162,319,201,.9]],[]]]
        frames=[(0,Frame()),(.06,Frame()),(.502,Frame())]
        hit,=list(lamp_pixels.sample(iter(frames),rows))
        self.assertEqual(hit[:2],(1,0))
        self.assertEqual(hit[2].shape,(30,40,3))
        with self.assertRaises(ValueError):
            list(lamp_pixels.sample(frames[:-1],rows))
        with self.assertRaises(ValueError):
            list(lamp_pixels.sample([(0,Frame()),(.52,Frame())],rows))
        with TemporaryDirectory() as tmp,patch.object(lamp_pixels,'source_frames',return_value=frames) as read:
            cache=Path(tmp)/'features.npz'
            args=(Path(tmp)/'video',rows,'ver',cache)
            first=lamp_pixels.load(*args,extract=True)
            second=lamp_pixels.load(*args,extract=True)
            self.assertEqual(read.call_count,1)
            self.assertEqual(first[1].shape,(1,13))
            self.assertTrue(np.array_equal(first[1],second[1]))
            with np.load(cache,allow_pickle=False) as payload:
                self.assertEqual(set(payload.files),{'tag','indices','features'})
            self.assertIsNone(lamp_pixels.load(args[0],rows,'new',cache))

    def test_speed_reference_and_gaps(self):
        fixes=[[t,96 if t!=5 else 84] for t in range(10)]
        result=lamp_review.outcome([fixes],1.4)
        self.assertEqual((result['gps'],result['delta'],result['low']),(2,12,5))
        self.assertIsNone(lamp_review.outcome([fixes],4))
        self.assertIsNone(lamp_review.outcome([fixes[:4],fixes[5:]],1))

    def test_outcome_table_never_backdates_light(self):
        g=[[t,100] for t in range(12)]
        rows=[[t,[],[]] for t in range(12)]
        result=dict(observations=[dict(t=t,state='unknown') for t in range(12)])
        event=dict(onset=4.8,t=5.3,role='side')
        m=lamp_review.annotate([event],rows,[g],result)['matrix']
        self.assertEqual(m['side'],[0,0])
        self.assertEqual(m['none'],[0,3])

    def test_no_timing_credit_after_identity_change(self):
        x=[280,160,320,190]
        event=dict(role='lead',t=0,trail=[dict(box=x)])
        rows=[[0,[x+[.9]],[]],[.5,[[220,125,380,230,.9]],[]]]
        obs=[dict(t=0),dict(t=.5,since=.5)]
        self.assertIsNone(lamp_review.motion_check(rows,obs,0,event))


if __name__=='__main__':
    unittest.main()
