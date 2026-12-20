"""Exercise image-based steering with real WebGL camera pixels, no annotated training frames."""
from playwright.sync_api import sync_playwright
from engine import ROOT
from server import URL
import json


def run():
    with sync_playwright() as pw:
        b=pw.chromium.launch(channel='msedge',args=['--enable-unsafe-swiftshader'])
        p=b.new_page(viewport=dict(width=880,height=520))
        p.goto(URL+'/rig.json')
        p.evaluate("""async ()=>{
          const {makeNet,axes}=await import('/drive_net.js'),{RoadTrip}=await import('/drive_sim.js');
          const {createView}=await import('/drive_view.js'),{lanesFromPixels}=await import('/drive_lanes.js');
          document.body.innerHTML='<canvas id="screen" style="width:720px;height:405px"></canvas>';
          const net=makeNet(),view=createView(document.getElementById('screen'),net);
          view.weather('day');
          const t=new RoadTrip(net,23,'mountain');
          const state={frames:0,locked:0,active:0,eligible:0,correctSign:0,bends:0,blocked:0,
                       rejected:0,maxDeviation:0,maxOpticalDeviation:0};
          window.batch=(n)=>{
            for(let j=0;j<n&&!t.arrived;j++){
              const img=view.draw(t,.1,true,false);
              const ctx=img.getContext('2d');
              const blind=t.time>40&&t.time<47;
              if(blind){ctx.fillStyle='#081525';ctx.fillRect(320,98,320,150)}
              const frame=ctx.getImageData(0,0,640,360);
              const lanes={...lanesFromPixels(frame.data,t.car.v),time:t.time};
              state.frames++;
              if(blind){state.blocked++;if(lanes.confidence<.64)state.rejected++}
              const eligible=t.car.roadS>145&&!blind&&t.car.v>3;
              if(eligible){
               state.eligible++;
               if(lanes.confidence>=.64)state.locked++;
               const k=t.route.points[t.i].curve;
               if(Math.abs(k)>.005&&lanes.confidence>=.64) {
                state.bends++;if(lanes.steer*k>0)state.correctSign++;
               }
              }
              for(let i=0;i<6;i++){
               view.traffic.update(1/60,t.time,t.car);t.tick(1/60,view.traffic.actors,{lanes});
               const dev=Math.abs(axes(t.route.points[t.i],t.car).r);
               state.maxDeviation=Math.max(state.maxDeviation,dev);
               if(t.optical)state.maxOpticalDeviation=Math.max(state.maxOpticalDeviation,dev);
              }
              if(t.optical&&eligible)state.active++;
            }
            return {...state,contacts:t.contacts,seconds:t.time,meters:t.meters,arrived:t.arrived};
          }
        }""")
        for _ in range(29):
            data=p.evaluate('batch(100)')
            if data['arrived']:break
        print(data,flush=True)
        (ROOT/'build/drive-lane-steering.json').write_text(json.dumps(data,indent=2),encoding='utf8')
        assert data['arrived'] and not data['contacts']
        assert data['maxDeviation']<.45
        assert data['blocked']>50 and data['rejected']==data['blocked']
        assert data['active']>data['eligible']*.7
        assert data['bends']>200 and data['correctSign']>data['bends']*.90
        b.close()


if __name__=='__main__':
    run()

