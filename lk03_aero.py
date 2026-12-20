"""Read-only post-processing of the lk03 OpenFOAM case. No solver invocation."""
import argparse
import base64
import hashlib
import json
import re
import struct
import xml.etree.ElementTree as ET
from pathlib import Path
import numpy as np

ROOT = Path(__file__).resolve().parent
BINARY = b'LSB;label=32;scalar=64'


def reference_path(name):
    """Prefer RoadLab/ref, with a per-input fallback for older checkouts."""
    local = ROOT/'ref'/name
    legacy = ROOT.parent/name
    return local if local.exists() or not legacy.exists() else legacy


def require(value, why):
    if not value:
        raise ValueError(why)


def sha256(path):
    with path.open('rb') as f:
        return hashlib.file_digest(f, 'sha256').hexdigest()


def geometry(path):
    with path.open('rb') as f:
        n = int.from_bytes(f.read(84)[-4:], 'little')
    require(path.stat().st_size == 84+50*n, 'expected binary STL')
    stl = np.memmap(path, np.dtype([('normal', '<3f4'), ('v', '<(3,3)f4'), ('attr', '<u2')]), 'r', offset=84)
    verts = stl['v']
    lo, hi = verts.min(axis=(0,1)), verts.max(axis=(0,1))
    return dict(triangles=n, bounds=[lo.tolist(), hi.tolist()], spans=(hi-lo).tolist(), sha256=sha256(path))


def entry(s, key):
    match = re.search(r'(?m)^\s*'+re.escape(key)+r'\s*:?\s*\(?([0-9.eE+ \t-]+)\)?\s*(?:;|$)', s.replace('#', ''))
    require(match is not None, 'missing '+key)
    values = list(map(float, match[1].strip().split()))
    return values[0] if len(values) == 1 else values


def coefficients(case):
    keys = ('magUInf', 'Aref', 'lRef', 'CofR', 'liftDir', 'dragDir')
    cfg = (case/'system/forceCoeffs').read_text()
    ref = {k:entry(cfg,k) for k in keys}
    ref['rhoInf'] = entry(cfg,'rhoInf')
    init = (case/'0/include/initialConditions').read_text()
    require(entry(init,'flowVelocity') == [ref['magUInf'],0,0], 'expected flow along +X')
    require(ref['dragDir']==[1,0,0] and ref['liftDir']==[0,0,1], 'unsupported force axes')
    histories, matches = {}, []
    for f in sorted((case/'postProcessing/forceCoeffs1/0').glob('coefficient*.dat')):
        header = '\n'.join(t for t in f.read_text().splitlines() if t.startswith('#'))
        require('Time Cd Cs Cl ' in ' '.join(header.split()),'unexpected coefficient schema')
        parameters = {k:entry(header,k) for k in keys}
        values = np.loadtxt(f)
        require(len(values)>=100 and np.all(np.isfinite(values)), 'too few steps or non-finite values')
        cd = values[-100:,1]
        cl = values[-100:,3]
        cda = cd.mean()*parameters['Aref']
        histories[f.name] = dict(ref=parameters, last100=dict(Cd=cd.mean(), CdA=cda, Cl=cl.mean(),
            Cd_std=cd.std(), Cd_min=cd.min(), Cd_max=cd.max(), Cl_std=cl.std(),
            Cd_first_half=cd[:50].mean(), Cd_second_half=cd[50:].mean(),
            Cl_first_half=cl[:50].mean(), Cl_second_half=cl[50:].mean()),
            stop=int(values[-1,0]), finalCd=values[-1,1], finalCl=values[-1,3])
        if all(parameters[k]==ref[k] for k in keys):
            matches.append((f.name,values))
    require(len(matches)==1, 'expected one unique coefficient file matching system/forceCoeffs')
    name, history = matches[0]
    return ref, name, history, histories


