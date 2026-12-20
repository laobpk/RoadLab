"""2025 Champion 19-inch wheel. +X outboard, Y up, -Z forward; units metres.

Original parametric geometry using the orange 2.0TD's visible spoke layout.
References: https://www.sohu.com/a/815375159_121387954
            https://www.12365auto.com/xcdg/20240930/535250.shtml
Mount separately at x=±0.7985 m. Brake appearance is an approximation.
"""
from math import sin, cos, pi
import numpy as np


def wheel(m):
    m.group = 'Rim'
    radius = (19 * 25.4 / 2 + 245 * .35) / 1000
    seat = 19 * .0254 / 2
    front = [1., 0., 0.]

    def pt(angle, r, shift, x):
        return np.array([x, cos(angle)*r-sin(angle)*shift, sin(angle)*r+cos(angle)*shift])

    def spin(material, section, n=60, center=(0, 0)):
        a = np.arange(n) * (2*pi/n)
        rows = [[[x, center[0]+r*c, center[1]+r*s]
                 for c,s in zip(np.cos(a),np.sin(a))] for x,r in section]
        m.grid(material, rows, wrap=True)

    # 245/35 R19 moulded shoulders, four recessed rain channels and bead protector.
    bead = [(-.099,seat),(-.114,.254),(-.1225,.277),(-.120,.297),(-.114,.310),
            (-.105,.320),(-.092,.325),(-.080,radius)]
    path = list(bead)
    for g in (-.066,-.021,.021,.066):
        path.extend([(g-.0045,radius),(g-.003,radius-.006),
                     (g+.003,radius-.006),(g+.0045,radius)])
    path.extend([(-x,r) for x,r in bead[::-1]])
    spin('Tyre',path,72)
    for x,r in ((.117,.260),(.1215,.280),(.1195,.297)):
        spin('Tyre',[(x-.001,r+.0014),(x+.001,r),(x-.001,r-.0014)],66)
    for k in range(64):
        a = k*2*pi/64
        for d in (-1,1):
            m.grid('Intake',[[pt(a+d*da,r,s,d*x) for s in (-.00155,.00155)]
                   for x,r,da in [(.080,.32702,0),(.092,.3255,.018),
                                  (.105,.3206,.028),(.114,.3106,.036)]])
        if k % 16 < 5:
            for i in range(3):
                m.grid('Tyre',[[pt(a+da+i*.025,r,0,x) for da,x in
                        [(-.005,.1209),(0,.12245),(.005,.1209)]]
                        for r in (.286,.295)],front)

    # Continuous diamond-cut rim; dark stepped barrel visible through the spokes.
    spin('Obsidian',[(-.112,.235),(-.112,.247),(-.106,.249),(.111,.249),(.117,.2515),
                     (.118,.242),(.099,.234),(-.087,.232),(-.111,.235)],72)
    spin('Alloy',[(.116,.252),(.120,.251),(.120,.245),(.117,.244)],80)
    spin('Titanium',[(.101,.235),(.099,.232),(.094,.231)],60)

    # Plain steel disc and bell, with concentric wear lines.
    spin('Rotor',[(.028,.079),(.028,.171),(.033,.174),(.054,.174),(.057,.171),
                  (.057,.095),(.061,.091),(.065,.084)],64)
    for r in (.100,.162,.169):
        spin('Titanium',[(.0573,r+.0012),(.0573,r)],60)
    spin('Obsidian',[(.034,.001),(.034,.095),(.059,.093),(.074,.084),(.088,.070),
                     (.093,.060),(.094,.034),(.097,.001)],52)

    def beam(a, d, stations, bright, heel):
        # Each row follows the wheel radius and carries inner and outer
        # tangential offsets. The machined face rises from a deep hub.
        def ribbon(mat, section, aim):
            m.grid(mat,[[pt(a,r,d*(inner+(outer-inner)*u+side),x-inset)
                         for u,side,inset in section] for r,inner,outer,x in stations],aim)
        ribbon(bright,[(0,0,0),(1,0,0)],front)
        ribbon('Obsidian',[(0,-heel,.024),(0,-heel,.007),(0,-.002,.001),(0,0,0)],
               [0,d*sin(a),-d*cos(a)])
        ribbon('Obsidian',[(1,0,0),(1,.002,.001),(1,heel,.007),(1,heel,.024)],
               [0,-d*sin(a),d*cos(a)])
        ribbon('Titanium',[(0,-heel,.024),(1,heel,.024)],[-1,0,0])
        for r,inner,outer,x in (stations[0],stations[-1]):
            m.grid('Obsidian',[[pt(a,r,d*s,x-inset) for s in (inner-e,outer+e)]
                                for e,inset in ((0,0),(heel,.024))])

    # Five slim, continuous silver wishbones. In each gap two finer graphite
    # ribs terminate where the leading arms bend, not at the cap as on a star.
    for k in range(5):
        a=pi+k*(2*pi/5)
        for d in (-1,1):
            beam(a,d,[(.043,0,.005,.095),(.046,0,.011,.098),
                      (.052,0,.015,.101),(.055,.006,.016,.103),
                      (.062,.010,.018,.106),(.098,.023,.0305,.115),
                      (.111,.025,.032,.118),(.169,.026,.033,.120),
                      (.244,.027,.034,.120),(.247,.027,.034,.120)],'Alloy',.005)
            # Straight inner edge, dark narrow machined crest and a low root.
            beam(a,d,[(.083,.019,.027,.097),(.101,.029,.036,.105),
                      (.143,.055,.059,.112),(.186,.083,.087,.116),
                      (.220,.106,.110,.119),(.224,.109,.112,.119)],'Titanium',.004)
        _,y,z=pt(a+pi/5,.053,0,0)
        spin('Intake',[(.089,.0165),(.095,.016),(.097,.014),(.092,.0115)],14,(y,z))
        spin('Rotor',[(.093,.0105),(.100,.0105),(.102,.009)],6,(y,z))
        spin('Alloy',[(.102,.009),(.103,.007),(.103,.004)],6,(y,z))
        spin('Titanium',[(.1028,.004),(.1028,0)],6,(y,z))

    # Hub cap with machined lip and raised LYNKCO monogram.
    spin('Titanium',[(.093,.034),(.099,.033),(.102,.031),(.102,.002)],40)
    spin('Rotor',[(.101,.032),(.103,.031),(.103,.030)],40)
    spin('Obsidian',[(.103,.030),(.104,.027),(.104,.001)],40)
    letters=[['020020'],['021122','1110'],['00022022'],['0002','220120'],
             ['22020020'],['0002222000']]
    for j,paths in enumerate(letters):
        for s in paths:
            pts=[np.array([.10465,.0029*(int(s[i+1])-1),.021-j*.0073-int(s[i])*.00275])
                 for i in range(0,len(s),2)]
            for p,q in zip(pts,pts[1:]):
                v=q-p
                off=np.array([0,v[2],-v[1]])*(.00048/np.linalg.norm(v))
                m.grid('Alloy',[[p-off,p+off],[q-off,q+off]],front)
    _,y,z=pt(pi*.2,.222,0,0)
    spin('Titanium',[(.088,.008),(.108,.008),(.110,.005)],10,(y,z))
    spin('Intake',[(.108,.005),(.116,.005),(.116,.0001)],10,(y,z))

    # Fixed satin-grey casting. Keep separate from the rotating disc and rim.
    m.group='Caliper'
    def arc(mat,profile,start,end,n):
        m.grid(mat,[[pt(pi/2+a,r,0,x) for a in np.linspace(start,end,n)] for x,r in profile])

    profile=[(.015,.137),(.015,.175),(.023,.182),(.037,.186),(.068,.186),
             (.077,.180),(.082,.170),(.082,.127),(.077,.120),(.070,.114),
             (.062,.118),(.060,.177),(.026,.177),(.026,.137),(.015,.137)]
    arc('Rotor',profile,-.40,.40,16)
    for d in (-1,1):
        for loop in ((0,1,2,12,13),(2,3,4,5,11,12),(11,5,6,7,8,9,10)):
            pts=[pt(pi/2+d*.4,profile[i][1],0,profile[i][0]) for i in loop]
            m.mesh('Rotor',pts,[(0,j,j+1) for j in range(1,len(pts)-1)])
        arc('Rotor',[(.081,.169),(.086,.162),(.086,.133),(.082,.126)],
            d*.251-.104,d*.251+.104,8)
        arc('Titanium',[(.083,.153),(.083,.138)],d*.32-.038,d*.32+.038,4)
    arc('Titanium',[(.0826,.158),(.0826,.134)],-.12,.12,6)
    arc('Alloy',[(.084,.156),(.084,.151)],-.14,.14,7)
