"""Section-built 03 study for RoadLab. Coordinates in m, x right, y up, -z forward.
Rebuild: python lk03_model.py. The archived CFD geometry is separate. See Garage.md for references.
"""
import numpy as np
from scipy.interpolate import PchipInterpolator as spline
from math import sin,cos,pi,sqrt,exp
from pathlib import Path
from collections import defaultdict
import json,base64,struct
import lk03_champion
root=Path(__file__).resolve().parent
out=root/'build'/'lk03'
out.mkdir(parents=True,exist_ok=True)
# sRGB, metalness, roughness. Material names also group the runtime streams.
palette={
 'Glacier':('cf1325',.54,.23),'Glass':('0b101b',.54,.135),'Obsidian':('10151c',.4,.24),
 'Intake':('090c11',.04,.62),'Titanium':('464f58',.83,.29),'Alloy':('cad3d6',.88,.19),
 'Tyre':('181c22',.02,.69),'Rotor':('626974',.8,.38),'Ceramic':('d72732',.34,.2),
 'Lens':('550817',.32,.16),'Tail':('fe1628',.08,.17),'Stop':('ff2529',.08,.17),
 'DRL':('edffff',.18,.17),'Beam':('aeedff',.15,.21),'Reverse':('fffdf3',.05,.15),
 'Left':('ff8e0b',.15,.14),'Right':('ff8e0b',.15,.14),'Plate':('172837',.24,.33)}
V=np.array
side=(-1,1)
zero=np.zeros(3)
lin=lambda a,b,n:np.linspace(a,b,n+1)
def clamp(x): return min(1,max(0,x))
def interp(keys):
    s=spline(*zip(*keys))
    return lambda z:float(s(z))
def unit(v):return v/max(1e-10,np.linalg.norm(v))
def lines(path,n):
    pts=V(path)
    return np.concatenate([np.linspace(a,b,n,endpoint=False) for a,b in zip(pts,pts[1:])]+[pts[-1:]])
class Model:
    def __init__(self):
        self.parts=defaultdict(list)
        self.group='Body'
    def mesh(self,mat,points,idx,aim=None):
        p=V(points).reshape(-1,3)
        t=V(idx,dtype=np.int32).reshape(-1,3)
        a,b,c=p[t].transpose(1,0,2)
        n=np.cross(b-a,c-a)
        if aim is not None and n.sum(0)@V(aim)<0:t=t[:,::-1]
        self.parts[(self.group,mat)].append((p,t))
    def grid(self,mat,ps,aim=None,wrap=False):
        q=V(ps);a,b=q.shape[:2]
        i,j=np.mgrid[:a-1,:b if wrap else b-1]
        x=i*b+j;y=i*b+(j+1)%b
        self.mesh(mat,q,np.stack((x,y,y+b,x,y+b,x+b),axis=-1),aim)
    def strip(self,mat,path,r,steps=7):
        p=V(path,dtype=float)
        d=np.gradient(p,axis=0);axis=V([0.,1.,0.])
        if abs(unit(d[0])[1])>.85:axis=V([1.,0.,0.])
        rows=[]
        for center,t in zip(p,d):
            t=unit(t);axis=unit(axis-t*(t@axis));cross=np.cross(t,axis)
            rows.append([center+r*(cos(a)*axis+sin(a)*cross) for a in lin(0,2*pi,steps)[:-1]])
        self.grid(mat,rows,wrap=True)
    def box(self,mat,pos,size,rot=0):
        axis=V([[1.,0,0],[0,cos(rot),sin(rot)],[0,-sin(rot),cos(rot)]])
        for i in range(3):
            a,b,c=np.roll(axis*V(size)[:,None]*.5,i,axis=0)
            for d in side:
                self.grid(mat,[[pos+d*a+v*b+u*c for v in side] for u in side],d*a)
    def ell(self,mat,pos,scale,n=18,k=10):
        self.grid(mat,[[pos+V(scale)*[cos(b)*cos(a),sin(b),cos(b)*sin(a)] for a in lin(0,2*pi,n)[:-1][::-1]] for b in lin(-pi/2,pi/2,k)],wrap=True)
    def patch(self,mat,fn,top,bottom,n,aim,k=1):
        self.grid(mat,[[fn(*v) for v in np.linspace(lines(top,n),lines(bottom,n),k+1)[i]] for i in range(k+1)],aim)


