// RGB lane following + car following. World geometry is absent from this API.
// Camera returns flags and [c0,c1,c2,lateral,gap,closing] in the capture frame.
// A flag of zero is missing lane evidence, not a clear road.
namespace {
struct JointSample {
    LaneView lane{};
    double lateral=0,gap=0,closing=0;
    bool lead=false;
};
double preview(const LaneView& l,double v){
    const double look=clamp(1.02*v,12.,18.);
    const double z=std::min(26.,look+l.dz-2.25);
    const double x=l.c[0]+z*(l.c[1]+z*l.c[2])-l.dx;
    const double forward=z+2.25-l.dz;
    const double cross=x*std::cos(l.turn)-forward*std::sin(l.turn);
    return clamp(2*cross/std::max(75.,x*x+forward*forward),-.029,.029);
}
}
using Observer=int (*)(int,const Car*);
extern "C" __declspec(dllexport) int runStudio(double cruise,const double* schedule,int count,
                                              Frame* frames,Camera sensor,int constantSpeed,Observer observe,double x0){
    Car ego{x0,0,cruise,0};
    double k=0,a=0;
    int sample=0,delivered=0,tracked=-1;
    std::vector<JointSample> queue(count);
    LaneView motion{};
    for(int i=0;i<=ticks;i++){
        double t=i*dt;
        if(observe && !observe(i,&ego))return -3;
        while(sample<count && schedule[2*sample]<=t+1e-9){
            auto& obs=queue[sample];
            obs.lane.at=schedule[2*sample];obs.lane.ready=schedule[2*sample+1];
            Car delta{motion.dx,motion.dz,ego.v,motion.turn};
            motion=LaneView{};
            double m[6]={};
            int flags=sensor(i,&ego,&delta,m);
            if(flags<0)return -3;
            for(double v:m)if(!std::isfinite(v))return -4;
            if(flags!=0 && flags!=1 && flags!=3)return -4;
            obs.lane.valid=(flags&1)!=0;
            std::copy_n(m,3,obs.lane.c);
            obs.lead=(flags&2)!=0;
            if(obs.lead && m[4]<=0)return -4;
            obs.lateral=m[3];obs.gap=m[4];obs.closing=m[5];
            sample++;
        }
        while(delivered<sample && queue[delivered].lane.ready<=t+1e-9){
            if(queue[delivered].lane.valid)tracked=delivered;
            delivered++;
        }
        const auto last=delivered?&queue[delivered-1]:nullptr;
        const auto lane=tracked>=0?&queue[tracked].lane:nullptr;
        const bool fresh=lane && t-lane->at<1.35;
        const bool good=fresh && last->lane.valid;
        const bool follow=good && last->lead;
        const double goalK=fresh?preview(*lane,ego.v):0;
        double goalA=clamp(.72*(cruise-ego.v),-3.,1.7);
        if(!good)goalA=(delivered||t>.65)?-2.8:0;
        if(follow){
            double predicted=last->gap-last->closing*(t-last->lane.at);
            double desired=3.5+1.12*ego.v;
            goalA=std::min(goalA,.34*(predicted-desired)-1.14*last->closing);
        }
        goalA=constantSpeed?0:clamp(goalA,-7.,1.7);
        if(ego.v==0 && goalA<0)goalA=0;
        frames[i]={ego.x,ego.s,ego.v,ego.yaw,k,a,0,0,0,0,
            last&&last->lead?t-last->lane.at:-1,last?last->lateral:0,last?last->gap:0,
            good?1.:2.,0,0,1e6,-1,goalK,goalA};
        k=slew(k,goalK,.095);
        a=slew(a,goalA,10.);
        double next=std::max(0.,ego.v+dt*a),ds=(ego.v+next)*dt*.5,da=ds*k;
        for(int j=tracked<0?delivered:tracked;j<sample;j++)queue[j].lane.advance(ds,da);
        motion.advance(ds,da);
        ego.x+=ds*std::sin(ego.yaw+.5*da);
        ego.s+=ds*std::cos(ego.yaw+.5*da);
        ego.yaw+=da;ego.v=next;
    }
    return ticks+1;
}
extern "C" __declspec(dllexport) int runJoint(double cruise,const double* schedule,int count,
                                              Frame* frames,Camera sensor,int constantSpeed){
    return runStudio(cruise,schedule,count,frames,sensor,constantSpeed,nullptr,0);
}
