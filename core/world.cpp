// RoadLab simulation only. SI units, x right, s forward, yaw positive right.
// ABI structs use doubles exclusively to simplify ctypes interop.
#include <algorithm>
#include <cmath>
#include <cstdint>
#include <vector>
namespace {
constexpr double dt = .02, length = 4.5, width = 1.86;
constexpr int ticks = 1000;
using std::clamp;
struct Car { double x, s, v, yaw; };
struct Reading { double captured, ready, lateral, gap, closing; bool valid; };
struct Action { double tick, manual, steer, pedal; };
struct Intent {
    int64_t timestampNs, validUntilNs;
    double desiredCurvatureInvM, desiredAccelMps2;
    enum Source { human, baseline, stale } source;
    bool valid(int64_t now) const {
        return timestampNs <= now && now < validUntilNs &&
            std::isfinite(desiredAccelMps2) && std::isfinite(desiredCurvatureInvM);
    }
};
struct Frame {
    double x,s,v,yaw,curvature,accel,tx,ts,tv,tyaw,
           age,observedX,observedGap,source,contact,edge,nearest,ttc,cmdK,cmdA;
};
Car traffic(int scenario,double t,double start,double speed) {
    if(scenario==0){
        double u=clamp((t-start)/2.5,0.,1.);
        return {3.6*(1-u*u*(3-2*u)),length+42+speed*t,speed,
                std::atan2(-3.6*6*u*(1-u)/2.5,speed)};
    }
    if(scenario==1){
        const double v=speed+6, b=6, q=clamp(t-start,0.,(v-3)/b);
        return {0,length+47+v*t-b*q*(t-start-.5*q),v-b*q,0};
    }
    return {0,length+105,0,0};
}
// Perception is a delayed synthetic relative measurement, never the target's world pose.
Intent command(int tick, const Car& ego, const Reading* r, Action input) {
    int64_t now=tick*20000000LL;
    const double v=ego.v;
    double k=0,a=0;
    auto source=Intent::baseline;
    if(input.manual){
        k=input.steer*std::min(.12,5./(v*v+1));
        a=input.pedal>0?3:(input.pedal<0?-8:-.18);
        source=Intent::human;
    } else {
        double centre=clamp(std::round(ego.x/3.6),-1.,1.)*3.6;
        k=clamp((1.45*(centre-ego.x)-2.25*v*ego.yaw)/std::max(16.,v*v),-.11,.11);
        a=clamp(.8*(24-v),-3.,2.);
        if(!r || tick*dt-r->captured>=1.65){
            source=Intent::stale;
            a=tick<40?0:-2.5;
        } else if(std::abs(r->lateral)<2.15 && r->gap>-length){
            double predicted=r->gap-r->closing*(tick*dt-r->captured);
            double desired=3.5+1.25*v;
            a=std::min(a,.44*(predicted-desired)-1.4*r->closing);
        }
    }
    return {now,now+40000000,k,clamp(a,-8.,3.),source};
}
double slew(double from,double to,double rate){
    return from+clamp(to-from,-rate*dt,rate*dt);
}
}
using Step = int (*)(double,double,Car*);
// The camera gets poses for rasterisation only. It must explicitly provide a
// detection (1), no detection (0) or abort (<0). Never fill a miss from truth.
using Camera = int (*)(int,const Car*,const Car*,double*);
extern "C" __declspec(dllexport) int simulateCamera(int scenario, double start, double speed,
    const double* schedule,int count,const Action* inputs,int actions,Frame* frames,Step external,Camera camera) {
    Car ego{0,0,24,0};
    double k=0,a=0,nearest=1e6;
    int sample=0,delivered=0,index=0;
    std::vector<Reading> queue;
    queue.reserve(count);
    bool hit=false,edge=false;
    for(int i=0;i<=ticks;i++){
        double t=i*dt;
        Car target=traffic(scenario,t,start,speed);
        double dx=target.x-ego.x, ds=target.s-ego.s, gap=ds-length;
        double closing=ego.v*std::cos(ego.yaw)-target.v;
        while(sample<count && schedule[2*sample]<=t+1e-9){
            Reading obs{schedule[2*sample],schedule[2*sample+1],0,0,0,false};
            if(camera){
                double m[3]={};
                int result=camera(i,&ego,&target,m);
                if(result<0) return -3;
                if(result==1){
                    if(!std::isfinite(m[0])||!std::isfinite(m[1])||!std::isfinite(m[2])||m[1]<=0) return -4;
                    obs.lateral=m[0]; obs.gap=m[1]; obs.closing=m[2]; obs.valid=true;
                }
            } else {
                obs.lateral=dx; obs.gap=gap; obs.closing=closing; obs.valid=true;
            }
            queue.push_back(obs);
            ++sample;
        }
        while(delivered<sample && queue[delivered].ready<=t+1e-9) ++delivered;
        auto r=delivered && queue[delivered-1].valid?&queue[delivered-1]:nullptr;
        while(index+1<actions && inputs[index+1].tick<=i) ++index;
        auto cmd=command(i,ego,r,inputs[index]);
        if(!cmd.valid(i*20000000LL)) return -1;
        hit |= std::abs(ds)<length && std::abs(dx)<width;
        edge |= std::abs(ego.x)+width/2>=5.4;
        double ttc=-1;
        if(std::abs(dx)<width && ds>=0){
            nearest=std::min(nearest,std::max(0.,gap));
            if(closing>.05) ttc=std::max(0.,gap)/closing;
        }
        frames[i]={ego.x,ego.s,ego.v,ego.yaw,k,a,target.x,target.s,target.v,target.yaw,
                   r?t-r->captured:-1,r?r->lateral:0,r?r->gap:0,double(cmd.source),
                   double(hit),double(edge),nearest,ttc,cmd.desiredCurvatureInvM,cmd.desiredAccelMps2};
        if(hit || edge || i==ticks) return i+1;
        k=slew(k,cmd.desiredCurvatureInvM,.065);
        a=slew(a,cmd.desiredAccelMps2,14.);
        if(external){
            if(!external(k,a,&ego)) return -2;
            continue;
        }
        double next=clamp(ego.v+dt*a,0.,42.),distance=(next+ego.v)*.5*dt;
        double mid=ego.yaw+.5*distance*k;
        ego.s+=distance*std::cos(mid);
        ego.x+=distance*std::sin(mid);
        ego.yaw+=distance*k;
        ego.v=next;
    }
    return ticks+1;
}
extern "C" __declspec(dllexport) int simulate(int scenario, double start, double speed,
    const double* schedule,int count,const Action* inputs,int actions,Frame* frames,Step external) {
    return simulateCamera(scenario,start,speed,schedule,count,inputs,actions,frames,external,nullptr);
}
#include "lane.inc"
#include "joint.inc"

// One 20 ms planner step. The target point is supplied by the local path sampler.
// Use the same midpoint kinematics and rate limits as the RGB experiment.
extern "C" __declspec(dllexport) void planStep(double* state,double dx,double ds,double goalA){
    double &x=state[0], &s=state[1], &v=state[2], &yaw=state[3], &k=state[4], &a=state[5];
    double lateral=dx*std::cos(yaw)-ds*std::sin(yaw);
    double goalK=2*lateral/std::max(1.,dx*dx+ds*ds);
    k=slew(k,clamp(goalK,-.065,.065),.095);
    a=slew(a,clamp(goalA,-7.,2.4),10.);
    const double next=std::max(0.,v+dt*a),distance=dt*(v+next)*.5;
    double mid=yaw+.5*k*distance;
    x+=distance*std::sin(mid);
    s+=distance*std::cos(mid);
    yaw+=distance*k;
    v=next;
    if(!v && a<0)a=0;
}