def build_model(champion):
    m=Model()
    materials=palette.copy()
    if champion:
        materials.update(Glacier=('ff690d',.49,.23),Carbon=('171a20',.57,.27))
    # Widebody sections. Distances in m, station zero at midway between axles.
    F,B=-1.984,1.976
    arch=.376 if champion else .384
    A=1.365
    width=interp([(F,.913),(-1.81,.942),(-1.365,.9505),(-1.015,.947),(-.942,.929),(-.899,.904),(-.37,.901),(.38,.905),(.877,.927),(1.37,.9505),(1.67,.949),(B,.924)])
    if champion:
        width=interp([(F,.89),(-1.73,.917),(-1.365,.9255),(-.93,.907),(-.44,.904),(.54,.902),(.92,.915),(1.365,.9255),(1.69,.913),(B,.898)])
    height=interp([(F,.841),(-1.844,.885),(-1.56,.945),(-1.2,.98),(-.92,.991),(-.41,1.005),(.53,1.024),(1.32,1.062),(1.74,1.095),(B,1.083)])
    base=interp([(F,.193),(-1.75,.204),(-.9,.192),(.91,.192),(1.79,.222),(B,.25)])
    def ease(t):
        t=clamp(t)
        return t*t*(3-2*t)
    def deck(z,u):
        t=abs(u)
        hood=ease((-z-.78)*1.77)
        return height(z)-.033*t*t-.049*t**10-.039*t**44+hood*(.038*exp(-((t-.774)/.129)**2)-.018*exp(-((t-.555)/.13)**2))
    def edge(z):return deck(z,1)
    def bottom(z):
        r=abs(abs(z)-A)
        if r<=arch:return .33+sqrt(max(0,arch**2-r*r))
        return base(z)+(.33-base(z))*clamp(1-(r-arch)/.015)
    def flank(z,h):
        # Belt crease, recessed door blades and overfender shoulders.
        wheel=ease((abs(z)-.695)/.41)*ease((2.07-abs(z))/.285)
        dh=h-(.893+.036*z)
        shoulder=clamp((h-edge(z)+.092)/.092)
        cut=.036*exp(-((h-.419-.022*z)/.116)**2)
        belt=.018*exp(-((dh+.063)/.054)**2)-.006*exp(-((dh+.012)/.016)**2)
        fold=.017*exp(-((h-.269)/.028)**2)
        return width(z)-.010-(.06-.043*wheel)*clamp((.59-h)/.374)**1.69-(1-wheel)*(cut+belt-fold)-.032*shoulder**2
    def S(d,z,h,o=0):
        dist=sqrt((abs(z)-A)**2+max(0,h-.33)**2)-arch
        lip=(.004 if champion else .0078)*clamp(1-dist/.061)-.006*exp(-((dist-.097)/.036)**2)
        x=flank(z,h)+lip+o
        if champion:x=min(x,.92148)
        return V([d*x,h,z])
    def H(z,u,off=0):
        return V([u*flank(z,edge(z)),deck(z,u)+off,z])
    zs=sorted(set(list(lin(F,B,116))+[d*A+arch*cos(a) for d in side for a in lin(0,pi,38)]+
        [d*A+e*i for d in side for e in side for i in [.388,.394,.399,.404,.424,.443,.455,.475,.50]]))
    for d in side:
        # Even vertical sampling near the inflections gives a continuous clear coat.
        m.grid('Glacier',[[S(d,z,t) for t in lin(bottom(z),edge(z),42)] for z in zs],[d,0,0])
    for d in side:
        m.grid('Intake',[[S(d,z,bottom(z)),V([d*.575,bottom(z)-.007,z]),V([d*.49,.183,z])] for z in zs],[0,-1,0])
        for a in (-A,A):
            arc=[z for z in zs if abs(z-a)<.415]
            m.strip('Intake',[S(d,z,bottom(z),-.006) for z in arc],.007)
            # A separate radial band avoids stretching a vertical surface over the arch.
            m.grid('Glacier',[[S(d,a-r*cos(t),.33+r*sin(t),.002) for r in [arch,.389,.436,.446]] for t in lin(0,pi,62)],[d,0,0])
        # Run the splitter and diffuser into the wheel openings.
        for lo,hi in [(F,-1.765),(1.771,B)]:
            m.grid('Obsidian',[[S(d,z,base(z)+y,o) for y,o in [(.021,-.002),(.004,.015),(-.023,.017),(-.03,-.011),(-.027,-.33)]] for z in lin(lo,hi,13)],[d,-.2,0])
    us=sorted(set([round(x,6) for x in lin(-1,1,68)]+[d*x for d in side for x in [.92,.953,.966,.979,.989,.996]]))
    m.box('Intake',V([0,.201,0]),[1.18,.06,3.92])
    def end(d,u,h,off=0):
        z=F if d<0 else B
        a=abs(u)
        # Bumper waist is in front of the radiator and lamps.
        if d<0:
            depth=2.294+.019*exp(-((h-.525)/.043)**2)+.026*exp(-((h-.20)/.031)**2)+.012*ease((h-.631)/.052)
        else:
            depth=2.302+.012*exp(-((h-.532)/.099)**2)-.043*ease((h-.61)/.24)-.018*ease((h-.95)/.13)
        return V([u*flank(z,h),h,z+d*((depth-abs(z))*(1-.43*a*a-.57*a**9)+off)])
    def nose(d,u,t,o=0):
        z=F if d<0 else B
        p=H(z,u)
        # The upper front rolls down to the eyebrow rail. Boot lip turns more abruptly.
        h=.691+.018*u*u if d<0 else 1.018-.014*u*u
        h=h+(p[1]-h)*u**18
        pt=end(d,u,h)
        pt[0]=p[0]+u*(flank(z,h)-flank(z,p[1]))*(1-abs(u)**5)
        r=1-(1-t)**(1.45 if d<0 else 2.17)
        rise=(t*.672+.328*t**3) if d<0 else (.267*t+.733*t**3)
        return V([p[0]+(pt[0]-p[0])*r,p[1]+(h-p[1])*rise+o,p[2]+(pt[2]-p[2])*r])
    m.grid('Glacier',[[nose(-1,u,t) for u in us] for t in lin(1,0,19)[:-1]]+
           [[H(z,u) for u in us] for z in lin(F,B,84)]+
           [[nose(1,u,t) for u in us] for t in lin(0,1,12)[1:]],[0,1,0])
    for d,z in [(-1,F),(1,B)]:
        def rim(u,t):
            top=nose(d,u,1)
            h=(1-t)*base(z)+t*top[1]
            p=end(d,u,h)
            p[0]+=t**6*(top[0]-end(d,u,top[1])[0])
            return p
        m.grid('Glacier',[[rim(u,t) for u in us] for t in lin(0,1,43)],[0,0,d])
        m.grid('Intake',[[rim(u,0),V([rim(u,0)[0],base(z),z])] for u in us],[0,-1,0])

    # Black roof and A pillars, body-colour C pillars and a rising daylight opening.
    roof=interp([(-1.162,.962),(-1.03,1.039),(-.88,1.146),(-.68,1.261),(-.48,1.362),
                 (-.28,1.421),(-.08,1.445),(.331,1.456),(.688,1.449),(.917,1.429),
                 (1.133,1.391),(1.365,1.314),(1.77,1.119),(1.895,1.062)])
    def C(s,z,o=0):
        t=clamp((z+1.162)/3.057)
        w=.794-.164*sin(t*pi)**.8
        r=abs(s)
        return V([s*w,roof(z)+(.004 if champion else 0)-.037*r*r-.026*r**15+o,z+(.183*(1-t)**4-.122*t**4)*s*s])
    def W(d,z,t,o=0):
        p=C(d,z)
        foot=H(p[2],d*.914,-.012)
        return foot*(1-t)+p*t+V([d*(o+.015*sin(t*pi)),0,0])
    for z1,z2,mat in [(-1.162,-.302,'Glass'),(-.302,-.229,'Obsidian'),(-.229,.827,'Glass'),(.827,1.014,'Obsidian'),(1.014,1.895,'Glass')]:
        m.grid(mat,[[C(s,z) for s in lin(-1,1,36)] for z in lin(z1,z2,24)],[0,1,0])
        if mat=='Obsidian':
            m.strip('Intake',[C(s,z1,.002) for s in lin(-1,1,38)],.0026)
    for d in side:
        curve=lin(-1.162,1.895,81)
        for x1,x2,mat in [(-1.162,.995,'Obsidian'),(.995,1.895,'Glacier')]:
            segment=lin(x1,x2,52)
            m.grid(mat,[[C(d*s,z,.0018) for s in [.931,.954,.984,1]] for z in segment],[0,1,0])
            m.grid(mat,[[W(d,z,t) for t in lin(0,1,12)] for z in segment],[d,.2,0])
        opening=[(-.964,.62,.627),(-.89,.313,.641),(-.77,.201,.743),(-.47,.118,.839),(-.25,.094,.884),(-.01,.085,.918),(.53,.098,.927),(.89,.124,.91),(.99,.144,.886),(1.137,.181,.727),(1.197,.205,.562),(1.241,.287,.394),(1.246,.335,.338)]
        lo,hi=[interp([(z,item[i]) for z,*item in opening]) for i in [0,1]]
        def frame(z,t,o=.005):return W(d,z,lo(z)*(1-t)+hi(z)*t,o)
        def door(z,t):return z+.083*(t-.4)*exp(-((z-.2)/.34)**2)-.042*t*exp(-((z-.95)/.216)**2)
        for a,b,mat in [(-.964,.19,'Glass'),(.19,.31,'Obsidian'),(.31,.963,'Glass'),(.963,1.005,'Obsidian'),(1.005,1.246,'Glass')]:
            m.grid(mat,[[frame(door(z,t),t) for t in lin(0,1,9)] for z in lin(a,b,max(4,int(42*(b-a))))],[d,0,0])
            if mat=='Obsidian':
                for j in [a,b,(a+b)/2]:m.strip('Intake',[frame(door(j,t),t,.01) for t in lin(0,1,10)],.0024)
        for t in [0,1]:
            m.strip('Obsidian',[frame(z,t,.007) for z in lin(-.964,1.246,77)],.013)
            m.strip('Intake',[frame(z,t,.019) for z in lin(-.964,1.246,77)],.0027)
        m.strip('Intake',[C(d*.931,z,.004) for z in curve],.004)
        for line in [[(-.905,.227),(-.909,.378),(-.93,.778),(-.926,.91)],
                     [(.152,.222),(.144,.394),(.162,.696),(.218,.961)],
                     [(.776,.214),(.913,.393),(1.031,.631),(1.178,.82),(1.206,1.013)]]:
            m.strip('Intake',[S(d,z,y,.0015) for z,y in lines(line,15)],.0021,5)
        if champion:
            m.strip('Intake',[S(d,z,y,.002) for z,y in lines([(-.924,.901),(-.896,.957)],7)],.0022)
        else:
            # Vent inset at the rear of the flared front wheel arch.
            def gill(t,w):
                y=.229+t*.708
                z=-.93-.021*sin(pi*t)+w*(.053-.039*t**4)
                return S(d,z,y,.002)
            m.grid('Intake',[[gill(t,w) for w in lin(-.62,.74,12)] for t in lin(0,1,45)],[d,0,.3])
            m.strip('Obsidian',[gill(t,-.492) for t in lin(0,1,29)],.006)
            for t in lin(.05,.83,13):m.strip('Titanium',[gill(t,w) for w in lin(-.325,.36,3)],.0016,4)
        for z in [-.005,.979]:
            h=.878+.034*z
            m.ell('Obsidian',S(d,z,h,.003),[.014,.039,.071])
            m.ell('Obsidian',S(d,z,h,.019),[.022,.023,.115],24,12)
            m.strip('Titanium',[S(d,z+j,h+.01,.036-.008*(j/.106)**2) for j in lin(-.096,.096,9)],.003)
        m.grid('Obsidian',[[S(d,z,y,o-.009*ease((abs(z)-.8)/.142)) for y,o in [(.242,.001),(.212,.034),(.177,.065),(.151,.06),(.15,-.066)]] for z in lin(-.946,.947,29)],[d,0,0])
        m.grid('Glacier',[[S(d,z,y,o) for y,o in [(.253,.004),(.232,.028),(.217,.043),(.208,.038)]] for z in lin(-.898,.923,24)],[d,0,0])
        # Rounded trapezoidal piano black door mirrors with a bright lower edge.
        m.strip('Obsidian',[W(d,-.67,.112),[d*.871,.984,-.682],[d*.951,1.053,-.701]],.03,12)
        def mirror(x,u,up=0):
            a=.077*(1-.35*x*x)
            return V([d*(.978+.118*x),1.071+a*u+.011*x,.004*x-.69+up])
        for dz,mat in [(-.008,'Obsidian'),(.001,'Glass')]:
            m.grid(mat,[[mirror(x,t*sqrt(1-x**6)*.94,.047+dz) for x in lin(-1,1,22)] for t in lin(-1,1,7)],[0,0,1])
        def cap(x,theta):
            s=sqrt(max(0,1-x**6))
            return mirror(x,cos(theta)*s,.045-.14*s*sin(theta))
        m.grid('Obsidian',[[cap(x,t) for x in lin(-1,1,21)] for t in lin(0,pi,18)],[0,0,-1])
        m.strip('Alloy',[cap(x,1.77) for x in lin(-.5,.965,22)],.0046)
        if d==1:
            m.strip('Obsidian',[S(d,1.532+.083*sin(t),.856+.072*cos(t),.002) for t in lin(0,2*pi,32)],.002)
    for z in lin(1.09,1.724,12):
        m.strip('Titanium',[C(u,z,.0013) for u in lin(-.875,.875,18)],.00078,4)
    for z in [-1.075,1.766]:
        m.strip('Obsidian',[C(u,z,.002) for u in lin(-.95,.95,36)],.007)
    m.grid('Obsidian',[[C(u,z,.002+v) for u,v in [(-w,0),(0,h),(w,0)]] for z,w,h in [(.82,.001,.002),(.91,.028,.013),(.991,.029,.031),(1.012,.012,.006)]],[0,1,0])
    m.strip('Stop',[C(u,1.068,.008) for u in lin(-.33,.33,12)],.008)

    # Split daytime lights. The two lit leading edges turn back into long converging
    # lenses. The surface follows both the rolled front edge and the bonnet.
    for d in side:
        def hood(s,u,o=0):
            return nose(-1,u,-s/.38,o) if s<0 else H(F+s,u,o)
        def drl(k,t,u,extra):
            centre=.718+.103*k+(.135-.077*k)*t
            w=(.047-.032*t)*sqrt(max(0,1-t**8))
            q=ease(t/.26)
            return hood(-.213+.603*t+.019*k,d*(centre+w*u),.004+(.013+.024*q)*(1-t)**1.75*(1-u**4)+extra)
        for k in [0,1]:
            m.grid('Obsidian',[[drl(k,t,u,0) for u in lin(-1,1,10)] for t in lin(0,1,30)],[0,1,-.5])
            m.grid('Obsidian',[[drl(k,0,u,delta) for u in lin(-1,1,10)] for delta in [-.021,0]],[0,0,-1])
            m.grid('DRL',[[drl(k,t,-.34+v*(.345-.218*t),.0024) for v in lin(-1,1,4)] for t in lin(.0,.934,32)],[0,1,-.5])
            m.strip('DRL',[drl(k,0,-.34,a) for a in lin(-.013,.001,4)],.009)
            m.strip('Titanium',[drl(k,t,.72,.002) for t in lin(0,.9,27)],.002)
        m.strip('Intake',[hood(s,d*(.695+.107*(s+.2)),.002) for s in lin(-.167,.921,42)],.0022)
        m.strip('Intake',[hood(-.184+.021*u*u,d*u,.002) for u in lin(0,.71,28)],.002)
        m.strip('Intake',[hood(.086+.243*(u-.71),d*u,.002) for u in lin(.81,1,12)]+[S(d,z,y,.001) for z,y in lines([(-1.828,edge(-1.828)),(-1.663,.641)],8)],.0018)
    # A thin geometric badge on the bonnet.
    for mat,s,x,o in [('Alloy',.025,.04,.006),('Obsidian',.020,.034,.008)]:
        m.grid(mat,[[nose(-1,u,t,o) for u in lin(-x,x,6)] for t in lin(.314-s*2.5,.314+s*2.5,4)],[0,1,-.4])
    def lettering(word,step,ht,x0,y0,z0,mat,r,wrap=0):
        glyph={'L':'000646','Y':'002340|2326','N':'06004640','K':'0006|400346',
               '&':'461201203121031646|4336','C':'401001051646','O':'301001051636454130',
               '0':'301001051636454130','3':'0030413223|2344353606'}
        for i,ch in enumerate(word):
            for path in glyph[ch].split('|'):
                pts=[]
                for x,y in zip(path[::2],path[1::2]):
                    a=x0+(i+int(x)/6.-len(word)/2+.1667)*step*(1 if z0>0 else -1)
                    b=y0+ht*(.5-int(y)/6)
                    z=z0 if not wrap else end(wrap,a/flank(B if wrap==1 else F,b),b,abs(z0))[2]
                    pts.append(V([a,b,z]))
                for a,b in zip(pts,pts[1:]):m.strip(mat,[a,b],r,6)
    def panel(fn,mat,top,bot,o=.01,steps=7,k=5):
        m.patch(mat,lambda u,h:fn(u,h,o),top,bot,steps,[d*.36,0,-1 if fn==fr else 1],k)
    def trim(fn,mat,path,o=.023,r=.006,n=6):
        m.strip(mat,[fn(u,h,o) for u,h in lines(path,n)],r,6)
    for d in side:
        def fr(u,y,o=.01):return end(-1,d*u,y,o)
        def ba(u,y,o=.01):return end(1,d*u,y,o)
        # Twin projector units and the narrow black belt across the nose.
        panel(fr,'Obsidian',[(0,.681),(.537,.686),(.857,.69),(.963,.688)],[(0,.582),(.571,.585),(.878,.605),(.963,.679)],.009)
        panel(fr,'Glass',[(.545,.675),(.873,.68),(.94,.677)],[(.605,.598),(.854,.611),(.94,.671)],.015)
        trim(fr,'Titanium',[(.546,.675),(.604,.592),(.856,.606)],.019,.0042)
        for u in [.672,.811]:
            panel(fr,'Titanium',[(u-.042,.656),(u+.037,.657)],[(u-.041,.619),(u+.039,.621)],.021,2)
            panel(fr,'Beam',[(u-.028,.652),(u+.024,.653)],[(u-.028,.626),(u+.024,.627)],.026,3)
        trim(fr,'Right' if d>0 else 'Left',[(.587,.671),(.84,.677),(.927,.676)],.032,.005)
        if champion:
            lk03_champion.front(m,d,fr,panel,trim)
        else:
            # The three air paths have distinct rims, vane depths and exposed paint dividers.
            panel(fr,'Intake',[(0,.499),(.434,.507),(.538,.517),(.658,.527),(.911,.538),(.961,.478)],
                  [(0,.193),(.441,.192),(.505,.195),(.567,.253),(.91,.245),(.987,.272)],.012,8,11)
            trim(fr,'Obsidian',[(0,.495),(.427,.503),(.67,.52),(.9,.533),(.946,.503),(.979,.302),(.951,.253),(.621,.244)],.021,.011)
            for region,count,xw,h,step,y0 in [('upper',2,.081,.035,.093,.609),('lower',7,.103,.036,.111,.22),('wing',5,.094,.036,.109,.278)]:
                for j in range(count):
                    y=y0+j*.042
                    u=(.623 if region=='wing' else 0)+.5*step*(j%2)
                    while u<({'upper':.488,'lower':.463,'wing':.881}[region]):
                        pts=[(max(0,u+dx*xw),y+dy*h) for dx,dy in [(-.55,.02),(-.33,.5),(.33,.5),(.55,.02),(.33,-.5),(-.33,-.5),(-.55,.02)]]
                        for k in range(6):
                            m.grid('Titanium' if k in (1,2) else 'Obsidian',
                              [[fr(a,b,off) for a,b in pts[k:k+2]] for off in [.015,.025]],[0,.2,-1])
                        trim(fr,'Titanium',pts[3:6],.025,.00165,1)
                        u+=step
            panel(fr,'Glacier',[(.487,.454),(.508,.473),(.557,.465),(.582,.45)],
                [(.472,.197),(.54,.205),(.631,.237),(.595,.253)],.032,6)
            trim(fr,'Glacier',[(.474,.202),(.5,.45),(.526,.467),(.562,.459)],.036,.008)
            panel(fr,'Glacier',[(.525,.211),(.597,.258),(.87,.249),(.959,.263)],
                               [(.475,.187),(.579,.195),(.874,.19),(.976,.217)],.026,7)
            for y in [.315,.379,.443]:trim(fr,'Titanium',[(.907,y-.007),(.958,y)],.024,.004)
            panel(fr,'Obsidian',[(0,.203),(.44,.202),(.78,.204),(.995,.208)],
                                [(0,.152),(.472,.153),(.783,.156),(.995,.176)],.028)
            trim(fr,'Titanium',[(0,.159),(.603,.156),(.87,.166),(.99,.178)],.035,.0037)
            m.grid('Obsidian',[[fr(.995,.176+.032*t,.028),S(d,F,.17+.041*t,.015)] for t in [0,1]],[d,0,-1])
    if not champion:lettering('03',.038,.036,-.444,.636,-.033,'Alloy',.004,-1)

    # Segmented tail lamps drop outside the boot. Real reflector blades, stop
    # lights, reversing and indicator meshes remain individually addressable.
    for d in side:
        def ba(u,y,o=.01):return end(1,d*u,y,o)
        panel(ba,'Obsidian',[(0,.984),(.633,.989),(.86,.985),(.972,.954),(.995,.903)],
                [(0,.854),(.643,.854),(.826,.751),(.975,.744),(.995,.81)],.014)
        panel(ba,'Lens',[(0,.973),(.778,.975),(.91,.957),(.977,.936)],[(0,.882),(.759,.88),(.883,.78),(.977,.773)],.02)
        trim(ba,'Tail',[(0,.978),(.767,.98),(.894,.974),(.959,.952),(.977,.907),(.974,.773)],.03,.0085)
        for j in range(9):
            u=.209+.069*j
            for k in (0,.021):
                trim(ba,'Tail',[(u+k,.949),(u+k+.006,.903)],.03,.0068,2)
        for j in range(3):
            u=.834+.043*j
            trim(ba,'Tail',[(u,.948-j*.006),(u+.004,.881-j*.039),(u-.011,.828-j*.023)],.031,.009,4)
        trim(ba,'Reverse',[(.341,.879),(.483,.879)],.03,.006,4)
        trim(ba,'Right' if d==1 else 'Left',[(.514,.869),(.739,.866),(.829,.811)],.034,.009)
        trim(ba,'Intake',[(.746,.984),(.761,.855),(.707,.712),(.633,.657),(.513,.645),(0,.644)],.005,.0022,9)
        # Wrap the end of the rear lamp onto the quarter panel.
        m.grid('Obsidian',[[S(d,z,h,.004) for h in lin(lo,hi,8)] for z,lo,hi in
          [(1.807,.926,.928),(1.835,.873,.946),(1.908,.775,.953),(1.98,.756,.913)]],[d,0,.14])
        m.strip('Tail',[S(d,z,h,.01) for z,h in lines([(1.828,.923),(1.872,.931),(1.94,.914),(1.978,.87)],5)],.006)
        m.grid('Obsidian',[[S(d,1.98,.756+t*.157,.004),ba(.995,.81+t*.093,.014)] for t in lin(0,1,9)],[d,0,.2])
        m.strip('Tail',[S(d,1.978,.87,.01),ba(.979,.889,.03)],.006)
        if champion:
            lk03_champion.rear(m,d,ba,panel,trim)
        else:
            # Integrated lip and upright corner ducts.
            m.grid('Obsidian',[[nose(1,d*u,t,.004+h*(1-u**6)) for t,h in [(.38,0),(.54,.022),(.74,.037),(.937,.055),(.968,.035),(.974,0)]] for u in lin(0,.911,28)],[0,1,0])
            panel(ba,'Obsidian',[(.878,.595),(.911,.63),(.938,.634)],[(.888,.234),(.956,.269),(.998,.256)],.015)
            trim(ba,'Lens',[(.909,.568),(.935,.356)],.028,.008)
            panel(ba,'Intake',[(0,.598),(.408,.589),(.51,.544),(.621,.398),(.916,.396),(.992,.327)],
                              [(0,.168),(.416,.177),(.58,.198),(.68,.2),(.911,.225),(.992,.26)],.02,7,10)
            trim(ba,'Obsidian',[(.309,.563),(.344,.534),(.43,.357),(.498,.333),(.83,.335),(.939,.273)],.03,.014)
            trim(ba,'Titanium',[(0,.343),(.323,.351),(.482,.342),(.575,.319)],.04,.005)
            for u in [.083,.257,.413,.558]:
                p=ba(u,.255,.001)
                m.box('Obsidian',p,[.017,.141,.064],-.16)
            m.grid('Obsidian',[[ba(u,.336,.022),ba(u,.19,.017),ba(u,.157,-.021),ba(u,.166,-.178)] for u in lin(.571,.943,19)],[0,0,1])
            # Large single pipe on either side with dark inner bore.
            def exhaust(t,z,r):return V([d*(.682+.088*r*cos(t)),.261+.074*r*sin(t),2.197+z])
            m.grid('Titanium',[[exhaust(t,z,r) for t in lin(0,2*pi,36)[:-1]] for z,r in [(-.084,1.18),(.072,1.12),(.085,.992),(.089,.865),(.07,.843)]],wrap=True)
            m.grid('Intake',[[exhaust(t,z,r) for t in lin(0,2*pi,36)[:-1]] for z,r in [(.073,.858),(.027,.84),(.026,0)]],wrap=True)
    if champion:
        lk03_champion.wing(m)
    else:
        # Black fixed aerofoil, end plates and inclined slotted supports.
        for d in side:
            for a,b in [((1.902,1.089),(2.162,1.288)),((2.045,1.072),(2.114,1.273))]:
                m.grid('Obsidian',[[[d*(.421+x),h,z+u] for x,u in [(-.011,-.026),(.011,-.026),(.011,.025),(-.011,.025)]] for z,h in (a,b)],wrap=True)
            m.box('Obsidian',V([d*.42,1.089,1.972]),[.065,.026,.236])
            m.grid('Obsidian',[[[d*(.784+x),h,z] for z,h in [(1.977,1.287),(2.164,1.353),(2.249,1.35),(2.21,1.23),(2.075,1.235)]] for x in [-.009,.009]],wrap=True)
            for x in [-.009,.009]:
                m.mesh('Obsidian',[[d*(.784+x),h,z] for z,h in [(1.977,1.287),(2.164,1.353),(2.249,1.35),(2.21,1.23),(2.075,1.235)]],
                       [[0,1,2],[0,2,3],[3,4,0]],[d*x,0,0])
            m.strip('Titanium',[[d*.794,1.303,2.073],[d*.794,1.318,2.18]],.004)
        m.grid('Obsidian',[[[x,y+.019*(x/.78)**4,z-.039*(x/.78)**2] for z,y in
            [(2.0,1.29),(2.01,1.302),(2.081,1.307),(2.2,1.311),(2.232,1.317),(2.23,1.303),(2.092,1.266),(2.042,1.267)]]
            for x in lin(-.784,.784,46)],wrap=True)
    lettering('LYNK&CO',.041,.032,0,.925,.032,'Alloy',.0026,1)
    lettering('03',.047,.031,.564,.813,.013,'Obsidian',.0035,1)
    for d,h,z in [(-1,.433 if champion else .489,-2.328),(1,.459,2.328)]:
        m.box('Obsidian',V([0,h,z]),[.481,.15,.019])
        m.box('Plate',V([0,h,z+d*.01]),[.468,.141,.005])
        lettering('03',.073,.066,0,h,z+d*.016,'Alloy',.0063)
    if champion:from lk03_wheels25 import wheel
    else:from lk03_wheels import wheel
    wheel(m)
    def parts():
        for (group,mat),chunks in m.parts.items():
            pts=[];faces=[];offset=0
            for p,t in chunks:
                pts.append(p);faces.append(t+offset);offset+=len(p)
            p=np.concatenate(pts).astype('<f4');t=np.concatenate(faces)
            assert np.isfinite(p).all()
            a,b,c=p[t].transpose(1,0,2)
            fn=np.cross(b-a,c-a)
            mask=np.linalg.norm(fn,axis=1)>1e-10
            t=t[mask];fn=fn[mask]
            norm=np.zeros_like(p)
            for k in range(3):np.add.at(norm,t[:,k],fn)
            norm/=np.maximum(1.e-10,np.linalg.norm(norm,axis=1,keepdims=True))
            norm[np.linalg.norm(norm,axis=1)<.1]=[0,1,0]
            # Surface derivatives keep the belt reflection continuous across the
            # extra tessellation where an arch meets a longitudinal body seam.
            if mat=='Glacier' and group=='Body':
                for i in range(2):
                    a=p[i*len(zs)*43:(i+1)*len(zs)*43]
                    for j,(x,h,z) in enumerate(a):
                        if j%43<2 or (champion and abs(z)>1.77):continue
                        dy=(S(1,z,h+.001)[0]-S(1,z,h-.001)[0])/.002
                        dz=(S(1,z+.001,h)[0]-S(1,z-.001,h)[0])/.002
                        norm[i*len(zs)*43+j]=unit(V([np.sign(x),-dy,-dz]))
            assert len(p)<65536
            yield group,mat,p,norm,t.astype('<u2')
    return materials,parts