def binary_array(raw, dtype, columns=1, offset=0):
    require(BINARY in raw[:1024], 'only uncompressed little-endian label32 / scalar64 is supported')
    match = re.search(rb'\n(\d+)\s*\(',raw[offset:offset+2500])
    require(match is not None, 'cannot find binary field header')
    start = offset+match.end()
    field = np.frombuffer(raw, dtype=dtype, offset=start, count=int(match[1])*columns)
    end = start+field.nbytes
    require(raw[end:end+1]==b')', 'malformed binary field')
    return (field.reshape(-1,columns) if columns>1 else field), end+1


def car_wall(case):
    poly = case/'constant/polyMesh'
    boundary = (poly/'boundary').read_text()
    patch = re.search(r'\bmotorBike\s*\{([^}]+)\}',boundary)[1]
    require('motorBikeGroup' in patch, 'wall group mismatch')
    n, start = int(entry(patch,'nFaces')), int(entry(patch,'startFace'))
    points, _ = binary_array((poly/'points').read_bytes(),'<f8',3)
    raw = (poly/'faces').read_bytes()
    offsets, end = binary_array(raw,'<i4')
    ids, _ = binary_array(raw,'<i4',offset=end)
    owners, _ = binary_array((poly/'owner').read_bytes(),'<i4')
    require(offsets[-1]==len(ids) and len(offsets)==len(owners)+1,'face topology mismatch')
    offsets = offsets[start:start+n+1]
    unique, inds = np.unique(ids[offsets[0]:offsets[-1]],return_inverse=True)
    offsets = offsets-offsets[0]
    coords = points[unique]
    nxt = np.arange(len(inds))+1
    nxt[offsets[1:]-1] = offsets[:-1]
    sides = np.cross(coords[inds],coords[inds[nxt]])*.5
    areas = np.add.reduceat(sides,offsets[:-1],axis=0)
    lengths = np.diff(offsets)
    require(lengths.min()>=3,'invalid face')
    # Triangulation for the viewer only. Integration always uses the original oriented polygons.
    face_index = np.repeat(np.arange(n),lengths)
    allowed = np.ones(len(inds),dtype=bool)
    allowed[offsets[1:]-1]=False
    allowed[offsets[1:]-2]=False
    a = np.flatnonzero(allowed)
    tri = np.column_stack((inds[offsets[face_index[a]]],inds[a+1],inds[a+2]))
    return coords, areas, owners[start:start+n], tri, inds, face_index


def section(path):
    root = ET.parse(path).getroot()
    require(root.get('header_type')=='UInt64' and root.get('byte_order')=='LittleEndian' and not root.get('compressor'),
            'expected uncompressed LittleEndian VTP')
    fields = {}
    for d in root.findall('.//DataArray'):
        data = base64.b64decode(d.text)
        # These exports overstate the connectivity header length by exactly 4x.
        # All other arrays must match. Validate connectivity against offsets below.
        advertised=struct.unpack_from('<Q',data)[0]
        require(len(data)==8+advertised or
                (d.get('Name')=='connectivity' and advertised==4*(len(data)-8)),'invalid VTK array')
        width = int(d.get('NumberOfComponents',1))
        x = np.frombuffer(data,dtype={'Float32':'<f4','Int32':'<i4'}[d.get('type')],offset=8)
        fields[d.get('Name')] = x.reshape(-1,width) if width>1 else x
    require(np.max(np.abs(fields['Points'][:,1]))<1e-4, 'not a centre-plane cut')
    require(len(fields['Points'])==len(fields['p'])==len(fields['U']),'VTK array length mismatch')
    ids=fields['connectivity']
    require(fields['offsets'][-1]==len(ids) and ids.min()>=0 and ids.max()<len(fields['Points'])
            and np.diff(fields['offsets'],prepend=0).min()>=3, 'invalid polygon data')
    return fields


