"""Explicit integration check. Only run with a trusted ADAS Recorder checkout and JDK."""
from pathlib import Path
import shutil
import subprocess
from tempfile import TemporaryDirectory
from zipfile import ZipFile

from obd_review import read_input, write_report
from recorder_paths import RECORDER, ROOT


def check(recorder=RECORDER):
    package = 'com.example.adasrecorder'
    src = recorder/'app/src/main/java'/package.replace('.', '/')
    files = [src/(name+'.java') for name in ('ElmCodec','ElmReader','ObdTransport','ObdCapture')]
    files.extend(recorder/'tools/obd'/(name+'.java') for name in ('ElmCodecTest','ObdCaptureTest'))
    if not all(path.is_file() for path in files):
        raise SystemExit('请检查 ROADLAB_RECORDER 是否指向包含 OBD 工具的采集器仓库')
    if not shutil.which('java') or not shutil.which('javac'):
        raise SystemExit('请把 JDK 17 或更高版本的 java 和 javac 加入 PATH')
    with TemporaryDirectory() as temp:
        work = Path(temp)
        classes = work/'classes'
        session = work/'session'
        classes.mkdir()
        subprocess.run(['javac','--release','8','-encoding','UTF-8','-proc:none',
                        '-d',classes,*files],check=True,cwd=work,timeout=60)
        run = ['java','-cp',classes]
        subprocess.run([*run,package+'.ElmCodecTest'],check=True,cwd=work,timeout=30)
        subprocess.run([*run,package+'.ObdCaptureTest',session],check=True,cwd=work,timeout=40)
        with ZipFile(work/'test.zip','w') as export:
            for name in ('session.json','obd.csv'):
                export.write(session/name,'20260101_000000/'+name)
        report = read_input(work/'test.zip')
        if report != read_input(session):
            raise RuntimeError('导出 ZIP 与会话目录的统计不一致')
        channels = report['channels']
        if not (report['synthetic'] and report['state']=='data' and not report['rejected_rows']
                and report['connections_with_link']==2 and report['link_events'].get('disconnected')==1
                and channels['49']['failures'].get('no_data')==3
                and channels['4A']['minimum']==0 and channels['11']['successes']>0
                and channels['0D']['cross_connection_gaps']==1):
            raise RuntimeError('采集器与 RoadLab 的 OBD 格式或语义不一致')
        return report


if __name__ == '__main__':
    output = ROOT/'build/obd/bridge'
    result = check()
    write_report(result,output)
    print('合成数据跨仓测试通过，有效回包',result['successes'])
    print(output/'index.html')
