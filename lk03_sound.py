"""Build a compact, audio-only RoadLab bank from the owner's 03 recording.

Run once after changing the extraction recipe. No runtime access to ref/.
All sample offsets refer to 48 kHz decoded AAC, not to MP4 packets.
"""
import base64
import json
from pathlib import Path
import subprocess

import numpy as np
from scipy import signal

ROOT=Path(__file__).resolve().parent
SOURCE=ROOT/'ref/DJI_20260618230346_0009_D.MP4'
SR=48000
RATE=16000

def level(x):
    return float(10*np.log10(np.mean(np.square(x))+1e-15))

def band(samples,low,high):
    return signal.sosfiltfilt(signal.butter(3,[low,high],fs=SR,btype='bandpass',output='sos'),samples)

def window(x,left,right):
    k=np.clip((x-left)/(right-left),0.,1.)
    return .5-.5*np.cos(np.pi*k)

def joined(samples,start,end,overlap):
    """Overlap the tail with the head, preserving a continuous wrap point."""
    piece=samples[start:end].copy()
    ramp=window(np.arange(overlap),0,overlap-1)
    piece[:overlap]=samples[end:end+overlap]*(1-ramp)+piece[:overlap]*ramp
    return piece

def shape_loop(samples,low,high):
    # Tilt down the narrowest garage resonance. Do not carry it up to redline.
    f=np.fft.rfftfreq(len(samples),1/SR)
    tilt=1-.36*np.exp(-.5*((f-354)/35)**2)
    weight=tilt*window(f,low*.5,low)/(1+(f/high)**4)
    return np.fft.irfft(np.fft.rfft(samples)*weight,len(samples))

def running_orders(s):
    """Estimate per-cycle amplitude and phase at low idle. Revoice the lower
    orders for running under load, for which no recording is available.
    One 4-stroke cycle is 720 degrees. The E2 firing order has four pulses.
    Keep the recorded micro-variation but not the room's fixed ~350 Hz peak.
    """
    start=round(64.00*SR)
    x=s[start:round(65.97*SR)]
    t=np.arange(len(x))/SR
    # E4 is especially clear during run-down. Unwrap its phase to remove
    # speed drift from all the orders using the same crank reference.
    env=signal.sosfiltfilt(signal.butter(2,3.3,fs=SR,output='sos'),x*np.exp(-2j*np.pi*62*t))
    cycles=(62*t+np.unwrap(np.angle(env))/(2*np.pi))/8
    assert np.all(np.diff(cycles)>0)
    size=1600   # samples/cycle at 1200 rpm and 16 kHz
    grid=np.arange(size*13)/size+.8
    assert grid[-1]<cycles[-1]
    aligned=np.interp(grid,cycles,x).reshape(-1,size)
    bins=np.fft.rfft(aligned,axis=1)/size
    # Keep half orders quieter than the main combustion orders.
    # The target weights are design choices, not measured full-load levels.
    weights=[0,.044,.29,.095,1,.075,.25,.057,.54,.066,.14,.043,.29,.030,.13,.043,
             .18,.037,.086,.041,.098,.022,.06,.025,.063]
    # Interpolate the observed complex coefficients slowly and periodically
    # so that no discontinuity occurs between the individual cylinders.
    n=39
    t=np.arange(size*n)/size
    result=np.zeros(t.shape)
    rng=np.random.default_rng(30025)
    for i,gain in enumerate(weights):
        if not gain:continue
        b=bins[:,i]
        b=b/np.sqrt(np.mean(abs(b)**2)+1e-14)
        mean=np.mean(b)
        anchor=np.exp(1j*np.angle(mean))
        values=np.concatenate([b,np.roll(b[::-1],3),np.roll(b,6)])
        values=.64*anchor+.36*values
        z=np.interp(t,np.arange(n)+.5,values,period=n)
        result+=gain*np.real(z*np.exp(2j*np.pi*i*t))
    # Very low, broadband cylinder-to-cylinder variation. Use circular
    # filtering for a seamless loop.
    f=np.fft.rfftfreq(len(t),1/RATE)
    rough=np.fft.irfft(np.fft.rfft(rng.normal(size=len(t)))*window(f,20,85)/(1+(f/295)**3))
    return result+rough*.68

