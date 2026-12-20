"""Portable replay of one completed fault experiment. No service or network required."""
import base64, json, re, sys
from faults import STORE, DEFAULT
from engine import ROOT

def export(run):
    if not re.fullmatch('[0-9]{19}',run):raise ValueError('Invalid run ID')
    folder=STORE/run
    data=json.loads((folder/'run.json').read_bytes())
    images={p.name:'data:image/jpeg;base64,'+base64.b64encode(p.read_bytes()).decode()
            for p in folder.glob('*.jpg') if re.fullmatch('[ab][0-9]{3}.jpg',p.name)}
    payload=json.dumps(dict(id=run,data=data,images=images),separators=(',',':')).replace('<',r'\u003c')
    def read(name):return (ROOT/'web'/name).read_text(encoding='utf8')
    html=read('faults.html')
    for name in ['studio.css','faults.css']:
        html=html.replace(f'<link rel="stylesheet" href="{name}">','<style>'+read(name)+'</style>')
    script='<script>window.roadlabReplay='+payload+'</script><script type="module">'+read('faults.js')+'</script>'
    out=ROOT/'build'/f'roadlab-replay-{run}.html'
    out.write_text(html.replace('<script type="module" src="faults.js"></script>',script),encoding='utf8')
    return out

if __name__=='__main__':
    run=sys.argv[1] if len(sys.argv)>1 else next(p.parent.name for p in sorted(STORE.glob('*/run.json'),reverse=True)
                                               if json.loads(p.read_bytes())['cfg']==DEFAULT)
    print(export(run))
