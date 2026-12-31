"""Synthetic IMU, no GPS, images or measured steering."""
import json
from pathlib import Path
import tempfile
import unittest

from flow_yaw import evidence


class YawTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.folder = Path(tmp.name)
        # Camera starts at video PTS 1.5, sensor clock 101.5.
        (self.folder/'camera_timestamps.csv').write_text(
            'sensor_timestamp_ns,codec_pts_us\n101500000000,1500000\n')
        self.cross = dict(t=10,side='L')

    def write(self, sign=1, mode='pair', axis=0):
        with (self.folder/'imu.csv').open('w') as f:
            f.write('sensor_timestamp_ns,type,x,y,z,accuracy\n')
            for i in range(300,701):
                ns = 100000000000+i*20000000
                a,g = [0.]*3,[0.]*3
                a[axis] = 9.81
                if mode=='tilt' and i>=500:
                    a[axis] = 0
                    a[(axis+1)%3] = 9.81
                yaw = .03 if 400<=i<475 else -.02 if 525<=i<600 else 0
                if mode=='bend':
                    yaw = abs(yaw)
                if mode=='flat':
                    yaw = .02
                if mode=='pulse':
                    yaw = .15 if i==417 else -.15 if i==570 else 0
                g[axis] = yaw*sign
                g[(axis+1)%3] = .06
                f.write(f'{ns},accel,{a[0]},{a[1]},{a[2]},3\n')
                if mode!='gap' or not 486<i<514:
                    f.write(f'{ns},gyro,{g[0]},{g[1]},{g[2]},3\n')

    def test_projection_and_clock(self):
        for axis in range(3):
            self.write(axis=axis)
            result, = evidence(self.folder,[self.cross])
            self.assertTrue(result['agree'])
            self.assertEqual(len(result['curve']),32)
            self.assertAlmostEqual(result['peak'],1.719,places=2)
            self.assertAlmostEqual(result['returnPeak'],1.146,places=2)
            self.assertAlmostEqual(result['first'],8,delta=.25)
            json.dumps(result,allow_nan=False)

    def test_does_not_copy_visual_direction(self):
        self.write(sign=-1)
        result = evidence(self.folder,[self.cross,None,dict(t=10,side='R'),dict(t=5,side='R')])
        self.assertFalse(result[0]['agree'])
        self.assertEqual(result[0]['side'],'R')
        self.assertIsNone(result[1])
        self.assertTrue(result[2]['agree'])
        self.assertEqual(result[0]['curve'],result[2]['curve'])
        self.assertIsNone(result[3])

    def test_reject_missing_disturbed_and_unpaired(self):
        self.assertEqual(evidence(self.folder,[self.cross]),[None])
        for mode in ('gap','tilt','bend','flat','pulse'):
            with self.subTest(mode=mode):
                self.write(mode=mode)
                self.assertEqual(evidence(self.folder,[self.cross]),[None])


if __name__=='__main__':
    unittest.main()