def export(champion):
    materials,parts=build_model(champion)
    halfTrack,radius=(.7985,.32705) if champion else (.806,.335)
    buf=bytearray();views=[];accessors=[];meshes=[];nodes=[];mats=[]
    def write(a,target):
        while len(buf)%4:buf.append(0)
        views.append(dict(buffer=0,byteOffset=len(buf),byteLength=a.nbytes,target=target))
        buf.extend(a.tobytes())
        d=dict(bufferView=len(views)-1,count=len(a),componentType=5126 if a.ndim==2 else 5123,
               type='VEC3' if a.ndim==2 else 'SCALAR')
        if a.ndim==2:d.update(min=a.min(0).tolist(),max=a.max(0).tolist())
        accessors.append(d)
        return len(accessors)-1
    for name,(color,metal,rough) in materials.items():
        rgb=[(x/255)**2.2 for x in bytes.fromhex(color)]
        mat=dict(name=name,doubleSided=True,pbrMetallicRoughness=dict(baseColorFactor=rgb+[1],metallicFactor=metal,roughnessFactor=rough))
        if name in ['Tail','DRL','Beam']:mat.update(emissiveFactor=rgb)
        mats.append(mat)
    packs=[];prims=defaultdict(list);count=0
    streams=list(parts())
    if champion:
        # Warp only the bumpers beyond the two wheel openings, measuring
        # the model after trim, lettering and diffuser have all been fitted.
        body=[(p,n) for group,_,p,n,_ in streams if group=='Body']
        for sign,target in [(-1,1.365+.891),(1,1.365+1.063)]:
            stop=max((sign*p[:,2]).max() for p,n in body)
            scale=(target-1.77)/(stop-1.77)
            for p,n in body:
                mask=p[:,2]*sign>1.77
                p[mask,2]=sign*1.77+(p[mask,2]-sign*1.77)*scale
                n[mask,2]/=scale
                n[mask]/=np.maximum(1e-10,np.linalg.norm(n[mask],axis=1,keepdims=True))
    for g,mat,p,n,t in streams:
        count+=len(t)*(1 if g=='Body' else 4)
        raw=np.round(p*13000).astype('<i2').tobytes()+np.round(n*127).astype('i1').tobytes()+t.tobytes()
        packs.append([g,mat,len(p),base64.b64encode(raw).decode()])
        prims[g].append(dict(attributes=dict(POSITION=write(p,34962),NORMAL=write(n,34962)),indices=write(t.flatten(),34963),material=list(materials).index(mat)))
    for g,ps in prims.items():
        index=len(meshes)
        meshes.append(dict(name=g,primitives=ps))
        for d,z,name in ([(1,0,'Body')] if g=='Body' else [(d,z,ax+lr) for z,ax in [(-1.365,'F'),(1.365,'R')] for d,lr in [(-1,'L'),(1,'R')]]):
            nodes.append(dict(mesh=index,name=name+'_'+g,translation=[0,0,0] if g=='Body' else [d*halfTrack,radius,z],scale=[d,1,1]))
    doc=dict(asset=dict(version='2.0',generator='RoadLab / 03'),scenes=[dict(nodes=list(range(len(nodes))))],scene=0,
             nodes=nodes,meshes=meshes,materials=mats,accessors=accessors,bufferViews=views,buffers=[dict(byteLength=len(buf))])
    js=json.dumps(doc,separators=(',',':')).encode()
    js+=b' '*(-len(js)%4);buf+=b'\0'*(-len(buf)%4)
    glb=struct.pack('<4sIII4s',b'glTF',2,28+len(js)+len(buf),len(js),b'JSON')+js+struct.pack('<I4s',len(buf),b'BIN\0')+buf
    name='RoadLab-03-2025' if champion else 'RoadLab-03'
    (out/(name+'.glb')).write_bytes(glb)
    print(name,count,'triangles',len(glb),'GLB bytes')
    return dict(palette=materials,triangles=count,parts=packs)


if __name__=='__main__':
    wide=export(False)
    champion=export(True)
    text='// Generated by lk03_model.py. Positions int16 /13000, normals int8 /127, triangle indices uint16.\n'
    text+='export const wide='+json.dumps(wide)+',champion='+json.dumps(champion)+';\n'
    text+='export const {palette,triangles,parts}=wide;\n'
    (root/'web/drive_lk03_data.js').write_text(text,encoding='ascii')
