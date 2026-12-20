import json, unittest
from joint import CAMERA, LaneMemory, Leads, integrate, put_measurements, separation
from vision import STORE,configure

class JointTests(unittest.TestCase):
    def test_original_lane_regression(self):
        from report_joint import selected
        pairs={}
        for _,d in selected():
            c=d['cfg']
            if c['bend']==-15 and c['dashed'] and d['profile']=='fast' and c['speed']==15 and not d['blind']:
                pairs.setdefault(c.get('event','legacy'),d)
        if not {'solo','legacy'}<=pairs.keys():self.skipTest('Need legacy and solo experiments')
        old,new=pairs['legacy'],pairs['solo']
        for k in ('speed','bend','times','dashed'):
            self.assertEqual(old['cfg'][k],new['cfg'][k])
        self.assertEqual(old['modelSha256'],new['modelSha256'])
        self.assertEqual(old['score']['firstExit'],.8)
        self.assertIsNone(new['score']['firstExit'])
        self.assertGreater(new['score']['minMargin'],0)

    def test_default_merge(self):
        from report_joint import selected
        for _,d in selected():
            cfg=d['cfg']
            if cfg.get('event')!='merge' or cfg['bend']!=10 or cfg['dashed'] or d['blind']:continue
            if d['profile']!='five' or cfg['times'][0][1]!=.2 or cfg['speed']!=15 or d['threshold']!=.35:continue
            self.assertEqual([s['audit']['actor'] for s in d['samples']],[0]*23+[1]*78)
            self.assertEqual(d['frames'][239][-1],0)
            self.assertLess(d['frames'][240][-1],-1)
            self.assertIsNone(d['score']['contact'])
            self.assertIsNone(d['score']['firstExit'])
            return
        self.skipTest('Need default merge')

    def test_separation(self):
        row=[0,0,14,0]
        other=dict(x=3.6,s=2,yaw=0)
        self.assertEqual(separation(row,other),(False,None))
        other.update(x=.1,s=10)
        self.assertEqual(separation(row,other),(False,5.5))
        other.update(s=4)
        self.assertTrue(separation(row,other)[0])
        other.update(x=0,s=4,yaw=1.57079632679)
        self.assertFalse(separation(row,other)[0])

    def test_identity(self):
        def lanes(shift):
            runs=[]
            for y in range(189,313,3):
                for edge in [-1.8,1.8]:
                    x=320+(edge+shift)*(y-160)/1.5
                    runs.extend([y,x-1,x+1])
            return runs
        memory=LaneMemory()
        self.assertIsNotNone(memory.update(0,lanes(0),[0]*4)[0])
        self.assertIsNone(memory.update(.4,lanes(0),[3.6,4,10,0])[0])
        self.assertEqual(memory.update(.6,lanes(-3.6),[0]*4)[1],'tracked')
        self.assertEqual(memory.update(3,lanes(0),[0]*4)[1],'lost')

    def test_leads(self):
        tr=Leads()
        def box(x,z):
            u=320+470*x/z
            return [u-437/z,160,u+437/z,160+705/z,.9]
        lane=dict(coeff=[0,0,0],far=25)
        for i,x in enumerate([3.6,3,2.2,1.4,.8,0]):
            boxes=[box(0,26),box(x,14)]
            _,hit=tr.update(i*.2,boxes[::-1] if i%2 else boxes,lane)
            self.assertEqual(hit['track'],1 if i<3 else 2)
            self.assertAlmostEqual(hit['closing'],0)
        self.assertIsNone(tr.update(2,[box(0,12)],None)[1])

    def test_joint_causality(self):
        cfg=configure({'scene':'joint','delay':200})
        cfg.update(event='merge',speed=15)
        @CAMERA
        def camera(tick,ego,delta,m):
            m[2]=.003;m[4]=9
            return 3
        rows=integrate(cfg,camera)
        self.assertTrue(all(r[-2:]==[0,0] for r in rows[:10]))
        self.assertGreater(rows[10][-2],0)
        self.assertLess(rows[10][-1],0)
        empty=integrate(cfg,CAMERA(lambda *_:0))
        self.assertTrue(all(r[0]==0 and r[10]==-1 for r in empty))
        self.assertEqual(empty[-1][2],0)

    def test_replay_without_world(self):
        count=0
        for p in sorted(STORE.glob('*/run.json')):
            d=json.loads(p.read_bytes())
            if d['cfg']['scene']!='joint':continue
            count+=1
            cfg=d['cfg']
            # No world, target poses, bend, image IDs, or fitted tracks as inputs.
            it=iter(d['samples'])
            memory,leads=LaneMemory(),Leads()
            rebuilt=[]
            @CAMERA
            def camera(tick,ego,delta,m):
                obs=next(it)
                fit,identity=memory.update(obs['a'],obs['runs'],delta[:4])
                _,hit=leads.update(obs['a'],obs['boxes'],fit)
                rebuilt.append((identity,hit))
                return put_measurements(fit,hit,m)
            rows=integrate(dict(profile='custom',times=cfg['times'],speed=cfg['speed'],event=cfg['event'],
                                egoLane=cfg.get('world',{}).get('egoLane',0)),camera)
            self.assertEqual(rebuilt,[(o['identity'],o['hit']) for o in d['samples']])
            self.assertEqual([r[:14]+r[18:] for r in rows],[r[:14]+r[18:] for r in d['frames']])
        if not count:self.skipTest('Run vision.py --scene joint first')
