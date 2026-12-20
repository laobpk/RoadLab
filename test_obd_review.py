"""Synthetic recorder-to-review checks. No car, phone, browser or network needed."""
import csv
import json
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest

from zipfile import ZipFile
from obd_review import HEADER, NS, demo, read_input, read_session, write_report


def sample(tm, value, conn=1, ms=100, status='ok'):
    return [tm*NS-ms*1_000_000,tm*NS,conn,'49','pedal_d',value,'%',status]


def link(tm,status,conn=1):
    return [tm*NS,tm*NS,conn,'','link','','',status]


class ReviewTest(unittest.TestCase):
    def setUp(self):
        tmp = TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.folder = Path(tmp.name)
        self.meta(dict(startedElapsedNs=0,obdStoppedElapsedNs=10*NS,obdSchema=1,obdCsv='obd.csv'))

    def meta(self,obj):
        (self.folder/'session.json').write_text(json.dumps(obj),encoding='utf-8')

    def log(self,*rows):
        with (self.folder/'obd.csv').open('w',encoding='utf-8-sig',newline='') as f:
            writer = csv.writer(f)
            writer.writerow(HEADER)
            writer.writerows(rows)
        return read_session(self.folder)

    def test_link_states(self):
        self.assertEqual(read_session(self.folder)['state'],'missing')
        self.meta({})
        self.assertEqual(read_session(self.folder)['state'],'absent')
        self.assertEqual(self.log()['state'],'empty')
        self.assertEqual(self.log(link(1,'permission_denied'))['state'],'no_link')
        self.assertEqual(self.log(link(1,'connected'))['state'],'no_replies')
        self.assertEqual(self.log(sample(1,0))['state'],'data')

    def test_retry_gaps_zero_and_unknowns(self):
        result = self.log(link(0,'connected'),sample(1,0),sample(2,'',status='no_data'),
                          sample(3,2,ms=200),link(4,'disconnected'),link(7,'connected',2),
                          sample(8,3,2,ms=300),sample(9,4,2,ms=400))
        channel = result['channels']['49']
        self.assertEqual(result['connections_with_link'],2)
        self.assertEqual(channel['successes'],4)
        self.assertEqual(channel['attempts'],5)
        self.assertEqual(channel['failures'],{'no_data':1})
        self.assertEqual(channel['minimum'],0)
        self.assertAlmostEqual(channel['full_hz'],.4)
        self.assertAlmostEqual(channel['interval_hz'],2/3)
        self.assertEqual(channel['max_gap_s'],5)
        self.assertEqual(channel['max_same_connection_gap_s'],2)
        self.assertEqual(channel['cross_connection_gaps'],1)
        self.assertEqual(channel['p50_rtt_ms'],250)
        self.assertEqual(channel['p95_rtt_ms'],385)
        self.assertEqual(sum(b[0] for b in channel['bins']),4)
        self.assertEqual(sum(b[1] for b in channel['bins']),1)
        self.assertIsNone(result['channels']['4A']['full_hz'])

    def test_no_fake_zeroes_or_interpolation(self):
        no_data = self.log(link(0,'connected'),sample(1,'',status='timeout'))['channels']['49']
        self.assertIsNone(no_data['minimum'])
        self.assertEqual(no_data['full_hz'],0)
        self.assertIsNone(no_data['p95_rtt_ms'])
        self.meta(dict(startedElapsedNs=0))
        partial = self.log(sample(1,0),sample(5,1,2))['channels']['49']
        self.assertEqual(partial['minimum'],0)
        self.assertIsNone(partial['full_hz'])
        self.assertIsNone(partial['interval_hz'])
        self.assertEqual(partial['max_gap_s'],4)

    def test_skip_bad_timestamps_stale_rows_bad_values_and_wrong_pid(self):
        mismatch = sample(4,33)
        mismatch[3] = '11'
        result = self.log(sample(1,'nan'), sample(2,''), sample(3,101),mismatch,
                          sample(5,0,ms=-5), sample(6,24),sample(6,24),sample(5,29),
                          sample(11,12), ['truncated'])
        self.assertEqual(result['successes'],1)
        self.assertEqual(result['rejected_rows'],9)
        self.assertIsNone(result['channels']['11']['maximum'])
        self.assertEqual(result['channels']['49']['minimum'],24)

    def test_nearest_sensor_timestamps_only_and_no_private_fields(self):
        self.meta(dict(id='private_test',dir='secret_test',obdCsv='../elsewhere',startedElapsedNs=0))
        (self.folder/'gps.csv').write_text(
            'location_elapsed_ns,elapsed_ns,lat,lon\n1600000000,5000000000,private_gps,X\n',encoding='utf-8')
        (self.folder/'imu.csv').write_text(
            'sensor_timestamp_ns,type,x\n1050000000,accel,A\n5000000000,accel,B\n5050000001,gyro,C\n',
            encoding='utf-8')
        result = self.log(link(0,'unknown_test'),sample(1,4),sample(5,3),sample(6,'',status='private_err'))
        near = result['nearby']
        self.assertEqual(near['gps']['fraction'],.5)
        self.assertEqual(near['accel']['fraction'],1)
        self.assertEqual(near['gyro']['fraction'],0)
        out = self.folder/'test'
        write_report(result,out)
        for name in ['index.html','summary.json']:
            data = (out/name).read_text(encoding='utf-8')
            for sensitive in ['private_', 'secret_test', 'unknown_test', '../elsewhere', '1050000000']:
                self.assertNotIn(sensitive,data)
        self.assertEqual(json.loads((out/'summary.json').read_text(encoding='utf-8')),result)

    def test_unsupported_schema_and_incorrect_header(self):
        self.meta(dict(obdSchema=2))
        with self.assertRaises(ValueError):
            self.log()
        self.meta({})
        (self.folder/'obd.csv').write_text('sent_ns,pid\n',encoding='utf-8')
        with self.assertRaises(ValueError):
            read_session(self.folder)

    def test_demo(self):
        result = demo()
        self.assertTrue(result['synthetic'])
        self.assertEqual(result['successes'],235)
        self.assertEqual(result['link_events']['disconnected'],1)
        self.assertEqual(result['channels']['11']['failures'],{'no_data':5})

    def test_probe_results_and_unconfirmed_file(self):
        self.meta(dict(startedElapsedNs=0,obdStoppedElapsedNs=10*NS,obdComplete=False))
        rows = [[NS,NS,1,'','pid_49','','','supported'],
                [NS,NS,1,'','pid_11','','','unsupported'],sample(2,17),
                [3*NS,3*NS,2,'','pid_49','','','unknown']]
        result = self.log(*rows)
        self.assertTrue(result['incomplete'])
        self.assertIsNone(result['channels']['49']['full_hz'])
        self.assertEqual(result['channels']['49']['advertised'],['supported','unknown'])
        self.assertEqual(result['channels']['11']['advertised'],['unsupported'])
        self.assertEqual(result['channels']['0C']['advertised'],[])

    def test_export_zip_matches_folder_without_copying_video(self):
        result = self.log(sample(1,0),sample(2,5))
        archive = self.folder/'导出.zip'
        with ZipFile(archive,'w') as z:
            for name in ('session.json','obd.csv'):
                z.write(self.folder/name,'20260101_000000/'+name)
            z.writestr('20260101_000000/camera.mp4',b'ignored')
        self.assertEqual(read_input(archive),result)
        self.assertFalse((self.folder/'camera.mp4').exists())

    def test_mixed_or_untrusted_zip(self):
        archive = self.folder/'broken.zip'
        for name in ('../obd.csv','/obd.csv','20260101_000000/obd.csv'):
            with ZipFile(archive,'w') as z:
                z.writestr('session.json','{}')
                z.writestr(name,b'')
            with self.assertRaises(ValueError):
                read_input(archive)


if __name__ == '__main__':
    unittest.main()
