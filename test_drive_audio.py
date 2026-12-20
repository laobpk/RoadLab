"""Compare default engine and road levels offline. No playback or device access."""
import base64
import json
from pathlib import Path
import wave

import numpy as np
from scipy.signal import sosfilt
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent
ORIGIN = 'http://localhost/'
OUT = ROOT / 'build' / 'lk03'
SR = 48000

# K-weighting filters for 48 kHz. Power ratios use fixed windows without a gate.
K = [[1.53512485958697,-2.69169618940638,1.19839281085285,1,-1.69065929318241,.73248077421585],
     [1,-2,1,1,-1.99004745483398,.99007225036621]]

def serve(route):
    name=route.request.url.removeprefix(ORIGIN)
    if name=='test':
        route.fulfill(content_type='text/html',body='<title>Offline mix</title>')
    elif name in ('drive_audio.js','drive_dynamics.js','drive_soundbank.js','drive_acoustics.js',
                  'drive_net.js','drive_sim.js','drive_guidance.js','drive_express.js','drive_coast.js',
                  'drive_prediction.js','drive_passing.js','drive_rear.js'):
        route.fulfill(content_type='text/javascript',path=ROOT/'web'/name)
    else:
        route.abort()


RENDER = """async ({balance, demo, sweep})=>{
 const {createAudio}=await import('./drive_audio.js');
 const {resetDynamics,selectChassis,advanceVehicle}=await import('./drive_dynamics.js');
 const cases=[
  ['2025',0,820,0,false],
  ['2025',50,1830,.15,false],
  ['2025',80,4020,.91,false],
  ['2025',120,2425,.10,false],
  ['2025',120,2425,.10,true],
  ['2025',170,3435,.31,true],
  ['2025',215,4340,.9,false],
  ['2027',95,0,.18,false],
  ['2027',132,0,.12,true]
 ];
 const n=demo?17:sweep?12:cases.length*2;
 const sr=48000;
 const ctx=new OfflineAudioContext(2,(n+.5)*sr,sr);
 const bus=await createAudio(ctx);
 bus.setBalance(balance,0);
 selectChassis('2025');
 const c=resetDynamics({v:0,x:0,y:0,z:0,yaw:0,steer:0,accel:0,gear:1});
 const trace=[];
 if(sweep){
  for(let tick=0;tick<n*60;tick++){
   const t=tick/60;
   Object.assign(c,{rpm:800+6600*t/n,v:60,throttle:1});
   bus.update(c,true,true,t);
  }
 }else if(demo){
  let gear=0;
  for(let tick=0;tick<60*n;tick++){
   const t=tick/60;
   const pedal=t<1?0:t<7.4?.97:t<12?.1:t<14?.72:0;
   advanceVehicle(c,1/60,0,pedal,t<14?0:.34,null,false,'road','flat');
   if(gear!==c.driveGear||tick%60===0){
    gear=c.driveGear;
    trace.push({t:+t.toFixed(3),kmh:+(c.v*3.6).toFixed(1),gear,rpm:Math.round(c.rpm)});
   }
   bus.update(c,true,false,t);
  }
 }else{
  cases.forEach(([modelId,speed,rpm,throttle,wet],i)=>{
   bus.update({modelId,v:speed/3.6,rpm,gear:1,throttle,accel:0},true,wet,2*i);
  });
 }
 bus.update(c,false,false,n);
 const buf=await ctx.startRendering();
 let peak=0;
 const channels=[buf.getChannelData(0),buf.getChannelData(1)];
 if(sweep){
  for(const data of channels)for(const v of data)peak=Math.max(peak,Math.abs(v));
  return peak;
 }
 const pcm=new Int16Array(2*buf.length);
 for(let i=0;i<buf.length;i++)for(let c=0;c<2;c++){
  const sample=channels[c][i];
  peak=Math.max(Math.abs(sample),peak);
  pcm[2*i+c]=Math.round(sample*32767);
 }
 let b64='';
 const data=new Uint8Array(pcm.buffer);
 for(let i=0;i<data.length;i+=24000)b64+=btoa(String.fromCharCode(...data.subarray(i,i+24000)));
 return {b64,peak,cases,trace};
}"""


def main():
    OUT.mkdir(exist_ok=True,parents=True)
    with sync_playwright() as pw:
        browser=pw.chromium.launch(channel='chrome')
        page=browser.new_page()
        page.route('**/*',serve)
        page.goto(ORIGIN+'test')
        def render(balance=65,demo=False):
            d=page.evaluate(RENDER,dict(balance=balance,demo=demo))
            assert 0<d['peak']<.9, d['peak']
            raw=base64.b64decode(d.pop('b64'))
            samples=np.frombuffer(raw,'<i2').astype(float).reshape(-1,2)/32767
            assert np.max(np.abs(samples[-SR//4:]))<1e-4
            return d,samples,raw
        demo,_,pcm=render(demo=True)
        assert len({s['gear'] for s in demo['trace']})>=4
        assert demo['peak']<.30
        with wave.open(str(OUT/'03-cabin.wav'),'wb') as f:
            f.setparams((2,2,SR,0,'NONE','NONE'))
            f.writeframes(pcm)
        print('Drive',demo['trace'],'peak',demo['peak'])
        info,mix,_=render()
        _,engine,_=render(100)
        _,road,_=render(0)
        peaks=[page.evaluate(RENDER,dict(balance=b,sweep=True)) for b in (65,100)]
        assert all(0<p<.35 for p in peaks),peaks
        print('Full-load sweep, default and motor solo',peaks)
        browser.close()
    # Identical seeded excitation lets us check the actual default mix by
    # summing the solo buses after their equal-power fader coefficients.
    engine*=np.sin(.65*np.pi/2)
    road*=np.cos(.65*np.pi/2)
    assert np.max(abs((mix-road-engine)[SR:]))<.001
    def weighted(x):return sosfilt(K,x,axis=0)
    def level(x):return round(10*np.log10(np.mean(x*x)+1.e-12),1)
    engine,road=weighted(engine),weighted(road)
    windows=[]
    for i,(model,kmh,rpm,gas,wet) in enumerate(info['cases']):
        window=slice((i*2+1)*SR,(i*2+2)*SR)
        e,r=level(engine[window]),level(road[window])
        delta=round(e-r,1)
        windows.append(dict(model=model,kmh=kmh,rpm=rpm or None,pedal=gas,wet=wet,
                            engineKDb=e,roadKDb=r,deltaDb=delta))
        print(model,kmh,'wet' if wet else 'dry',e,r,delta)
    assert all(row['deltaDb']>3 for row in windows)
    assert all(windows[i]['deltaDb']<10 for i in (3,4))
    assert -31<=windows[2]['engineKDb']<=-26
    assert windows[4]['roadKDb']>windows[3]['roadKDb']
    assert windows[0]['roadKDb']<-90
    assert windows[2]['engineKDb']>windows[1]['engineKDb']+5
    # The firing order at 4020 rpm should be audible at 134 Hz.
    spectrum=np.abs(np.fft.rfft(engine[5*SR:6*SR,0]))
    assert np.argmax(spectrum[128:141])+128 in (133,134,135)
    data=dict(rate=SR,balance=65,peak=demo['peak'],trace=demo['trace'],steady=windows,sweepPeaks=peaks)
    (OUT/'03-audio.json').write_text(json.dumps(data,indent=2),encoding='utf-8')


if __name__=='__main__':
    main()
