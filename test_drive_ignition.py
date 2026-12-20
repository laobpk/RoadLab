"""Render the real cold start and automatic valve transition without audio output."""
import base64
import json
import wave
import numpy as np
from scipy import signal
from playwright.sync_api import sync_playwright
from test_drive_audio import serve, ROOT, ORIGIN, SR, K

OUT=ROOT/'build/audio'
RENDER="""async ({sampleRate,scenario,exterior,volume})=>{
 const {createAudio,ignitionModel}=await import('./drive_audio.js');
 const n=16, hz=60, ctx=new OfflineAudioContext(2,(n+.5)*sampleRate,sampleRate);
 const bus=await createAudio(ctx), model=ignitionModel(),frames=[];
 const c={v:0,gear:1,modelId:'2025'};
 bus.setBalance(100,0);bus.setVolume(volume,0);
 bus.ignite(0);
 for(let i=0;i<n*hz;i++){
  const t=i/hz;
  const early=scenario==='early';
  const pedal=early?(t>=1.66&&t<3.5?1:0):
    t>=10&&t<10.77?.47:t>=12.35&&t<13.65?.99:0;
  const mode=early?(t>=6?'open':t>=3?'closed':'auto'):'auto';
  const {rpm,gas,valve,recorded,blend}=model(t,pedal,mode);
  Object.assign(c,{rpm:Math.max(680,rpm),throttle:gas});
  bus.update(c,true,false,t,{exterior,valve,recorded:blend});
  frames.push({elapsed:i/hz,rpm,gas,valve,recorded});
 }
 bus.update(c,false,false,n);
 const out=await ctx.startRendering();
 const pcm=new Int16Array(2*out.length);
 let peak=0;
 for(let ch=0;ch<2;ch++){
  const data=out.getChannelData(ch);
  for(let i=0;i<out.length;i++){
   peak=Math.max(peak,Math.abs(data[i]));
   pcm[2*i+ch]=Math.round(data[i]*32767);
  }
 }
 const bytes=new Uint8Array(pcm.buffer);
 let b64='';
 for(let i=0;i<bytes.length;i+=24000)b64+=btoa(String.fromCharCode(...bytes.subarray(i,i+24000)));
 return {hz,frames,b64,peak};
}"""

def level(x):return round(float(10*np.log10(np.mean(x*x)+1e-14)),2)

def main():
    OUT.mkdir(exist_ok=True,parents=True)
    with sync_playwright() as pw:
        b=pw.chromium.launch(channel='chrome',args=['--mute-audio'])
        page=b.new_page()
        page.route('**/*',serve)
        page.goto(ORIGIN+'test')
        def render(scenario='auto',exterior=True,rate=SR,volume=75):
            d=page.evaluate(RENDER,dict(sampleRate=rate,scenario=scenario,exterior=exterior,volume=volume))
            pcm=base64.b64decode(d.pop('b64'))
            x=np.frombuffer(pcm,'<i2').reshape(-1,2).astype(float)/32768
            assert np.isfinite(d['peak']) and d['peak']<.89,d['peak']
            assert np.max(abs(x[-rate//4:]))<.0001
            assert np.max(abs(x[:int(rate*.07)]))<.001
            print(scenario,exterior,rate,volume,'peak',round(d['peak'],3),'RMS',level(x))
            return d,x,pcm
        d,x,pcm=render()
        f=d['frames']
        assert 1620<max(r['rpm'] for r in f[:180])<1750
        assert 1200<f[300]['rpm']<1300 and f[300]['valve']>.99
        assert f[456]['valve']<.01 and f[456]['recorded']
        assert not f[540]['recorded'] and 1160<f[540]['rpm']<1230
        assert 4250<f[816]['rpm']<=4650 and f[816]['valve']>.95 and f[-1]['rpm']<1250
        assert all(r['elapsed']>=0 and 0<=r['valve']<=1 and 0<=r['gas']<=1 for r in f)
        band=signal.sosfilt(signal.butter(4,[144,177],fs=SR,output='sos',btype='bandpass'),x,axis=0)
        def compare(y):
            return [level(y[round(SR*a):round(SR*b)]) for a,b in [(4.15,5.85),(7.23,7.88),(9,9.8)]]
        print('open / closed / simulated (RMS, 144–177 Hz)',compare(x),compare(band))
        a1,a2,a3=compare(x)
        assert 1.0<a1-a2<6 and abs(a2-a3)<5
        assert compare(band)[0]-compare(band)[1]>12
        with wave.open(str(OUT/'03-coldstart.wav'),'wb') as file:
            file.setparams((2,2,SR,0,'NONE','NONE'))
            file.writeframes(pcm)
        (OUT/'03-coldstart.json').write_text(json.dumps(d,ensure_ascii=False),encoding='utf-8')
        _,cabin,_=render(exterior=False)
        assert level(signal.sosfilt(K,cabin,axis=0))<level(signal.sosfilt(K,x,axis=0))
        early,fast,_=render('early',rate=44100,volume=100)
        assert not early['frames'][132]['recorded']
        assert early['frames'][300]['valve']<.01 and early['frames'][420]['valve']>.99
        assert np.max(abs(fast))>.05
        _,muted,_=render(volume=0)
        assert np.max(abs(muted))==0
        b.close()

if __name__=='__main__':
    main()
