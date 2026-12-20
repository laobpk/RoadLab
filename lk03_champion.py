"""Exterior parts of the 2025 2.0TD Champion with the sport package.
All sections share the sedan's local axes. The common body is trimmed to the
two measured overhangs at export. See Garage.md for photo references.
"""
from math import sin,cos,pi
import numpy as np


def front(m,d,fr,panel,trim):
    # Thin upper air slot, corner lamps and the deep, transverse centre grille.
    for u in np.linspace(.006,.536,38):
        trim(fr,'Titanium',[(u,.597),(u+.006,.652)],.015,.0018,1)
    trim(fr,'Obsidian',[(0,.671),(.35,.676),(.59,.679)],.018,.006)
    trim(fr,'Obsidian',[(0,.59),(.503,.59),(.767,.597),(.934,.608)],.014,.008)
    panel(fr,'Intake',[(0,.522),(.371,.523),(.538,.522),(.6,.506)],
          [(0,.214),(.371,.218),(.548,.222),(.655,.232)],.015,8,10)
    for i,y in enumerate([.242,.294,.346,.394,.447,.498]):
        trim(fr,'Obsidian',[(0,y),(.39,y+.001),(.598-.006*i,y+.004)],.023,.014,8)
        trim(fr,'Titanium',[(.282,y+.008),(.398,y+.009),(.589-.006*i,y+.011)],.032,.002,7)
    for u in [.127,.29,.475,.57]:
        trim(fr,'Obsidian',[(u,.231),(u,.505)],.022,.006)
    # The oblique orange blade separates the two intakes. The black outer
    # louvres terminate in three narrow horizontal fins, visible in side view.
    panel(fr,'Obsidian',[(.555,.521),(.598,.508),(.653,.464),(.708,.414)],
          [(.558,.208),(.675,.204),(.81,.205),(.941,.217)],.018,9,8)
    panel(fr,'Intake',[(.553,.51),(.568,.507),(.592,.498)],
          [(.574,.253),(.691,.24),(.792,.244)],.026,7,6)
    trim(fr,'Obsidian',[(.57,.516),(.597,.482),(.618,.276),(.662,.233)],.033,.01)
    panel(fr,'Carbon',[(.769,.596),(.861,.599),(.924,.608),(.949,.584)],
          [(.877,.378),(.951,.231),(.971,.235),(.991,.241)],.012,8,8)
    trim(fr,'Obsidian',[(.918,.61),(.947,.598),(.96,.535),(.988,.252),(.953,.217),(.693,.198),(.509,.2),(0,.195)],.021,.012)
    for j in range(3):
        y=.565-.107*j
        u=.723+.067*j
        panel(fr,'Obsidian',[(u,y),(.883,y+.002),(.956+.012*j,y+.003)],
              [(u+.017,y-.018),(.89,y-.018),(.964+.01*j,y-.021)],.026,5)
        trim(fr,'Titanium',[(u+.008,y),(.91,y+.004)],.029,.0021)
    panel(fr,'Glacier',[(0,.207),(.46,.211),(.76,.214),(.989,.229)],
                       [(0,.173),(.48,.174),(.78,.183),(.994,.193)],.024,8)
    panel(fr,'Obsidian',[(0,.176),(.46,.176),(.769,.185),(.997,.197)],
                        [(0,.149),(.48,.151),(.789,.153),(.997,.167)],.032,8)
    trim(fr,'Titanium',[(0,.155),(.638,.159),(.991,.172)],.037,.003)


