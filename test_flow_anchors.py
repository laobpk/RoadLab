"""Controlled crossings. Never read the user's anchor file or recorder folders."""
import csv
import json
import math
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

import flow_anchors
import flow_route

BASE = "20260101_080000"
SAME_DAY = "20260101_180000"
OTHER = "20260102_080000"
EXTRA = "20260103_080000"
ANCHOR = dict(label="A", id=BASE, start=8.5, end=68.5)


def travel(speed=20, stop=0):
    for t in range(1600 // speed + stop + 1):
        pause = min(stop, max(0, t - 680 // speed))
        yield (t - pause) * speed, 0 if 0 < pause < stop else speed


class AnchorTests(unittest.TestCase):
    def setUp(self):
        tmp = TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        self.config = self.root / "flow-anchors.json"
        paths = patch.multiple(flow_anchors, SESSIONS=self.root, CONFIG=self.config)
        paths.start()
        self.addCleanup(paths.stop)
        self.trips = [dict(id=name, hits=[], picks=[], wins=[], _times=[i / 2 for i in range(1001)])
                      for name in (BASE, SAME_DAY, OTHER, EXTRA)]
        self.write(BASE, travel())

    def write(self, name, points, missing=None):
        folder = self.root / name
        folder.mkdir()
        (folder / "camera_timestamps.csv").write_text("sensor_timestamp_ns,codec_pts_us\n0,0\n")
        with (folder / "gps.csv").open("w", newline="") as f:
            rows = csv.writer(f)
            rows.writerow(["location_elapsed_ns", "lat", "lon", "speed_mps", "bearing_deg",
                           "accuracy_m"])
            for t, (pos, speed) in enumerate(points):
                if t != missing:
                    rows.writerow([t * 10**9, math.degrees(pos / 6371000), 0, speed, 0, 4])

    def test_slow_passage_includes_stop_and_excludes_same_day(self):
        self.write(OTHER, travel(speed=4, stop=30))
        # Existing highlight comparisons keep the original 8 m/s boundary rule.
        self.assertIsNone(flow_route.match(flow_route.load(self.root / BASE), 8.5, 68.5,
                                           flow_route.load(self.root / OTHER)))
        self.config.write_text(json.dumps([ANCHOR]), encoding="utf-8-sig")
        anchor, = flow_anchors.collect(self.trips)
        result, = anchor["matches"]
        self.assertEqual(anchor["unmatched"], [EXTRA])
        self.assertEqual(anchor, dict(**ANCHOR, matches=[result], unmatched=[EXTRA]))
        self.assertEqual(set(result), {"id", "start", "end", "seconds", "metres", "samples", "profile"})
        self.assertEqual((result["id"], result["start"], result["end"]), (OTHER, 42.5, 372.5))
        self.assertEqual(result["seconds"], 330)
        self.assertEqual(result["profile"][-1], [1200, 60, 330])

    def test_repeat_and_missing_gps_are_unmatched(self):
        self.write(OTHER, list(travel()) * 2)
        self.write(EXTRA, travel(), missing=40)
        anchor, = flow_anchors.collect(self.trips, [ANCHOR])
        self.assertEqual(anchor, dict(**ANCHOR, matches=[], unmatched=[OTHER, EXTRA]))

    def test_stationary_boundary_and_video_gap_are_unmatched(self):
        self.write(OTHER, ((pos, 0 if 160 <= pos <= 180 else v) for pos, v in travel(4)))
        self.write(EXTRA, travel())
        del self.trips[-1]["_times"][60:80]
        anchor, = flow_anchors.collect(self.trips, [ANCHOR])
        self.assertEqual(anchor["matches"], [])
        self.assertEqual(anchor["unmatched"], [OTHER, EXTRA])

    def test_missing_invalid_and_unavailable_references(self):
        self.assertEqual(flow_anchors.collect(self.trips), [])
        self.config.write_text("[")
        self.assertEqual(flow_anchors.collect(self.trips), [])
        configs = [None, {}, dict(ANCHOR, label=" "), dict(ANCHOR, start=True),
                   dict(ANCHOR, id="../bad"), dict(ANCHOR, id=OTHER), dict(ANCHOR, start=math.nan),
                   dict(ANCHOR, end=85), dict(ANCHOR, end=10), dict(ANCHOR, end=1)]
        self.assertEqual(flow_anchors.collect(self.trips, configs), [])

    def test_multi_anchor_shares_reads_and_does_not_require_cross_day_coverage(self):
        with patch.object(flow_route, "load", wraps=flow_route.load) as load:
            rows = flow_anchors.collect(self.trips[:2], [ANCHOR, dict(ANCHOR, label="B", start=10)])
            self.assertEqual(load.call_count, 1)
        self.assertEqual([a["label"] for a in rows], ["A", "B"])
        self.assertTrue(all(not a["matches"] and not a["unmatched"] for a in rows))


if __name__ == "__main__":
    unittest.main()
