"""Offline driver notes and optional high-rate windows. No real recordings."""
from copy import deepcopy
import json
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import MagicMock, patch

from gpu_replay import atomic
import trip_context as ctx


class ContextTests(unittest.TestCase):
    def setUp(self):
        self.trip = '20260101_100000'
        self.data = dict(sourceFrames=900,duration=60,gps=[],key='fixture',seconds=1.0,
                         events=[dict(peak=10,title='明显减速',start=2,end=20)],
                         rows=[[30,[],[]],[31,[],[]]])
        self.driver = dict(peak=10,motion='明显减速',label='排队',driver='准备右转',
                           marks=[[24,'进入弯道']])
        self.merge = dict(peak=30,window=[27,35],label='并线',detail='额外复核',native=True,
                          trace=dict(imu=[[30,.1],[30.1,0],[30.2,-.1]],
                                     flashes=[[30,30.1]],crossing=30.2))
        self.spec = dict(session=self.trip,sourceFrames=900,items=[self.merge,self.driver])

    def parse(self):
        return ctx.annotated_events(self.data,self.trip,self.spec)

    def test_addition_is_separate_from_driver_account_and_raw_labels(self):
        before = deepcopy(self.data)
        approach,merge = self.parse()
        self.assertEqual(approach['driver'],'准备右转')
        self.assertEqual(approach['title'],'明显减速')
        self.assertEqual(approach['marks'][0][0],24)
        self.assertNotIn('driver',merge)
        self.assertEqual(merge['trace']['crossing'],30.2)
        self.assertEqual(before,self.data)

    def test_reject_stale_or_ambiguous_binding(self):
        for field,value in [('sourceFrames',1),('session','20260101_100001'),
                            ('items',[self.driver,self.driver]),('items',[{**self.driver,'peak':11}]),
                            ('items',[{**self.driver,'motion':'高速缓降'}]),
                            ('items',[{**self.driver,'marks':[[65,'越界']]}]),
                            ('items',[{**self.merge,'window':[16,25]}])]:
            with self.subTest(field=field),patch.dict(self.spec,{field:value}),self.assertRaises(ValueError):
                self.parse()

    def test_no_bridging_gaps_or_mislabelling_flash_windows(self):
        for changes in [dict(imu=[[30,1],[31,0]]),dict(crossing=31),dict(flashes=[[30,29]])]:
            with patch.dict(self.merge['trace'],changes), self.assertRaises(ValueError):
                self.parse()

    def test_only_rendering_changes_when_driver_text_changes(self):
        with TemporaryDirectory() as tmp, patch.object(ctx,'NOTES',Path(tmp)), \
             patch.object(ctx,'missing_frames',return_value=[[30.1,[],[]]]) as extra:
            folder = Path(tmp)/self.trip
            folder.mkdir()
            notes = Path(tmp)/(self.trip+'.json')
            cache = folder/'analysis.json'
            atomic(cache,json.dumps(self.data))
            factory = MagicMock()
            factory.return_value.audit = {}
            def render():
                return ctx.decorate(self.data,folder,folder,factory,[],atomic)
            atomic(notes,json.dumps(self.spec))
            stamp = ctx.report_stamp(folder,cache,[])
            self.assertEqual([row[0] for row in render()['rows']],[30,30.1,31])
            self.driver['driver'] = '右转车道排队'
            atomic(notes,json.dumps(self.spec))
            self.assertNotEqual(stamp,ctx.report_stamp(folder,cache,[]))
            self.assertEqual(render()['events'][0]['driver'],'右转车道排队')
            self.assertEqual(ctx.decorate(self.data,folder,folder,factory,[10],atomic),self.data)
            notes.unlink()
            self.assertNotIn('driver',render()['events'][0])
            self.assertEqual(json.loads(cache.read_text(encoding='utf8')),self.data)
            factory.assert_called_once()
            extra.assert_called_once()


if __name__=='__main__':
    unittest.main()
