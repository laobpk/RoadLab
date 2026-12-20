"""JPEG-only inference contract and parity with the Recorder's reference decoder."""
import base64
from io import BytesIO
import json
from pathlib import Path
import unittest
from unittest.mock import patch
from PIL import Image
import drive_vision as vision


def jpeg(image, fmt='JPEG'):
    buf = BytesIO()
    image.save(buf, format=fmt, quality=92)
    return {'image': base64.b64encode(buf.getvalue()).decode('ascii')}


class DriveVisionTests(unittest.TestCase):
    def test_reject_malformed_wrong_size_and_truth(self):
        frame = Image.new('RGB', (640, 360))
        invalid = [None, {}, 12, {'image': None}, {'image': '?*'}, {'image': 'x'*1_000_001},
                   jpeg(frame, 'PNG'), jpeg(frame.resize((320, 180))), dict(jpeg(frame), actors=[]),
                   {'image': jpeg(frame)['image'][:-12]}]
        with patch.object(vision, '_detect', side_effect=AssertionError('Unexpected inference')):
            for case in invalid:
                with self.assertRaises(ValueError):
                    vision.infer(case)

    def test_rgb_and_shape(self):
        with patch.object(vision, '_detect', return_value=[]) as mock:
            result = vision.infer(jpeg(Image.new('RGB', (640, 360), 'red')))
            rgb = mock.call_args.args[0]
            self.assertEqual(rgb.shape, (360, 640, 3))
            self.assertGreater(rgb[0, 0, 0], 240)
            self.assertLess(rgb[0, 0, 2], 10)
            self.assertEqual(result['boxes'], [])
            self.assertGreaterEqual(result['ms'], 0)
            self.assertEqual(result['model'], vision.MODEL)
            json.dumps(result, allow_nan=False)

    def test_errors_surface_as_value_error(self):
        with patch.object(vision, '_detect', side_effect=RuntimeError('inference error')):
            with self.assertRaises(ValueError):
                vision.infer(jpeg(Image.new('RGB', (640, 360))))

    @unittest.skipUnless((vision.REPLAY/'models/yolox.onnx').is_file(), 'Local Recorder model missing')
    def test_reference_parity_synthetic_front(self):
        # Only the pixels of a synthetic front camera are read. No actor state or replay JSON.
        atlas = next(iter(sorted((Path(__file__).parent/'build/bev').glob('*/000.jpg'))), None)
        if atlas:
            with Image.open(atlas) as image:
                payload = jpeg(image.crop((0, 0, 640, 360)))
        else:
            payload = jpeg(Image.new('RGB', (640, 360)))
        result = vision.infer(payload)
        session, grid, decoder = vision._load()
        ref = decoder.Engine.__new__(decoder.Engine)
        ref.objects = session
        ref.grid = grid[:, :2].astype('int64')
        ref.strides = grid[:, 2:].astype('int64')
        expected = ref.infer_objects(vision._decode(payload), vision.THRESHOLD)
        self.assertEqual(len(expected), len(result['boxes']))
        for obj, (l, t, r, b, score, label) in zip(expected, result['boxes']):
            self.assertTrue(0 <= l < r <= 640 and 0 <= t < b <= 360)
            self.assertEqual(label, obj['label'])
            self.assertAlmostEqual(score, obj['score'], places=4)
            for got, rel, dim in zip((l, t, r, b), obj['box'], (640, 360, 640, 360)):
                self.assertAlmostEqual(got, rel*dim, delta=.011)
        json.dumps(result, allow_nan=False)


if __name__ == '__main__':
    unittest.main()
