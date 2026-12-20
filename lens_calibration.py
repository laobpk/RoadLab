"""Estimate one fisheye mount from a rendered target image and an approximate pose."""
import base64,math,struct
from engine import num

FIELDS=('right','forward','height','yaw','pitch','roll')
LOW=(-2,-3,.4,-225,-10,-25)
HIGH=(2,3,2,225,70,25)

def project(points,pose,angle,k):
    import numpy as np
    x,s,h,yaw,pitch,roll=pose
    yaw,pitch,roll=np.radians([yaw,pitch,roll])
    u=(points[:,0]-x)*math.cos(yaw)-(points[:,1]-s)*math.sin(yaw)
    a=(points[:,0]-x)*math.sin(yaw)+(points[:,1]-s)*math.cos(yaw)
    z=a*math.cos(pitch)+h*math.sin(pitch)
    v=h*math.cos(pitch)-a*math.sin(pitch)
    length=np.hypot(u,v)
    theta=np.arctan2(length,z)/math.radians(angle/2)
    scale=250*theta*(1+k*theta**2)/((1+k)*np.maximum(length,1e-9))
    return np.column_stack([256+scale*(u*math.cos(roll)+v*math.sin(roll)),
                            256+scale*(v*math.cos(roll)-u*math.sin(roll))])

def find_dots(image):
    import cv2 as cv,numpy as np
    b,g,r=cv.split(image.astype('float32'))
    mask=((r>110)&(b>95)&(g<.63*r)&(g<.66*b)&(r>.8*b)).astype('uint8')
    _,_,stats,centres=cv.connectedComponentsWithStats(mask)
    return np.asarray([c+.5 for c,st in zip(centres[1:],stats[1:])
                       if 4<=st[4]<=3500 and np.linalg.norm(c-256)<244]).reshape(-1,2)

def estimate(pts,dots,lens):
    import numpy as np
    from scipy.optimize import linear_sum_assignment,least_squares
    from scipy.spatial.distance import cdist
    p=np.array([num(lens[k],lo,hi) for k,lo,hi in zip(FIELDS,LOW,HIGH)],float)
    initial=p.copy()
    k=num(lens['k'],-.22,.25);angle=num(lens['fov'],180,200)
    if len(dots)<9:raise ValueError('可用靶点不足，请让相机朝向标定场地面')
    for tol in (32,18,9,5,3,2):
        guess=project(pts,p,angle,k)
        distance=cdist(guess,dots)
        ii,jj=linear_sum_assignment(np.minimum(distance,tol+1))
        keep=distance[ii,jj]<tol
        ii,jj=ii[keep],jj[keep]
        if len(ii)<9:raise ValueError('匹配不足，先将校正参数调至接近实际安装位置')
        def residual(a):
            return (project(pts[ii],a,angle,k)-dots[jj]).ravel()
        fit=least_squares(residual,p,bounds=(LOW,HIGH),loss='soft_l1',f_scale=max(.4,tol*.12),max_nfev=60)
        p=fit.x
    def rms(q):
        return float(np.sqrt(np.mean(np.sum(residual(q).reshape(-1,2)**2,axis=1))))
    if rms(p)>1.5 or np.linalg.matrix_rank(fit.jac)<6:raise ValueError('靶点拟合不稳定，未更新参数')
    return dict(mount=dict(zip(FIELDS,p.tolist())),count=len(ii),before=rms(initial),after=rms(p),dots=dots[jj].tolist())

def solve(payload):
    import numpy as np,cv2 as cv
    raw=base64.b64decode(payload['image'],validate=True)
    if len(raw)<33 or raw[:16]!=b'\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR' or struct.unpack('>II',raw[16:24])!=(512,512):
        raise ValueError('需要 512 × 512 鱼眼 PNG')
    img=cv.imdecode(np.frombuffer(raw,np.uint8),cv.IMREAD_COLOR)
    points=payload['points']
    if img is None or not isinstance(points,list) or not 9<=len(points)<=128:raise ValueError('无效标定输入')
    pts=np.array([[num(x,-8,8),num(s,-8,8)] for x,s in points],float)
    return estimate(pts,find_dots(img),payload['lens'])
