"""Create three route covers from the same offline renderer as the film."""
from base64 import b64decode
from playwright.sync_api import sync_playwright
from soundscape_video import ROOT, ORIGIN, route

SCENE="""async ()=> {
 const {makeNet}=await import('/drive_net.js'),{RoadTrip}=await import('/drive_sim.js');
 const {selectChassis}=await import('/drive_dynamics.js'),{createView}=await import('/drive_view.js');
 selectChassis('2025');
 const canvas=document.getElementById('stage'),net=makeNet(),e=net.express;
 canvas.style.cssText='width:1440px;height:810px';
 const view=createView(canvas,net),trip=new RoadTrip(net,23,'loop');
 view.traffic.reset(0);trip.paint=6;
 const covers={};
 for(const [name,s,r,mood] of [['cove',e.portals[0][0]+12,6.1,'rain'],
   ['span',e.bridge-210,6.1,'sunset'],['ridge',3440,1.85,'sunset']]){
  view.weather(mood);view.camera('chase');
  const {x,y,z,grade,yaw}=e.at(s,r);
  Object.assign(trip.car,{x,y,z,grade,yaw,roadR:r,roadS:s,dir:1,v:21});
  trip.weather=mood;trip.wet=mood==='rain';
  view.draw(trip,0,false,false);
  covers[name]=canvas.toDataURL('image/jpeg',.88).split(',')[1];
 }
 return covers;
}"""

if __name__=='__main__':
    with sync_playwright() as pw:
        b=pw.chromium.launch(channel='chrome',args=['--mute-audio'])
        p=b.new_page(viewport=dict(width=1440,height=810))
        p.route('**/*',route)
        p.goto(ORIGIN)
        for name,data in p.evaluate(SCENE).items():
            out=ROOT/'web'/'trips'/(name+'.jpg')
            out.write_bytes(b64decode(data))
            print(out.name,out.stat().st_size)
        b.close()

