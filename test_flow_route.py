"""Synthetic traces only. No recorder folders or video required."""
import csv
import math
import tempfile
import unittest
from pathlib import Path

import flow_route


def straight(speed=25, east=0, north=0, heading=0):
    return [(east, north + speed * t, speed, heading) for t in range(101)]


class RouteTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        self.source = self.trace(straight())

    def trace(self, points, *, missing=(), bad=(), invalid=()):
        folder = self.root / str(len(list(self.root.iterdir())))
        folder.mkdir()
        zero = 500_000_000_000
        with (folder / "camera_timestamps.csv").open("w", newline="") as f:
            writer = csv.writer(f)
            writer.writerow(["sensor_timestamp_ns", "codec_pts_us"])
            writer.writerow([zero + 250_000_000, 250_000])
        with (folder / "gps.csv").open("w", newline="") as f:
            writer = csv.writer(f)
            writer.writerow(["location_elapsed_ns", "elapsed_ns", "lat", "lon", "speed_mps",
                             "bearing_deg", "accuracy_m"])
            for t, (x, y, speed, bearing) in enumerate(points):
                if t in missing:
                    continue
                stamp = zero + t * 1_000_000_000
                # Acquisition time is independent of irregular callback latency.
                writer.writerow([stamp, stamp + (t % 3) * 200_000_000,
                                 "nan" if t in invalid else math.degrees(y / 6_371_000),
                                 math.degrees(x / 6_371_000), speed, bearing, 25 if t in bad else 4])
        return flow_route.load(folder)

    def pair(self, other):
        return flow_route.match(self.source, 8.5, 68.5, other)

    def test_interpolates_original_pts_and_accepts_lane_offset(self):
        result = self.pair(self.trace(straight(20, east=3, north=10, heading=359)))
        profile = result.pop("profile")
        self.assertEqual(profile[0], [0, 0, 0])
        self.assertEqual(profile[-1], [result["metres"], 60, result["seconds"]])
        for a, b in zip(profile, profile[1:]):
            self.assertTrue(50 <= b[0] - a[0] <= 100)
            self.assertLess(a[1], b[1])
            self.assertLess(a[2], b[2])
        self.assertEqual(result, dict(start=10.125, end=85.125, seconds=75,
                                      metres=1500, samples=76))

    def test_spacing_is_independent_of_pace(self):
        target = straight()
        for t in range(101):
            y = 20 * t if t <= 40 else 800 + 30 * (t - 40)
            target[t] = (0, y, 20 if t <= 40 else 30, 0)
        result = self.pair(self.trace(target))
        self.assertEqual(result["seconds"], 59.79)
        # Target loses nearly six seconds in the first 588 m and recovers by the end.
        profile = result["profile"]
        peak = max(profile, key=lambda p: p[2] - p[1])
        self.assertAlmostEqual(peak[0], 587.5, delta=75)
        self.assertGreater(peak[2] - peak[1], 5)
        self.assertEqual(profile[-1], [1500, 60, 59.79])

    def test_parallel_route_detour_and_heading_divergence(self):
        self.assertIsNone(self.pair(self.trace(straight(east=9))))
        detour = [(max(0, 26 - abs(t - 30) * 2), 25 * t, 25, 0) for t in range(101)]
        self.assertIsNone(self.pair(self.trace(detour)))
        turn = straight()
        turn[30:34] = [(0, 25 * t, 25, 50) for t in range(30, 34)]
        self.assertIsNone(self.pair(self.trace(turn)))

    def test_opposite_direction_and_multiple_passes(self):
        self.assertIsNone(self.pair(self.trace([(0, y, v, 180) for _, y, v, _ in straight()[::-1]])))
        self.assertIsNone(self.pair(self.trace(straight() * 2)))

    def test_length_mismatch_even_with_close_samples(self):
        weave = [(3 * (-1) ** t, 25 * t, 25, 0) for t in range(101)]
        self.assertIsNone(self.pair(self.trace(weave)))

    def test_exact_fixes_on_both_endpoints_count_once(self):
        result = flow_route.match(self.source, 10, 70, self.trace(straight()))
        self.assertEqual(result["seconds"], 60)

    def test_gaps_in_either_drive_are_never_bridged(self):
        for reason in ("missing", "bad", "invalid"):
            with self.subTest(reason=reason):
                broken = self.trace(straight(), **{reason: [40]})
                self.assertIsNone(self.pair(broken))
                self.assertIsNone(flow_route.match(broken, 8.5, 68.5, self.source))
        jump = straight()
        jump[30] = (0, 800, 25, 0)
        self.assertIsNone(self.pair(self.trace(jump)))

    def test_no_extrapolation_self_match_or_missing_data(self):
        self.assertIsNone(self.pair(self.source))
        self.assertIsNone(self.pair(flow_route.load(self.root)))
        self.assertIsNone(self.pair(self.trace(straight()[:60])))
        target = self.trace(straight())
        for start, end in [(8, 105), (8, 10), (-1, 60), (math.nan, 60), (60, 10)]:
            self.assertIsNone(flow_route.match(self.source, start, end, target))


if __name__ == "__main__":
    unittest.main()
