"""Synthetic tests, no personal routes or video required."""
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

import flow_report
from traffic_flow import analyze, exits, runs, fast_bands, motion, passage, picks, windows


def approach(side='R'):
    boxes = [[338,172,367,191,.9],[345,170,384,196,.9],[357,168,410,203,.9],
             [375,167,456,216,.9],[405,163,555,241,.9],[430,159,640,265,.9],
             [482,150,640,279,.9],[565,148,640,283,.9]]
    if side=='L':
        boxes = [[640-r,y,640-x,b,p] for x,y,r,b,p in boxes]
    return [[i/2,[b],[]] for i,b in enumerate(boxes)]+[[4,[],[]],[4.5,[],[]]]


def fixture(n=120):
    return dict(gps=[[i,90] for i in range(n+1)],events=[],duration=n,
                rows=[[i/2,[],[]] for i in range(n*2)])


class TestFlow(unittest.TestCase):
    def test_both_sides(self):
        rows = approach()
        for a,b in zip(rows,approach('L')):
            a[1].extend(b[1])
        a,b = exits(rows)
        self.assertEqual([a['side'],b['side']],['L','R'])
        self.assertEqual(a['t'],3.5)
        self.assertEqual(a['trail'][-1],[3.5,0,148,75,283])

    def test_reversed_stationary_and_reentry(self):
        rows = approach()
        self.assertEqual(exits([[i*.5,row[1],[]] for i,row in enumerate(rows[::-1])]),[])
        rows[8][1]=rows[6][1]
        self.assertFalse(exits(rows))
        rows = approach()
        for row in rows[:-2]:
            box = row[1][0]
            box[1]=175
            box[3]=250
        self.assertFalse(exits(rows))

    def test_initial_touch_alone_is_insufficient(self):
        rows=approach()
        self.assertFalse(exits(rows[:8]))
        self.assertFalse(exits(rows[:6]+[[3,[],[]],[3.5,[],[]]]))
        rows[4][1].append(rows[5][1][0])
        self.assertFalse(exits(rows))

    def test_missing_sample_or_conflicting_identity(self):
        rows=approach()
        self.assertFalse(exits(rows[:4]+rows[5:]))
        rows[4][1].append(rows[4][1][0])
        self.assertFalse(exits(rows))

    def test_dense_frames_never_increase_hits(self):
        data=fixture()
        data['rows'][:10]=approach()
        reference=analyze(data)
        self.assertEqual(len(reference['hits']),1)
        data['rows']=sorted(data['rows']+[[t+.1,b,l] for t,b,l in approach('L')])
        self.assertEqual(analyze(data),reference)

    def test_exposure_and_merged_old_windows(self):
        data=fixture()
        data['events']=[dict(start=1,end=20),dict(start=12,end=25)]
        data['gps'].pop(30)
        result=analyze(data)
        self.assertEqual(result['fast'],118)
        self.assertEqual(result['unseen'],94)
        self.assertEqual(result['wins'][0]['start'],31)
        self.assertEqual(fast_bands(runs([[0,79],[1,80],[2,81],[4,90],[5,82]])),[[1,2],[4,5]])

    def test_speed_recovery_cannot_hide_deceleration(self):
        v=[100]*61
        v[10:16]=[94,88,80,75,85,95]
        m=motion(v)
        self.assertEqual(m['fall'],25)
        self.assertEqual(m['drop'],20)
        self.assertFalse(m['steady'])
        self.assertEqual(motion([90]*61)['metres'],1500)
        self.assertEqual(motion([80,80,80,100])['sd'],8.7)

    def test_boundary_half_open_and_visibility(self):
        data=fixture()
        wins=list(windows([data['gps']],data['rows'],[{'t':60}],[]))
        self.assertEqual([wins[0]['count'],wins[-1]['count']],[0,1])
        data['rows']=data['rows'][6:]
        o=analyze(data)
        self.assertEqual(o['wins'][0]['start'],5)
        self.assertIsNone(passage(o,0,60))
        self.assertEqual(passage(o,5,70.5)['metres'],1638)
        self.assertIsNone(passage(o,0,200))

    def test_picks_never_use_prior_or_max_speed(self):
        ws=[dict(start=i,mean=v,old=old,steady=True,count=n,fall=10,sd=4)
            for i,v,n,old in [(0,120,2,False),(5,82,3,True),(15,130,1,False),
                              (65,90,2,False),(125,79,5,False)]]
        self.assertEqual(picks(ws),[1,3])
        for w in ws:
            w['old']=not w['old']
        self.assertEqual(picks(ws),[1,3])

    def test_no_gps(self):
        d=fixture()
        d['gps']=[]
        o=analyze(d)
        self.assertEqual((o['picks'],o['wins'],o['fast']),([],[],0))

    def test_publish_links_only_valid_sessions(self):
        with tempfile.TemporaryDirectory() as path:
            root=Path(path)
            name='20260101_000000'
            folder=root/name
            folder.mkdir()
            (folder/'camera.mp4').touch()
            page=folder/'index.html'
            page.write_text('<!--FLOW-->',encoding='utf8')
            cache=folder/'analysis.json'
            cache.write_text(flow_report.json.dumps(dict(fixture(),key='correct')),encoding='utf8')
            with patch.multiple(flow_report,SESSIONS=root,OUTPUT=root,key=lambda *args:'stale'):
                self.assertIsNone(flow_report.publish())
                self.assertEqual(page.read_text(encoding='utf8'),'<!--FLOW-->')
            with patch.multiple(flow_report,SESSIONS=root,OUTPUT=root,key=lambda *args:'correct'):
                html=flow_report.publish().read_text(encoding='utf8')
                self.assertNotIn('/*REPORT*/null',html)
                self.assertNotIn('_times',html)
                flow_report.publish()
                self.assertEqual(page.read_text(encoding='utf8').count('flow.html#'+name),1)


if __name__=='__main__':
    unittest.main()
