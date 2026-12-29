"""Offline replay checks without a phone, GPU, recordings or model files."""
import json
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

import gpu_replay as replay


class ReplayTests(unittest.TestCase):
    def test_profile_needs_real_cuda_convolutions(self):
        def node(op, provider):
            return dict(cat='Node', args=dict(op_name=op, provider=provider))
        cpu='CPUExecutionProvider'
        conv=node('Conv',replay.CUDA)
        for trace in ([],[node('Shape',replay.CUDA)],[node('Conv',cpu)],
                      [conv,node('FusedConv',cpu)]):
            with self.assertRaises(RuntimeError):
                replay.verify_profile(trace)
        audit=replay.verify_profile([conv,node('FusedConv',replay.CUDA),node('Shape',cpu)])
        self.assertEqual(audit['convolutions'],{replay.CUDA:2})

    def test_grid_changes_rate_without_dupes_or_gap_fill(self):
        frames=[(i/15,i) for i in range(60) if i<30 or i>=45]
        selected=list(replay.scheduled(frames,[dict(start=1,end=2)]))
        self.assertEqual([n for _,n in selected[:2]],[0,8])
        self.assertEqual(sum(1<=t<2 for t,_ in selected),10)
        self.assertEqual([n for t,n in selected if t>=2],[45,53])
        self.assertEqual(len(selected),len(set(selected)))
        for t in [0,-1,float('nan')]:
            with self.assertRaises(ValueError):
                list(replay.scheduled([(0,None),(t,None)],[]))

    def test_sensor_offset_and_gps_quality(self):
        with TemporaryDirectory() as tmp:
            folder=Path(tmp)
            (folder/'camera_timestamps.csv').write_text(
                'sensor_timestamp_ns,codec_pts_us\n10500000000,500000\n')
            (folder/'gps.csv').write_text(
                'location_elapsed_ns,speed_mps,accuracy_m\n'
                '9000000000,20,3\n10000000000,20,3\n11500000000,20,90\n'
                '12000000000,20,0\nbad,5,5\n13000000000,10,7\n12500000000,30,7\n')
            self.assertEqual(replay.read_speed(folder),[[0,72],[3,36]])

    def test_motion_windows_skip_gaps_clamp_to_clip(self):
        slow=[[i,98-i] for i in range(7)]
        self.assertEqual(replay.find_events(slow,7)[0]['title'],'高速缓降')
        fast=[[i,62-i*6] for i in range(7)]
        event,=replay.find_events(fast,7)
        self.assertEqual((event['title'],event['start'],event['end']),('明显减速',0,7))
        fast[4][0]+=2
        self.assertEqual(replay.find_events(fast,7)[0]['title'],'行程抽检')
        self.assertEqual(replay.find_events([],12,[11])[0]['peak'],11)

    def test_cache_survives_spot_checks_and_rebuilds_missing_html(self):
        with TemporaryDirectory() as tmp:
            root=Path(tmp)
            folder=root/'private trip'/'20261229_193325'
            folder.mkdir(parents=True)
            manifest=folder/'session.json'
            manifest.write_text(json.dumps(dict(id=folder.name,status='STOPPED')))
            for name in ['gps.csv','camera.mp4','camera_timestamps.csv']:
                (folder/name).write_bytes(b'synthetic')
            for name in ['perception.py','experiment_yolop_objects.py']:
                (root/name).touch()
            model=root/'test.onnx'
            model.write_bytes(b'')
            with patch.multiple(replay,MODEL=model,KNOWN_MODEL=replay.hashlib.sha256(b'').hexdigest(),
                                REPLAY=root,OUTPUT=root/'out'), \
                 patch.object(replay,'CudaDetector') as detector, \
                 patch.object(replay,'process',side_effect=lambda *a:dict(rows=[[0,[],[]]],gpu='</script>',seconds=1)):
                page,=replay.analyze([folder],[])
                html=page.read_text(encoding='utf8')
                self.assertNotIn('/*REPORT*/null',html)
                self.assertIn('private%20trip/',html)
                self.assertIn(r'\u003c/script>',html)
                page.unlink()
                replay.analyze([folder],[])
                self.assertTrue(page.is_file())
                detector.assert_called_once()
                single,=replay.analyze([folder],[12])
                self.assertNotEqual(single,page)
                replay.analyze([folder],[])
                self.assertEqual(detector.call_count,2)
                (folder/'gps.csv').write_bytes(b'changed')
                replay.analyze([folder],[])
                self.assertEqual(detector.call_count,3)
                manifest.write_text(json.dumps(dict(id=folder.name,status='RECORDING')))
                self.assertEqual(replay.analyze([folder],[]),[])
                self.assertEqual(detector.call_count,3)


if __name__ == '__main__':
    unittest.main()
