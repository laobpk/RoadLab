"""Live calibration test and diagnostics. Requires RoadLab and local Edge."""
from playwright.sync_api import sync_playwright
from server import URL,ROOT
import json,sys
def run():
    with sync_playwright() as p:
        browser=p.chromium.launch(channel='msedge',args=['--enable-unsafe-swiftshader'])
        page=browser.new_page(viewport=dict(width=1512,height=1040))
        page.set_default_timeout(15000)
        errors=[]
        page.on('pageerror',lambda e:errors.append(str(e)))
        page.on('console',lambda m:errors.append(m.text[:300]) if m.type=='error' else None)
        page.goto(URL+'/lens.html')
        page.wait_for_selector('#stitch[data-render]')
        def wait():
            page.wait_for_selector('#infer:enabled')
            assert page.is_hidden('#error'),page.inner_text('#error')
        def m():
            wait()
            return json.loads(page.get_attribute('#metrics','data-values'))
        def click(sel):
            page.click(sel)
            wait()
        def shot(name):
            page.screenshot(path=ROOT/'build'/(name+'.png'),full_page=True)
        assert m()['position']<1e-8
        shot('lens')
        click('#source')
        assert page.is_checked('#source')
        click('#source')
        error=page.evaluate("""async ()=>{
            const {project,ground}=await import('/optics.js');
            let error=0;
            for(let fov of [180,190,200])for(let k of [-.22,0,.25]){
              const c={yaw:13,pitch:22,roll:-7,right:.2,forward:2,height:.8,k,fov};
              for(let x=-4;x<=4;x+=.5)for(let s=1;s<=7;s+=.5){
                const p=project(c,x,s);if(!p)continue;
                const q=ground(c,...p);error=Math.max(error,Math.hypot(x-q[0],s-q[1]));
              }
            }
            return error;
        }""")
        assert error<1e-6,error
        stats=[]
        for i in range(4):
            click('#channels button:nth-child('+str(i+1)+')')
            click('#offset')
            before=m()
            assert before['pixels']>1
            if i==0:shot('lens-offset')
            with page.expect_response('**/lens/solve') as resp:page.click('#solve')
            answer=resp.value.json()
            print(i,answer if not isinstance(answer,dict) else {k:v for k,v in answer.items() if k!='dots'},flush=True)
            page.wait_for_selector('#solve:enabled')
            wait()
            after=m()
            print(before['seam'],after['seam'])
            stats.append(dict(before=before,after=after,fit=answer))
            if i==0:shot('lens-fit')
            assert after['pixels']<before['pixels'] and after['seam']<.03
            assert answer['count']>=15 and answer['after']<.6
            click('#sync')
        for f in ['180','190','200']:
            click('#actual')
            page.select_option('#fov',f)
            click('#sync')
            assert m()['pixels']<1e-8
        click('#reset')
        pin=page.locator('#pins button').first.bounding_box()
        x=pin['x']+pin['width']/2;y=pin['y']+pin['height']/2
        page.mouse.move(x,y);page.mouse.down();page.mouse.move(x+20,y+6);page.mouse.up()
        assert m()['position']>.01
        with page.expect_download() as d:page.click('#save')
        click('#reset')
        page.set_input_files('#file',d.value.path())
        page.wait_for_selector('#state.warn')
        assert m()['position']>.01
        click('#reset')
        page.select_option('#scene','traffic')
        wait()
        if '--infer' in sys.argv:
            tests=[]
            for name in ['nominal','yaw','pitch']:
                if name=='yaw':click('#offset')
                if name=='pitch':
                    click('#sync')
                    page.locator('#pitch').evaluate('(e)=>{e.value=21;e.dispatchEvent(new Event("input"))}')
                wait()
                with page.expect_response('**/lens/infer',timeout=35000) as resp:page.click('#infer')
                answer=resp.value.json()
                print(name,answer,flush=True)
                page.wait_for_selector('#results:text("车辆框")')
                score=json.loads(page.get_attribute('#results','data-score'))
                tests.append(dict(name=name,measure=m(),answer=answer,score=score))
                if name=='nominal':shot('lens-traffic')
            (ROOT/'build/lens-results.json').write_text(json.dumps(dict(poses=stats,detection=tests),indent=2),encoding='utf8')
        click('#next')
        assert page.inner_text('#time')=='0.2 s'
        assert not errors,errors
        browser.close()
if __name__=='__main__':run()