def analyse(case=None, stl=None):
    if case is None:
        case = reference_path('lk03')
    if stl is None:
        stl = reference_path('lk03.stl')
    shape = geometry(stl)
    require(shape['sha256']==sha256(case/'constant/triSurface/lk03.stl'),'case geometry differs from STL')
    ref, name, history, histories = coefficients(case)
    coords, area, owner, tri, inds, ids = car_wall(case)
    q = .5*ref['magUInf']**2
    vtp = case/'postProcessing/cuttingPlane'
    frames, cp_by_step = [], {}
    # PolyMesh boundary area vectors point out of fluid. zeroGradient p equals owner p.
    weights = np.linalg.norm(area,axis=1)[ids]
    vertex_area = np.bincount(inds,weights)
    for t in sorted(int(d.name) for d in vtp.iterdir() if d.name.isnumeric()):
        data = (case/str(t)/'p').read_bytes()
        require(re.search(rb'motorBike\s*\{\s*type\s+zeroGradient\s*;',data[-2048:]),'unknown wall pressure BC')
        require(re.search(rb'dimensions\s+\[0 2 -2 0 0 0 0\]',data[:1200]),'not kinematic pressure')
        p, _ = binary_array(data,'<f8')
        cp = p[owner]/q
        require(np.isfinite(cp).all() and vertex_area.min()>0,'invalid patch data')
        cp_by_step[t] = np.bincount(inds,weights*cp[ids])/vertex_area
        projected = cp @ area
        v = section(vtp/str(t)/'yNormal.vtp')
        vel = np.linalg.norm(v['U'],axis=1)
        row, = history[history[:,0]==t]
        frames.append(dict(step=t, cells=len(p), Cd=row[1], Cl=row[3], CdA=row[1]*ref['Aref'],
            pressureCdA=projected[0], pressureClA=projected[2], Cp_min=cp.min(), Cp_max=cp.max(),
            cut_points=len(vel), cut_polygons=len(v['offsets']), cut_speed_max=float(vel.max()),
            cut_x_velocity_min=float(v['U'][:,0].min())))
    report = dict(stl=shape, ref=ref, matched=name, histories=histories, frames=frames,
        wall=dict(faces=len(owner),area=np.linalg.norm(area,axis=1).sum(),
        bounds=[coords.min(0).tolist(),coords.max(0).tolist()], integrated_area=area.sum(axis=0).tolist()))
    return report, history, coords, tri, cp_by_step, v


