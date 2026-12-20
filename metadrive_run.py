"""Run the same RoadLab controller against MetaDrive's headless Bullet ego vehicle."""
import ctypes as C
import json, math, traceback
from engine import simulate,report,ROOT,D,P,PROFILES
from metadrive import MetaDriveEnv
from metadrive.engine.base_engine import BaseEngine

# Headless 0.4.3 vehicle physics needs no textures, meshes or render pipeline downloads.
BaseEngine.try_pull_asset=staticmethod(lambda:None)

def drive(env,cfg):
    env.reset(seed=0)
    car=env.agent
    x0,y0=car.position
    car.set_velocity([1,0],24)
    @C.CFUNCTYPE(C.c_int,D,D,P)
    def step(k,a,out):
        try:
            steering=-math.degrees(math.atan(k*2.7))/car.max_steering
            throttle=max(-1.,min(1.,a/(4.0 if a>0 else 9.0)))
            _,_,done,truncated,_=env.step([steering,throttle])
            if done or truncated: raise RuntimeError('MetaDrive ended early')
            x,y=car.position
            out[0],out[1],out[2],out[3]=y0-y,x-x0,car.speed,-car.heading_theta
            return 1
        except BaseException:
            traceback.print_exc()
            return 0
    frames=simulate(cfg,step)
    for prev,current in zip(frames,frames[1:]):
        current[5]=(current[2]-prev[2])/.02
    return frames

if __name__=='__main__':
    env=MetaDriveEnv(dict(use_render=False,traffic_density=0,decision_repeat=1,
                 physics_world_step_size=.02,map_config=dict(type="block_sequence",config="S"*12,lane_width=3.6,lane_num=3),
                 vehicle_config=dict(enable_reverse=False),num_scenarios=1))
    results=[]
    try:
        for scene in ('cut','brake','park'):
            for profile in ('ideal','flip','gap'):
                if profile in PROFILES and not PROFILES[profile].exists(): continue
                cfg=dict(scene=scene,profile=profile)
                frames=drive(env,cfg)
                result=dict(**cfg,native=report(simulate(cfg)),metadrive=report(frames))
                print(result,flush=True)
                results.append(dict(**result,frames=frames))
    finally:
        env.close()
    dest=ROOT/'build/metadrive.json'
    temp=dest.with_suffix('.tmp')
    temp.write_text(json.dumps(results,allow_nan=False))
    temp.replace(dest)

