"""Local +X outboard, YZ wheel plane. One rotating mesh and one fixed brake."""
from math import sin, cos, pi
import numpy as np


def wheel(m):
    m.group = 'Rim'

    def lathe(material, path, n=64, offset=(0., 0.)):
        # Rings progress along +X on outer surfaces, towards the axis on fronts.
        a = np.arange(n) * (2*pi/n)
        rows = [[[x, offset[0]+r*c, offset[1]+r*s]
                 for c,s in zip(np.cos(a),np.sin(a))] for x,r in path]
        m.grid(material, rows, wrap=True)

    def local(a, r, t, x):
        return np.array([x,r*cos(a)-t*sin(a),r*sin(a)+t*cos(a)])

    # Rounded 245 section, four recessed channels and a stepped rim protector.
    path = [(-.098,.243),(-.113,.253),(-.121,.278),(-.120,.299),(-.114,.315),
            (-.103,.328),(-.091,.333),(-.078,.335)]
    for mid in (-.062,-.021,.021,.062):
        path.extend([(mid-.0045,.335),(mid-.003,.329),(mid+.003,.329),(mid+.0045,.335)])
    path.extend([(.078,.335),(.091,.333),(.103,.328),(.114,.315),(.118,.304),
                 (.122,.284),(.121,.266),(.117,.257),(.118,.251),(.110,.242)])
    lathe('Tyre',path,72)
    for x,r in [(.121,.265),(.122,.280),(.119,.301)]:
        lathe('Tyre',[(x-.001,r+.002),(x+.001,r),(x-.001,r-.001)],64)
    # Alternating banks of embossed sidewall mould marks.
    for k in range(4):
        for i in range(8):
            a=pi*.5*k+.016*i
            m.grid('Tyre',[[local(a+da,r,0,x) for da,x in
                    [(-.004,.1208),(0,.1224),(.004,.1208)]]
                    for r in (.286,.296)],[1,0,0])
    # Shoulder sipes follow the shoulder radius rather than floating on a cylinder.
    for i in range(66):
        a=2*pi*i/66
        for d in (-1,1):
            m.grid('Intake',[[local(a+d*da,r,t,d*x) for t in (-.0017,.0017)]
                    for x,r,da in [(.069,.33499,0),(.091,.3336,.016),(.103,.3286,.032),
                                   (.114,.3154,.049)]])
    lathe('Obsidian',[(-.111,.233),(-.111,.250),(.112,.250),(.122,.254),(.123,.245),
                     (.115,.236),(.092,.232),(-.090,.232),(-.110,.228)],72)
    lathe('Alloy',[(.122,.2535),(.1245,.2525),(.1245,.246),(.121,.244)],84)
    lathe('Titanium',[(.091,.232),(.090,.229),(.085,.228)],64)

    # Brushed disc with dark machined annuli, bell and heat slots.
    lathe('Rotor',[(.028,.087),(.028,.194),(.054,.194),(.058,.191),(.058,.098),
                   (.061,.092),(.061,.078)],68)
    for r in (.108,.183,.189):
        lathe('Titanium',[(.05835,r+.001),(.05835,r)],60)
    for i in range(22):
        a=2*pi*i/22
        for d in range(2):
            r=.120+.033*d
            m.grid('Titanium',[[local(a,r+dr,s+.25*dr+.016*d,.05855)
                              for s in (-.001,.001)] for dr in (0,.023)],[1,0,0])
    lathe('Obsidian',[(.031,.001),(.032,.098),(.060,.101),(.071,.094),(.074,.082),
                      (.092,.070),(.099,.053),(.098,.032),(.093,.001)],56)

    # Paired hewn facets meet at five V-shaped roots. The short oblique spurs
    # are separate cast ribs behind the machined face and stop before the hub.
    def blade(a,d,sections,shoulder):
        # Each station is (radial position, inner and outer tangential edges,
        # face depth). Two chamfers and a recessed black web carry the highlight.
        def rib(coords,mat,aim=None):
            rows=[]
            for r,lo,hi,x in sections:
                row=[local(a,r,d*(lo+(hi-lo)*side+extra),x-depth)
                     for side,extra,depth in coords]
                rows.append(row)
            m.grid(mat,rows,aim)
        rib([(0,0,0),(1,0,0)],'Alloy',[1,0,0])
        rib([(0,-shoulder,.021),(0,-shoulder,.005),(0,-.002,.002),(0,0,0)],
            'Obsidian',[0,d*sin(a),-d*cos(a)])
        rib([(1,0,0),(1,.002,.002),(1,shoulder,.010),(1,shoulder,.022)],
            'Obsidian',[0,-d*sin(a),d*cos(a)])
        rib([(0,-shoulder,.021),(1,shoulder,.022)],'Titanium',[-1,0,0])
        for r,lo,hi,x in (sections[0],sections[-1]):
            m.grid('Obsidian',[[local(a,r,d*t,x-h) for t in (lo-e,hi+e)]
                               for e,h in [(0,0),(shoulder,.021)]])

    for k in range(5):
        a=2*pi*k/5+.05
        for d in (-1,1):
            blade(a,d,[(.039,0,.007,.100),(.045,0,.010,.102),(.058,.001,.017,.107),
                       (.062,.009,.019,.110),(.107,.030,.043,.122),
                       (.121,.032,.051,.124),(.133,.032,.042,.1245),
                       (.146,.031,.041,.1245),(.241,.030,.040,.1245),
                       (.246,.030,.040,.1245)],.006)
            blade(a,d,[(.134,.050,.058,.113),(.139,.048,.060,.118),
                       (.146,.052,.064,.121),(.218,.092,.105,.124),
                       (.227,.097,.108,.124)],.005)
        # Five recessed tapered wheel-bolt pockets and titanium hex heads.
        _,y,z=local(a+pi/5,.052,0,0)
        lathe('Intake',[(.094,.016),(.103,.016),(.104,.014),(.103,.012),(.096,.010)],16,(y,z))
        lathe('Titanium',[(.096,.010),(.104,.010),(.108,.008),(.108,.0001)],6,(y,z))
        lathe('Obsidian',[(.1085,.004),(.1085,.0001)],6,(y,z))
    lathe('Titanium',[(.097,.035),(.105,.034),(.109,.031),(.109,.003)],48)
    lathe('Alloy',[(.108,.0325),(.110,.031),(.110,.0295)],48)
    lathe('Obsidian',[(.110,.030),(.111,.027),(.111,.0001)],40)

    # Tiny embossed hub lettering, dimensioned for the physical cap.
    # Coordinates in a 2x2 grid. Viewed from +X the right side is -Z.
    letters = [['020020'],['021122','1110'],['00022022'],['0002','220120'],
               ['22020020'],['0002222000']]
    for j,paths in enumerate(letters):
        for s in paths:
            pts=[np.array([.11165,.003*(int(s[i+1])-1),.020-j*.0074-int(s[i])*.0027])
                 for i in range(0,len(s),2)]
            for p,q in zip(pts,pts[1:]):
                v=q-p
                off=np.array([0,v[2],-v[1]])*(.00049/np.linalg.norm(v))
                m.grid('Alloy',[[p-off,p+off],[q-off,q+off]],[1,0,0])
    # Offset metal valve stem.
    _,y,z=local(.69,.216,0,0)
    lathe('Titanium',[(.093,.008),(.112,.008),(.114,.005)],10,(y,z))
    lathe('Intake',[(.112,.005),(.121,.005),(.121,.0001)],10,(y,z))

    m.group='Caliper'
    # Fixed curved four-piston casting wraps the rotor, set back behind the spokes.
    def casting(mat,sections,angle0,angle1,n):
        m.grid(mat,[[local(pi/2+a,r,0,x) for a in np.linspace(angle0,angle1,n)]
                    for x,r in sections])
    profile=[(.015,.148),(.015,.194),(.023,.204),(.035,.208),(.078,.208),
             (.088,.202),(.093,.187),(.093,.142),(.088,.131),(.074,.127),(.063,.130),
             (.062,.196),(.026,.196),(.026,.148),(.015,.148)]
    casting('Ceramic',profile,-.465,.465,18)
    for d in (-1,1):
        for loop in ((0,1,2,12,13),(2,3,4,5,11,12),(11,5,6,7,8,9,10)):
            pts=[local(pi/2+d*.465,profile[i][1],0,profile[i][0]) for i in loop]
            m.mesh('Ceramic',pts,[(0,j,j+1) for j in range(1,len(pts)-1)])
        casting('Ceramic',[(.092,.186),(.096,.177),(.096,.151),(.093,.144)],
                d*.30-.127,d*.30+.127,9)
    casting('Obsidian',[(.0937,.169),(.0937,.161)],-.15,.15,8)
    for t in (-.083,-.026,.031,.088):
        casting('Alloy',[(.094,.168),(.094,.162)],t,t+.024,2)