def rear(m,d,ba,panel,trim):
    # Smooth boot above the orange bumper, swept reflectors and corner gills.
    panel(ba,'Obsidian',[(0,.583),(.556,.586),(.675,.57),(.83,.367),(.959,.337)],
          [(0,.174),(.511,.187),(.684,.172),(.863,.194),(.995,.235)],.018,9,10)
    panel(ba,'Intake',[(.289,.557),(.513,.56),(.629,.548),(.738,.404)],
          [(.341,.386),(.548,.38),(.666,.379),(.806,.373)],.025,8)
    trim(ba,'Titanium',[(0,.582),(.594,.59),(.665,.569),(.822,.377)],.022,.006)
    trim(ba,'Obsidian',[(.287,.562),(.307,.41),(.349,.361),(.568,.354),(.833,.367)],.032,.009)
    panel(ba,'Lens',[(.344,.546),(.533,.546),(.651,.528)],
          [(.361,.514),(.538,.516),(.67,.504)],.031,7)
    trim(ba,'Tail',[(.359,.534),(.547,.532),(.639,.522)],.035,.006)
    panel(ba,'Obsidian',[(.932,.644),(.951,.645),(.985,.602)],
                        [(.889,.267),(.971,.253),(.992,.28)],.018)
    for j in range(3):
        y=.574-j*.073
        trim(ba,'Obsidian',[(.812+.019*j,y-.014),(.939,y+.002),(.977,y+.004)],.029,.011)
    for u in [.302,.576]:
        m.box('Obsidian',ba(u,.245,.004),[.016,.154,.084],-.31)
    if d==1:
        m.box('Obsidian',ba(0,.242,.002),[.023,.164,.066],-.19)
        m.box('Alloy',ba(0,.254,.037),[.009,.108,.005],-.19)
    m.grid('Obsidian',[[ba(u,.334,.01),ba(u,.189,.023),ba(u,.172,-.031),ba(u,.196,-.201)] for u in np.linspace(.53,.951,27)],[0,0,1])
    def pipe(t,z,r):
        return [d*(.744+.087*r*cos(t)),.256+.055*r*sin(t),2.122+z-.044*r*cos(t)]
    for mat,section in [('Titanium',[(-.108,1.12),(.071,1.058),(.079,1.012)]),
                        ('Alloy',[(.079,1.012),(.08,.935),(.075,.899)]),
                        ('Intake',[(.075,.899),(.036,.84),(.034,.001)])]:
        m.grid(mat,[[pipe(t,z,r) for t in np.arange(36)*pi/18] for z,r in section],wrap=True)


def wing(m):
    # Broad, low 03+ style carbon bridge. Its outer shoes clasp the corners
    # of the boot. There are no freestanding uprights or separate lip.
    # The scalloped trailing edge is higher and thicker at the two shoulders.
    span=.827
    def foil(u,t,v):
        a=abs(u)
        notch=np.clip((a-.48)/.14,0,1)
        notch=notch*notch*(3-2*notch)
        trailing=2.318-.103*a*a-.116*a**6+.023*notch
        chord=.155+.023*notch+.059*a**8
        height=1.147-.008*a*a+.011*notch-.012*a**8+.016*t
        return [span*u,height+v,trailing-(1-t)*chord]
    section=[(0,-.015),(.02,-.008),(.08,-.003),(.26,0),(.76,.002),(.976,.004),
             (1,.002),(.999,-.011),(.94,-.019),(.27,-.034),(.09,-.032),(.016,-.024)]
    m.grid('Carbon',[[foil(u,t,v) for t,v in section] for u in np.linspace(-1,1,107)],wrap=True)
    for d in (-1,1):
        m.mesh('Carbon',[foil(d,t,v) for t,v in section],[[0,i,i+1] for i in range(1,len(section)-1)],[d,0,0])
        # The wing ends turn forward and blend into a wide, load-bearing
        # wedge. A hollow gap is left above the centre of the boot.
        profile=[(1.74,1.115,.828,.003),(1.798,1.127,.842,.041),(1.9,1.138,.847,.079),
                 (2.019,1.151,.849,.123),(2.107,1.157,.843,.122),(2.129,1.156,.834,.107)]
        def shoe(z,h,x,r):
            return [[d*(x+dx),h-q*r,z-zd*r] for dx,q,zd in
                    [(-.038,.0,0),(-.004,.0,0),(.002,.042,.002),(.005,.88,.18),
                     (0,.995,.26),(-.026,1,.26),(-.051,.77,.16),(-.049,.13,.017)]]
        rows=[shoe(*v) for v in profile]
        m.grid('Carbon',rows,wrap=True)
        for row in (rows[0],rows[-1]):
            m.mesh('Carbon',row,[[0,i,i+1] for i in range(1,len(row)-1)])
        # Low moulded roots and rubber gaskets lie on the deck.
        for material,dh in [('Intake',-.008),('Carbon',0)]:
            m.grid(material,[[[d*x,h+dh,z] for x,h in
                    [(.66,.998),(.675,1.049),(.756,1.119),(.814,1.132),(.811,1.022),(.74,.995)]]
                    for z in [1.911,2.014,2.065]],wrap=True)
        m.strip('Alloy',[[d*.851,1.066,1.97],[d*.85,1.065,2.033]],.002,6)

