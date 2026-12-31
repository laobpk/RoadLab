import unittest

from flow_lateral import crossings


RIGHT = [102, 80, 63, 41, 13, -12, -41, -68, -85, -102]


def dashes(offsets, start=0):
    """Synthetic 640 x 360 Daily mask edges converging about (300, 170)."""
    rows = []
    for i, d in enumerate(offsets):
        lines = []
        for y in (180, 191, 202, 212, 223, 234, 245):
            x = round(300+d*(y-170)/64)
            lines.append([y, x-4, x+4])
        rows.append([start+i*.5, [], lines])
    return rows


class TestMarkingSweep(unittest.TestCase):
    def test_interpolate_both_directions_and_do_not_count_prefixes_twice(self):
        for sign, direction in ((1, 'R'), (-1, 'L')):
            rows = dashes([sign*x for x in RIGHT], 12)
            hit, = crossings(iter(rows))
            self.assertEqual(hit['side'], direction)
            self.assertAlmostEqual(hit['t'], 14.26, delta=.04)
            self.assertLess(hit['start'], hit['t'])
            self.assertGreater(hit['end'], hit['t'])
            self.assertEqual(hit['trail'][0][0], hit['start'])
            self.assertEqual(hit['trail'][-1][0], hit['end'])
            self.assertFalse(crossings([row for row in rows if row[0] < hit['end']]))

    def test_out_and_back_after_confirmation(self):
        hits = crossings(dashes(RIGHT + RIGHT[::-1]))
        self.assertEqual([h['side'] for h in hits], ['R', 'L'])
        self.assertLess(hits[0]['end'], hits[1]['start'])

    def test_approach_and_retreat(self):
        near = [-97, -86, -71, -50, -30, -9, 1, 5, -2, -8, -20, -35, -48, -63, -74, -89]
        self.assertEqual(crossings(dashes(near)), [])

    def test_no_bridge_over_missing_or_weak_paint(self):
        rows = dashes(RIGHT)
        self.assertFalse(crossings(rows[:4]+rows[5:]))
        rows[4][2] = rows[4][2][2:5]
        self.assertFalse(crossings(rows))
        rows[4][2] *= 3  # Same three scanlines still cannot give four votes.
        self.assertFalse(crossings(rows))
        rows[4][2] = []
        self.assertFalse(crossings(rows))

    def test_bend_or_boundary_switch_is_not_a_sweep(self):
        self.assertFalse(crossings(dashes([92, 84, 75, 68, -79, 65, 71, 87, 95])))
        self.assertFalse(crossings(dashes([92, 84, 75, 68, -65, -73, -81, -86, -93])))
        rows = dashes(RIGHT)
        # The near intercept follows the trend, but perspective breaks
        # halfway through (e.g. snapping to a different line on a bend).
        for line in rows[4][2]:
            shift = round((234-line[0])*.55)
            line[1] += shift
            line[2] += shift
        self.assertFalse(crossings(rows))

    def test_parallel_marking_is_ok_but_a_fork_is_ambiguous(self):
        for gap, expected in ((178, ['R']), (25, [])):
            rows = dashes(RIGHT)
            for row, other in zip(rows, dashes([x-gap for x in RIGHT])):
                for line, neighbour in zip(row[2], other[2]):
                    if neighbour[2] < line[1]:
                        line[1:1] = neighbour[1:]
                    else:
                        line[1] = neighbour[1]
            self.assertEqual([h['side'] for h in crossings(rows)], expected)

    def test_one_scanline_outlier_has_little_effect(self):
        rows = dashes(RIGHT)
        for _, _, lines in rows:
            lines[3] = [212, 46, 53, 100, 198, 522, 528]
        self.assertEqual([h['side'] for h in crossings(rows)], ['R'])


if __name__ == '__main__':
    unittest.main()