def cut_plot(cut, out):
    """Plot the velocity section. Mask the car using the actual VTP polygons."""
    import cv2
    import matplotlib
    matplotlib.use('Agg')
    from matplotlib import pyplot as plt, tri, colors
    from matplotlib.font_manager import FontProperties
    path = Path('C:/Windows/Fonts/msyh.ttc')
    cn = FontProperties(fname=path) if path.is_file() else FontProperties(family='sans-serif')
    axis = '#a8c0d2'
    fg, bg = '#f0f8ff', '#081321'
    cmap = colors.LinearSegmentedColormap.from_list('jet', [
        (0,'#28194c'),(.24,'#2b4086'),(.48,'#12659b'),(.72,'#11898a'),
        (.83,'#37bbb0'),(.92,'#e0d479'),(1,'#fc944b')],256)
    coords = cut['Points'][:,[0,2]].astype(float)
    mesh = tri.Triangulation(*coords.T)
    x, z = np.linspace(-3.5,5.7,1749), np.linspace(0,2.8,533)
    xx,zz = np.meshgrid(x,z)
    stencil = np.zeros(xx.shape,np.uint8)
    xy = np.rint((coords-[x[0],z[0]])/[x[1]-x[0],z[1]-z[0]]).astype(np.int32)
    for face in np.split(cut['connectivity'],cut['offsets'][:-1]):
        cv2.fillPoly(stencil,[xy[face]],1)
    def interp(v):
        field = tri.LinearTriInterpolator(mesh,v)(xx,zz)
        return np.ma.masked_where(stencil==0,field)
    u, w = interp(cut['U'][:,0]), interp(cut['U'][:,2])
    speed = interp(np.linalg.norm(cut['U'],axis=1))
    fig = plt.figure(figsize=(16,6.6),dpi=120,facecolor=bg)
    def text(x,y,value,size=12,colour=fg,ha='left'):
        fig.text(x,y,value,fontsize=size,color=colour,ha=ha,va='center',fontproperties=cn)
    ax = fig.add_axes([.062,.162,.904,.667],facecolor=bg)
    im = ax.imshow(speed,cmap=cmap,vmin=0,vmax=28,origin='lower',aspect='equal',
                   extent=(x[0],x[-1],z[0],z[-1]),interpolation='bilinear')
    ax.streamplot(x,z,u,w,density=(2.1,1.0),linewidth=.72,color='#e8fffd88',
                  arrowstyle='->',arrowsize=.87,minlength=.14)
    ax.contour(xx,zz,u,levels=[0],linewidths=1.1,colors='#ffa669')
    for spine in ax.spines.values():
        spine.set_color('#556778')
    ax.tick_params(labelsize=10,colors=axis,length=4,pad=7)
    ax.set_xlabel('X  /  m',fontsize=10,color=axis,labelpad=8)
    ax.set_ylabel('Z  /  m',fontsize=10,color=axis,labelpad=6)
    ax.set_ylim(0,z[-1])
    ax.text(-.08,.56,'LK03',fontsize=21,fontweight=600,ha='center',color=fg)
    ax.text(-.08,.33,'Y = 0 m',fontsize=11,ha='center',color=axis)
    text(.062,.933,'车身纵剖面   /   速度场',23)
    text(.063,.872,'OpenFOAM     ·     第 %d 步     ·     来流 20 m/s     →' % int(cut['TimeValue'][0]),11,axis)
    text(.71,.947,'速度大小   m/s',11)
    cax=fig.add_axes([.71,.894,.256,.017])
    bar=fig.colorbar(im,cax=cax,orientation='horizontal',ticks=[0,7,14,21,28])
    bar.outline.set_visible(False)
    bar.ax.tick_params(labelsize=10,colors=axis,length=0,pad=4)
    text(.062,.041,'白线为速度在 X–Z 平面内的投影流线',10.5,axis)
    text(.966,.041,'橙线标出纵向速度过零的位置',10.5,'#ffb17d','right')
    fig.savefig(out/'flow.png',dpi=120,facecolor=bg)
    plt.close(fig)


