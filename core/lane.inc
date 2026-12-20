// Lane experiment. The steering law sees only a local fit and motion since
// capture, never the road description, absolute position or global heading.
namespace {
struct LaneView {
    double at,ready,c[3],dx=0,dz=0,turn=0;
    bool valid=false;
    void advance(double distance,double rotation) {
        dx+=distance*std::sin(turn+.5*rotation);
        dz+=distance*std::cos(turn+.5*rotation);
        turn+=rotation;
    }
    double pursue() const {
        const double look=18.;
        // Camera is 2.25 m ahead of the car centre. Fit x(z) in camera frame.
        const double z=std::min(26.,look+dz-2.25);
        const double x=c[0]+z*(c[1]+z*c[2])-dx;
        const double forward=z+2.25-dz;
        const double cross=x*std::cos(turn)-forward*std::sin(turn);
        return clamp(2*cross/std::max(64.,x*x+forward*forward),-.016,.016);
    }
};
}
extern "C" __declspec(dllexport) int runLanes(double speed,const double* schedule,int count,
                                               Frame* frames,Camera camera) {
    Car ego{0,0,speed,0},empty{};
    double k=0;
    int sample=0,delivered=0;
    std::vector<LaneView> queue(count);
    for(int i=0;i<=ticks;i++){
        const double t=i*dt;
        while(sample<count && schedule[2*sample]<=t+1e-9){
            auto& obs=queue[sample];
            obs.at=schedule[2*sample];obs.ready=schedule[2*sample+1];
            int result=camera(i,&ego,&empty,obs.c);
            if(result<0)return -3;
            obs.valid=result==1;
            for(double value:obs.c)if(!std::isfinite(value))return -4;
            sample++;
        }
        while(delivered<sample && queue[delivered].ready<=t+1e-9)delivered++;
        const auto r=delivered?&queue[delivered-1]:nullptr;
        bool usable=r && r->valid && t-r->at<.95;
        double desired=usable?r->pursue():0;
        frames[i]={ego.x,ego.s,speed,ego.yaw,k,0,0,0,0,0,
                   -1,0,0,usable?1.:2.,0,0,1e6,-1,desired,0};
        k=slew(k,desired,.035);
        double ds=speed*dt,da=ds*k;
        for(int j=std::max(0,delivered-1);j<sample;j++)queue[j].advance(ds,da);
        ego.x+=ds*std::sin(ego.yaw+.5*da);
        ego.s+=ds*std::cos(ego.yaw+.5*da);
        ego.yaw+=da;
    }
    return ticks+1;
}
