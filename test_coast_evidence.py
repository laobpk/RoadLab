"""Synthetic ADAS Recorder clock, orientation and missing-data checks."""
import unittest
import numpy as np
from coast_evidence import screen


def synthetic(axis=2, sign=-1, gap=None, turn=False):
    t = np.arange(245, dtype=float)
    speed = 13 + np.sin(t*.72)
    speed[113:] = 31 + np.sin(t[113:]*.77)
    speed[181:190] = np.r_[32,32,32-.4*np.arange(1,8)]
    bearing = np.full_like(t, 359.9)
    bearing[182:] = .1
    if turn:
        bearing[185] = 12
    # Speed observations arrive 250 ms after the corresponding motion.
    imu_time = np.arange(-100, 12451)/50
    if gap == 'imu':
        imu_time = imu_time[(imu_time<184)|(imu_time>186)]
    xyz = np.zeros((len(imu_time),3))
    xyz[:, (axis+1)%3] = 9.81
    xyz[:, axis] = np.diff(speed)[np.floor(imu_time+.25).astype(int).clip(0,len(t)-2)]*sign
    if gap == 'gps':
        t, speed, bearing = [np.delete(v,185) for v in (t,speed,bearing)]
    return screen(t,speed,bearing,np.full_like(t,4),
                  (imu_time,xyz),(imu_time,np.zeros_like(xyz)))


class EvidenceTest(unittest.TestCase):
    def test_mount_direction_delay_and_disjoint_windows(self):
        for axis, sign in [(2,-1),(0,1),(1,-1)]:
            fit, samples = synthetic(axis,sign)
            self.assertEqual(fit['lag'],.25)
            self.assertGreater(fit['check'],.99)
            self.assertEqual(len(samples),1)
            self.assertAlmostEqual(samples[0]['drop'],8.64)
            self.assertAlmostEqual(samples[0]['imu'],.4)
            self.assertAlmostEqual(samples[0]['gps'],.4)

    def test_reject_gaps_and_turns(self):
        for options in [dict(gap='gps'), dict(gap='imu'), dict(turn=True)]:
            fit, samples = synthetic(**options)
            self.assertIsNotNone(fit)
            self.assertFalse(samples)


if __name__ == '__main__':
    unittest.main()