def viewer(out,report,history,coords,tri,cp_by_step):
    """Self-contained local pressure viewer. No solver, external requests or GPU readback."""
    markup = r'''<!doctype html><html lang="zh-CN"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>RoadLab · LK03 风洞</title>
<style>
.test{display:grid;grid-template-columns:1fr 1fr;gap:22px 44px;padding:22px;margin-top:28px;background:#102131;border:1px solid #2a4151;border-radius:12px}
.test p{margin:8px 0}.test .compare{display:grid;align-content:center;gap:6px}
.test output{color:#72e6cf}.test select{font:inherit;background:#162a3e;color:#f4faff;border:1px solid #365065;border-radius:6px;padding:6px}
.test .bar{background:#33465b;height:6px;margin-bottom:6px;border-radius:6px}.test .bar i{height:100%;display:block;background:#72e6cf;border-radius:6px}
.test #basebar{background:#849fca}.test #base{color:#b4cdf5}
@media(max-width:800px){.test{grid-template-columns:1fr;padding:16px}}
*{box-sizing:border-box} :root{color-scheme:dark;--muted:#9eb5c9;--line:#28394a;--mint:#71e9cc}
body{margin:0 auto;max-width:1620px;background:#081321;color:#edf6ff;font:14px/1.6 "Microsoft YaHei UI",sans-serif;font-variant-numeric:tabular-nums}
header,footer,section{margin:0 clamp(14px,4vw,68px)}
header,.row,.tools,.legend,.tabs,.scale{display:flex;align-items:center;gap:10px}
header,.row,.scale{justify-content:space-between}
header{padding:22px 0 18px}strong{font:700 13px Consolas,monospace;color:var(--mint);letter-spacing:.07em}
h1{font-size:26px;letter-spacing:.03em;margin:4px 0 0}h2{font-size:17px;margin:0}
button,input{font:inherit;color:inherit;cursor:pointer}
button{background:#172534;border:1px solid #304555;padding:7px 14px;border-radius:7px}
button[aria-pressed=true],button:hover{border-color:#529c93;background:#133837;color:var(--mint)}
.hero{display:grid;grid-template-columns:minmax(0,1fr) minmax(286px,25%);gap:24px}
.stage{background:radial-gradient(ellipse at center 48%,#203545,#0c1827 77%);border:1px solid var(--line);border-radius:14px;position:relative;overflow:hidden}
#model{width:100%;height:100%;display:block;position:absolute;inset:0;cursor:grab;touch-action:none}
#model:active{cursor:grabbing}.tools,.legend{position:absolute;inset:18px auto auto 20px;flex-wrap:wrap}.tools{font-size:13px}
.legend{inset:auto 18px 15px;justify-content:space-between;font-size:12px;color:#bfcee0;pointer-events:none}
.ramp{height:8px;border-radius:5px;width:220px;background:linear-gradient(to right,#2f4acc,#35a4ee,#60e0c3,#ffe273,#ef573b)}
.scale{font:13px Consolas,monospace;padding-top:4px}
#probe{font:14px Consolas,monospace;color:white;background:#071321e8;padding:7px 12px;border-radius:7px;border:1px solid #819dbb55}
aside{padding:6px 0;display:grid;align-content:start;gap:18px}
small,footer,p{color:var(--muted);font-size:13px;margin:0}
.nums{display:grid;grid-template-columns:1fr auto;gap:4px 12px;align-items:center}
output{font-size:20px;text-align:right;font-family:Consolas,monospace}
hr{width:100%;border:0;border-top:1px solid var(--line);margin:0}
input[type=range]{display:block;width:100%;accent-color:var(--mint);margin:12px 0 4px}
#step{font-size:25px;line-height:1;color:var(--mint)}
#chart{display:block;width:100%;height:112px;margin:6px 0 2px}
img{display:block;width:100%;height:auto;margin:16px 0 0}
footer{border-top:1px solid var(--line);padding:16px 0 35px}
#oops{position:absolute;top:45%;left:14px;right:14px;text-align:center;color:#f5bc82}
@media(max-width:900px){.hero{grid-template-columns:1fr}.stage{height:clamp(315px,56vw,530px)}aside{gap:12px}header{flex-wrap:wrap}.tabs,.tools{gap:5px}.legend{bottom:10px;left:12px;right:12px}.tools{top:10px;left:12px;right:12px}.tools button{padding:5px 8px;font-size:12px}.ramp{width:158px}header h1{font-size:22px}.legend>span{display:none}}
</style>
<header><div><strong>ROADLAB　/　OPENFOAM</strong><h1>LK03　车身压力分布</h1></div><div class="tabs"><button id="shade" aria-pressed="true">立体着色</button><button id="flat" aria-pressed="false">等值色</button><button id="wire" aria-pressed="false">网格</button></div></header>
<section class="hero">
<div class="stage"><canvas id="model"></canvas><div id="oops">准备三维壁面…</div>
<div class="tools"><button data-v="front">前侧</button><button data-v="back">后侧</button><button data-v="top">车顶</button><button data-v="belly">底盘</button><button id="reset">复位</button></div>
<div class="legend"><div>压力系数 Cp<div class="ramp"></div><div class="scale"><span>−1</span><span>−0.5</span><span>0</span><span>+0.5</span><span>+1</span></div></div><span>拖动旋转　滚轮缩放　悬停取值</span><b id="probe">Cp　—</b></div></div>
<aside>
<div><div class="row"><h2>稳态迭代步</h2><output id="step"></output></div><input aria-label="稳态迭代步" id="range" type="range" min="0" max="4" value="4" step="1"><div class="scale"><small>100</small><small>200</small><small>300</small><small>400</small><small>500</small></div></div>
<hr><div class="nums"><span>总阻力系数 Cd</span><output id="cd"></output><span>升力系数 Cl</span><output id="cl"></output><span>阻力面积 CdA</span><output id="area"></output><span>其中压力项</span><output id="press"></output></div>
<hr><div><div class="row"><h2>阻力系数变化</h2><small>51 ~ 500 步</small></div><canvas id="chart" width="620" height="224"></canvas><p id="average"></p></div>
<hr><p>来流 20 m/s，参考面积 2.2 m²。使用原始 CFD 壁面。仅颜色在 ±1 处截断，读数保留插值。等值色模式关闭光照。</p>
</aside></section>
<section><img alt="沿车身中剖面投影的速度流线与局部回流" src="data:image/png;base64,@CUT@"></section>
<section class="test">
<div><div class="row"><h2>同速阻力试算</h2><output id="speed"></output></div>
<input id="kmh" type="range" min="0" max="135" value="72" step="1" aria-label="车速 km/h">
<div class="row"><span>假定密度</span><select id="density"><option value="1">1.000 kg/m³　算例设定</option><option value="1.225">1.225 kg/m³　示例</option></select></div>
<p>取末 100 步平均 CdA。仅 72 km/h 有流场数据，其余速度按平方关系估算。这里只做对照，不改变驾驶参数。</p></div>
<div class="compare"><div class="row"><span>LK03　·　½ ρv² CdA</span><output id="aero"></output></div>
<div class="bar"><i id="aerobar"></i></div><div class="row"><span>RoadLab 1.3　·　原二次阻力项</span><output id="base"></output></div><div class="bar"><i id="basebar"></i></div>
<small>原模型按 1540 kg × 0.00049 × v² 计算，未叠加常数项。两条横轴的满刻度均为 1100 N。</small></div>
</section>
<footer>速度剖面固定为末步结果。稳态迭代展示求解过程，不能当作实际行车的时间序列。气动数据来自这份网格，未经领克 03 实车标定。</footer>
<script type="module">
const $=id=>document.getElementById(id);
function compare(){
 const v=+$('kmh').value/3.6;
 $('speed').textContent=$('kmh').value+' km/h';
 for(const [key,force] of [['aero',.5*+$('density').value*v*v*@CDA@],['base',1540*.00049*v*v]]){
  $(key).textContent=force.toFixed(1)+' N';$(key+'bar').style.width=(force/11)+'%';
 }
}
$('kmh').oninput=$('density').onchange=compare;compare();
try{
const T=await import("data:text/javascript;base64,@THREE@");
const frames=@FRAMES@,cd=@HISTORY@;
const binary=(src,cls)=>new cls(Uint8Array.from(atob(src),s=>s.charCodeAt(0)).buffer);
const pos=binary('@POS@',Float32Array),tri=binary('@TRI@',Uint32Array);
const samples=@SAMPLES@.map(a=>binary(a,Float32Array));
const canvas=$('model'),renderer=new T.WebGLRenderer({canvas,alpha:true,antialias:true});
const world=new T.Scene(),cam=new T.PerspectiveCamera(26,1,.02,90);
const geom=new T.BufferGeometry();
geom.setAttribute('position',new T.BufferAttribute(pos,3));
geom.setIndex(new T.BufferAttribute(tri,1));geom.computeVertexNormals();
const cp=new T.BufferAttribute(samples.at(-1),1);
geom.setAttribute('cp',cp);
const mat=new T.ShaderMaterial({side:T.DoubleSide,uniforms:{shade:{value:1}},
vertexShader:'attribute float cp; varying float val; varying vec3 n;void main(){val=cp;n=normalMatrix*normal;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
fragmentShader:'varying float val;varying vec3 n;uniform float shade;void main(){float x=clamp(val,-1.,1.)*2.+2.;vec3 a=vec3(47.,74.,204.);vec3 b=vec3(53.,164.,238.);vec3 c=vec3(96.,224.,195.);vec3 d=vec3(255.,226.,115.);vec3 e=vec3(239.,87.,59.);vec3 color=x<1.?mix(a,b,x):x<2.?mix(b,c,x-1.):x<3.?mix(c,d,x-2.):mix(d,e,x-3.);vec3 norm=normalize(n);float lum=.68+.34*max(0.,dot(norm,normalize(vec3(-.55,.8,.7))))+.10*abs(norm.z);gl_FragColor=vec4(color/255.*mix(1.,lum,shade),1.);}'});
world.add(new T.Mesh(geom,mat));
const car=world.children[0];
const wire=new T.Mesh(geom,new T.MeshBasicMaterial({wireframe:true,transparent:true,opacity:.37,color:0x06101b,depthWrite:false}));
wire.visible=false;world.add(wire);
const grid=new T.GridHelper(32,64,0x7492a2,0x486177);grid.position.y=-.045;grid.material.transparent=true;grid.material.opacity=.23;world.add(grid);
const preset={front:[-1.02,.34],back:[2.25,.29],top:[-1.57,1.567],belly:[-1.57,-1.567]};
let a,b,zoom,drag;
const render=()=>{
 const w=canvas.clientWidth,h=canvas.clientHeight;
 if(!w||!h)return;
 renderer.setPixelRatio(Math.min(devicePixelRatio,2));renderer.setSize(w,h,false);
 cam.aspect=w/h;cam.updateProjectionMatrix();
 const dist=Math.max(7.6,12.3/cam.aspect)*zoom;
 cam.position.set(dist*Math.sin(a)*Math.cos(b),.71+dist*Math.sin(b),-dist*Math.cos(a)*Math.cos(b));
 cam.lookAt(0,.71,0);grid.visible=b>0;
 renderer.render(world,cam);
};
const reset=v=>{[a,b]=preset[v];zoom=1;$('probe').textContent='Cp　—';render()};
const chart=index=>{
 const g=$('chart').getContext('2d'),W=g.canvas.width,H=g.canvas.height;
 g.clearRect(0,0,W,H);g.lineWidth=2;
 const start=50,data=cd.slice(start),lo=Math.floor(Math.min(...data)*100)/100,hi=Math.ceil(Math.max(...data)*100)/100;
 const X=i=>75+(W-85)*(i-start)/(cd.length-1-start),Y=v=>17+(H-32)*(hi-v)/(hi-lo);
 g.font='23px Consolas';g.fillStyle='#95aec2';
 for(const v of [hi,(lo+hi)/2,lo]){g.fillText(v.toFixed(3),0,Y(v)+7);g.fillRect(75,Y(v),W-85,1)}
 g.beginPath();for(let i=start;i<cd.length;i++)g.lineTo(X(i),Y(cd[i]));
 g.strokeStyle='#72e6cf';g.lineWidth=3;g.stroke();
 const i=frames[index].step-1;
 g.beginPath();g.moveTo(X(i),0);g.lineTo(X(i),H);g.strokeStyle='#ffa961';g.stroke();
 g.beginPath();g.arc(X(i),Y(cd[i]),7,0,Math.PI*2);g.fillStyle='#ffa961';g.fill();
};
function step(){
 const i=+$('range').value,f=frames[i];
 cp.array=samples[i];cp.needsUpdate=true;
 $('step').textContent=f.step;$('cd').textContent=f.Cd.toFixed(4);$('cl').textContent=f.Cl.toFixed(4);
 $('area').textContent=f.CdA.toFixed(3)+' m²';$('press').textContent=f.pressureCdA.toFixed(3)+' m²';
 $('average').textContent='末 100 步均值   '+(cd.slice(-100).reduce((a,b)=>a+b,0)/100).toFixed(5);
 $('probe').textContent='Cp　—';chart(i);render();
}
const pick=new T.Raycaster(),project=new T.Vector2();
canvas.onpointerdown=e=>{canvas.setPointerCapture(e.pointerId);drag=[e.clientX,e.clientY,a,b]};
canvas.onlostpointercapture=()=>drag=null;
canvas.onpointermove=e=>{
 if(drag){
  a=drag[2]+(e.clientX-drag[0])*.007;b=T.MathUtils.clamp(drag[3]+(e.clientY-drag[1])*.008,-1.567,1.567);
  $('probe').textContent='Cp　—';render();return;
 }
 const r=canvas.getBoundingClientRect();project.set((e.clientX-r.left)*2/r.width-1,1-(e.clientY-r.top)*2/r.height);
 pick.setFromCamera(project,cam);const hit=pick.intersectObject(car)[0];
 if(!hit){$('probe').textContent='Cp　—';return}
 const {a:i,b:j,c:k}=hit.face,P=idx=>new T.Vector3().fromArray(pos,3*idx);
 const w=T.Triangle.getBarycoord(hit.point,P(i),P(j),P(k),new T.Vector3());
 if(w)$('probe').textContent='Cp  '+(w.x*cp.getX(i)+w.y*cp.getX(j)+w.z*cp.getX(k)).toFixed(3);
};
canvas.onwheel=e=>{e.preventDefault();zoom=T.MathUtils.clamp(zoom*Math.exp(e.deltaY*.001),.5,1.65);render()};
document.querySelectorAll('[data-v]').forEach(btn=>btn.onclick=()=>reset(btn.dataset.v));
$('reset').onclick=()=>reset('front');
$('range').oninput=step;
$('wire').onclick=()=>{$('wire').setAttribute('aria-pressed',wire.visible=!wire.visible);render()};
for(const id of ['flat','shade'])$(id).onclick=()=>{
 for(const mode of ['flat','shade'])$(mode).setAttribute('aria-pressed',mode===id);
 mat.uniforms.shade.value=+(id==='shade');render()
};
window.addEventListener('resize',render);reset('front');step();$('oops').hidden=true;
}catch(e){$('oops').textContent='三维壁面显示失败，需支持 WebGL 2。 '+e.message.slice(0,120);console.error(e.message.slice(0,120))}
</script></html>'''
    def pack(v):
        return base64.b64encode(v).decode('ascii')
    xyz=coords[:,[1,2,0]].astype('<f4',order='C')
    tags={'@FRAMES@':json.dumps(report['frames']), '@HISTORY@':json.dumps(history[:,1].tolist()),
          '@CDA@':str(report['histories'][report['matched']]['last100']['CdA']),
          '@CUT@':pack((out/'flow.png').read_bytes()),'@THREE@':pack((ROOT/'web/three.js').read_bytes()),
          '@SAMPLES@':json.dumps([pack(a.astype('<f4')) for a in cp_by_step.values()]),
          '@POS@':pack(xyz),'@TRI@':pack(tri[:,::-1].astype('<u4',order='C'))}
    for tag,v in tags.items():
        markup=markup.replace(tag,v)
    license=(ROOT/'web/three.LICENSE.txt').read_text(encoding='utf8')
    (out/'LK03-flow.html').write_text(markup+'\n<!--\n'+license+'\n-->',encoding='utf8')


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--case',type=Path,help='OpenFOAM case (default: ref/lk03, then ../lk03)')
    parser.add_argument('--stl',type=Path,help='Reference STL (default: ref/lk03.stl, then ../lk03.stl)')
    parser.add_argument('--out',type=Path,default=ROOT/'build/aero')
    args=parser.parse_args()
    report,history,coords,tri,cp,cut=analyse(args.case,args.stl)
    args.out.mkdir(parents=True,exist_ok=True)
    cut_plot(cut,args.out)
    viewer(args.out,report,history,coords,tri,cp)
    (args.out/'analysis.json').write_text(json.dumps(report,ensure_ascii=False,indent=2,allow_nan=False),encoding='utf8')
    print(json.dumps(report['wall']))
    print(json.dumps(report['frames']))

if __name__=='__main__':
    main()
