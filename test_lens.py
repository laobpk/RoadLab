"""Geometry and failure handling for the virtual fisheye rig."""
import unittest
import numpy as np
from lens_calibration import project,estimate,find_dots,FIELDS

class CalibrationTests(unittest.TestCase):
    def test_optical_axis_and_rim(self):
        points=np.array([[0,1],[1,0],[-1,0]],float)
        for k in (-.22,0,.25):
            image=project(points,(0,0,0,0,0,0),180,k)
            np.testing.assert_allclose(image,[[256,256],[506,256],[6,256]],atol=1e-8)

    def test_roll_and_yaw(self):
        points=np.array([[1,0],[1,-1]],float)
        normal=project(points,(0,0,0,90,0,0),180,0)
        rolled=project(points,(0,0,0,90,0,90),180,0)
        np.testing.assert_allclose(normal,[[256,256],[381,256]])
        np.testing.assert_allclose(rolled,[[256,256],[256,131]])

    def test_fit_from_noisy_permuted_points(self):
        pose=[.13,2.15,.87,2,19,-1]
        pts=np.array([(x,s) for x in np.arange(-3,3.2,.8) for s in [2.9,3.6,4.8,6.4]])
        rng=np.random.default_rng(17)
        for angle in (180,190,200):
            uv=project(pts,pose,angle,-.065)
            dots=rng.permutation(uv+rng.normal(0,.08,uv.shape))
            guess=dict(zip(FIELDS,[.14,2.14,.89,3,19.5,-1.3]),k=-.065,fov=angle)
            result=estimate(pts,dots,guess)
            self.assertLess(result['after'],.2)
            self.assertLess(result['after'],result['before'])
            np.testing.assert_allclose([result['mount'][k] for k in FIELDS][:3],pose[:3],atol=.01)
            np.testing.assert_allclose([result['mount'][k] for k in FIELDS][3:],pose[3:],atol=.12)

    def test_unusable_frame(self):
        dots=find_dots(np.zeros((512,512,3),np.uint8))
        self.assertEqual(dots.shape,(0,2))
        with self.assertRaises(ValueError):
            estimate(np.zeros((12,2)),dots,dict(zip(FIELDS,[0,2,1,0,0,0]),k=0,fov=190))
