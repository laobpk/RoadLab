"""Inspect a RoadLab WAV feedback clip locally. No audio is played."""
import argparse
import json
from pathlib import Path
import struct
import wave


def read_mark(path):
    with Path(path).open('rb') as f:
        if f.read(4)!=b'RIFF' or len(f.read(4))!=4 or f.read(4)!=b'WAVE':
            raise ValueError('Expected a RIFF WAVE file')
        while len(chunk:=f.read(8))==8:
            name,size=struct.unpack('<4sI',chunk)
            if name==b'rlab':
                if size>4000000:
                    raise ValueError('RoadLab metadata is too large')
                meta=json.loads(f.read(size))
                if meta.get('schema')!='roadlab.mix.1':
                    raise ValueError('Unknown RoadLab audio schema')
                return meta
            f.seek(size+(size%2),1)
    raise ValueError('No RoadLab mark in this clip')


if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('file',type=Path)
    parser.add_argument('--json',action='store_true')
    args=parser.parse_args()
    data=read_mark(args.file)
    if args.json:
        print(json.dumps(data,ensure_ascii=False,indent=2))
    else:
        with wave.open(str(args.file)) as wav:
            print(f'{wav.getnframes()/wav.getframerate():.3f} seconds, {wav.getframerate()} Hz, {wav.getnchannels()} ch')
        print(' time  km/h  gear    rpm   pedal   window    view      surface   engine')
        for t in data['ticks'][::4]:
            print(f"{t['time']:5.2f}  {t['speedKmh']:4.0f}  {str(t['gear']):>4}   {t['rpm']:4d}  {t['throttle']:6.0%}  {t['window']:7.0%}   {t['view']:9} {t['zone']}   {t['mode']}")