def serialize(y,rate=RATE):
    peak=np.max(abs(y))
    rms=10**(level(y)/20)
    pcm=np.round(y*(30800/peak)).astype('<i2')
    return dict(rate=rate,scale=round(float(peak/30800*32768/rms),7),
                pcm=base64.b64encode(pcm.tobytes()).decode('ascii'))

def build():
    cmd=['ffmpeg','-v','error','-i',str(SOURCE),'-map','0:a:0','-ar',str(SR),'-ac','2','-f','f32le','-']
    raw=np.frombuffer(subprocess.check_output(cmd),'<f4').reshape(-1,2)
    assert len(raw)>66*SR
    samples=raw.astype(float).mean(axis=1)
    # Annotated knees of the firing harmonics. After combustion this follows
    # E6, E8 and E20. Cranking RPM is illustrative, not CAN telemetry.
    contour=[[0,0],[.15,0],[.25,160],[.67,245],[.76,480],[.88,1010],[1.04,1490],
             [1.15,1660],[1.25,1700],[1.4,1660],[1.59,1570],[1.95,1450],
             [2.36,1400],[2.78,1340],[3.15,1310],[3.65,1250],[3.94,1228],
             [4.33,1238],[4.91,1250],[5.46,1241],[5.91,1239],[6.54,1254],
             [6.94,1250],[7.18,1240],[7.68,1239],[8.15,1220],[8.7,1200],[9,1194]]
    x=band(samples,32,6550)
    start=round(14.35*SR)
    ignition=x[start:start+9*SR].copy()
    t=np.arange(len(ignition))/SR
    # Reduce the brief uncorrelated click near 20.3 s without touching the
    # bass or the later timbre change. Preserve the starter at the beginning.
    low=signal.sosfiltfilt(signal.butter(4,1900,fs=SR,output='sos'),ignition)
    cut=window(t,5.90,5.98)*(1-window(t,6.08,6.16))
    ignition-=.78*cut*(ignition-low)
    ignition*=window(t,.015,.08)*(1-window(t,8.73,9.0))
    bank={'contour':contour,'valveTime':7.02,'ignition':serialize(signal.resample_poly(ignition,1,3))}
    # Offsets found by correlation search. Extra overlapping samples are
    # outside the audible loop. Pitch is defined by the number of E2 cycles.
    for name,a,b,count,fires,lo,hi in [
        ('open',896064,956295,6720,52,48,2480),
        ('shut',1263840,1452819,7680,156,46,2870),
        ('warm',3125088,3153278,5760,18,36,1560)]:
        loop=shape_loop(joined(x,a,b,count),lo,hi)
        y=signal.resample(loop,round(len(loop)/3))
        rpm=fires*30*RATE/len(y)
        assert np.corrcoef(x[a:a+count],x[b:b+count])[0,1]>.83
        assert 880<rpm<1280
        bank[name]=dict(**serialize(y),rpm=round(rpm,5))
    bank['run']=dict(**serialize(running_orders(samples)),rpm=1200)
    # This export contains no frames, metadata, full video or identifying tags.
    out=ROOT/'web/drive_soundbank.js'
    out.write_text('// Generated by lk03_sound.py. Audio only.\n'+
                   'export const voice='+json.dumps(bank,separators=(',',':'))+';\n',encoding='utf-8')
    spans=[(18.5,20.2),(21.58,22.23),(26.3,29.1),(63.7,64.9)]
    regions=[]
    for a,b in spans:
        p=samples[round(a*SR):round(b*SR)]
        freq,power=signal.periodogram(p,SR,window='hann',scaling='density',nfft=2**18)
        def db(low,high):
            return round(float(10*np.log10(power[(freq>=low)&(freq<high)].sum()*freq[1])),2)
        regions.append(dict(start=a,end=b,rmsDb=round(level(p),2),valveBandDb=db(144,177),
                            midsDb=db(300,450),peakHz=round(float(freq[power.argmax()]),1)))
    path=ROOT/'build/audio'
    path.mkdir(parents=True,exist_ok=True)
    (path/'reference.json').write_text(json.dumps(dict(rate=SR,start=14.35,seconds=9,
        valveChangeSec=21.37,regions=regions,loops={k:v['rpm'] for k,v in bank.items()
        if isinstance(v,dict) and 'rpm' in v}),indent=2),encoding='utf-8')
    print(out.name,out.stat().st_size,regions)

if __name__=='__main__':
    build()
