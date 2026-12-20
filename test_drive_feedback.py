"""Exercise only virtual pads and CSV data. Never run the device probe."""
import os
from pathlib import Path
import shutil
import subprocess
import tempfile

from playwright.sync_api import sync_playwright


ROOT = Path(__file__).resolve().parent


def browser_test():
    captures = {}
    with sync_playwright() as pw:
        browser = pw.chromium.launch(channel="msedge")
        page = browser.new_page(viewport={"width": 1366, "height": 768})
        page.set_default_timeout(5500)
        errors = []
        page.on("pageerror", lambda e: errors.append(str(e)))

        def route(r):
            name = r.request.url.rsplit("/", 1)[-1]
            if not name:
                r.fulfill(content_type="text/html", body="""<!doctype html><meta charset="utf-8">
                  <script type="module">import * as tools from './drive_feedback.js';
                  window.tools=tools;window.fb=tools.createFeedback();</script>""")
            elif name in ("drive_feedback.js", "drive_feedback.css"):
                r.fulfill(path=ROOT / "web" / name, content_type="text/css" if name.endswith("css") else "text/javascript")
            else:
                r.abort()

        page.route("**/*", route)
        # Install before any module loads. No fallback to a real Gamepad API.
        page.add_init_script("""window.log=[];window.hiddenTest=false;
          Object.defineProperty(document,'hidden',{get:()=>hiddenTest});
          window.fake=(id,index,mapping)=>({id,index,mapping,axes:Array(4),buttons:Array(16),connected:true,
            vibrationActuator:{effects:['dual-rumble'],
             playEffect:(type,params)=>{log.push({id,type,params});return new Promise(()=>{})},
             reset:()=>{log.push('reset');return Promise.resolve()}}});
          window.pads=[fake('Thrustmaster T300 RS GT',0,'standard'),fake('Xbox Racing Wheel',1,'standard'),
            fake('Unknown',2,'standard'),fake('Xbox gamepad',3,''),fake('Xbox Virtual Controller',4,'standard')];
          Object.defineProperty(navigator,'getGamepads',{value:()=>pads});
          window.trip={car:{alignTorque:2,wheelLoad:[4500,3000,4100,3000],
            wheelSlip:[.9,.12,1.05,.7],wheelRoad:[0,.021,-.012,.03]}};
        """)
        page.goto("http://127.0.0.1:8181/")
        ev = page.evaluate
        assert ev("tools.feedbackFrame({...trip.car,alignTorque:NaN},1)") is None
        assert ev("tools.feedbackFrame({...trip.car,wheelLoad:[]},1)") is None
        ev("fb.update(trip,1/60,false);fb.open()")
        assert page.is_disabled("[data-scene=drive]")
        assert page.is_disabled("[data-pulse]")
        assert page.locator("[data-pad] option").count() == 2

        def download(source):
            with page.expect_download() as file:
                page.click("[data-fb-export]")
            captures[source] = file.value.path().read_text(encoding="utf-8")
            assert captures[source].splitlines()[1].startswith(source + ",")

        for source in ("bends", "kerb", "braking"):
            page.click("[data-scene=" + source + "]")
            download(source)
            assert len(captures[source].splitlines()) == 482
        assert ev("log.length===0")
        page.click("[data-fb-close]")
        ev("""for(let i=0;i<650;i++){
          trip.car.alignTorque=11*Math.sin(i*.03);fb.update(trip,1/60,true)
        }
        trip.car.alignTorque=-12;fb.update(trip,1/60,true);trip.car.wheelLoad[0]=0;fb.open()""")
        assert "-1000" in page.inner_text("[data-magnitude]")
        assert "4500" in page.inner_text("[data-axle=FL]")
        assert "+21.0" in page.inner_text("[data-axle=FR]")
        download("drive")
        assert 479 <= len(captures["drive"].splitlines()) <= 482
        page.set_viewport_size({"width": 390, "height": 844})
        assert ev("(()=>{const body=document.querySelector('.fb-body');return body.scrollWidth<=body.clientWidth})()")
        assert ev("log.length===0")
        page.select_option("[data-pad]", index=1)
        ev("document.querySelector('[data-pulse]').click()")
        assert ev("log.length===0")  # script clicks cannot activate even a mock
        for action in ("blur", "gamepaddisconnected", "visibilitychange", "close"):
            page.select_option("[data-pad]", index=1)
            page.click("[data-pulse]")
            if action == "close":
                page.click("[data-fb-close]")
            elif action == "visibilitychange":
                ev("hiddenTest=true;document.dispatchEvent(new Event('visibilitychange'))")
                ev("hiddenTest=false;document.dispatchEvent(new Event('visibilitychange'))")
            else:
                ev("e=>window.dispatchEvent(new Event(e))", action)
            assert ev("log.at(-1)") == "reset"
            call = ev("log.at(-2)")
            assert call["id"] == "Xbox Virtual Controller" and call["type"] == "dual-rumble"
            assert call["params"]["duration"] == 60 and call["params"]["weakMagnitude"] < .15
        assert ev("log.length") == 8 and not errors, errors
        browser.close()
    return captures


def native_test(captures):
    # Compile both tools in an isolated folder, execute only the no-device verifier.
    env = os.environ.copy()
    if not shutil.which("cl"):
        base = Path(os.environ.get("ProgramFiles", "")) / "Microsoft Visual Studio"
        setup = next(base.glob("*/*/VC/Auxiliary/Build/vcvars64.bat"), None)
        if not setup:
            print("Windows C++ SDK unavailable, skipping native checks")
            return
        vars_out = subprocess.check_output(f'call "{setup}" >nul && set', shell=True)
        env = {k.upper(): v for line in vars_out.decode("mbcs", "replace").splitlines()
               if "=" in line and not line.startswith("=") for k, v in [line.split("=", 1)]}
    compiler = shutil.which("cl.exe", path=env["PATH"])
    with tempfile.TemporaryDirectory() as out:
        for name, libs in (("verify", []), ("capabilities", ["dinput8.lib", "dxguid.lib"])):
            subprocess.run([compiler, "/nologo", "/std:c++17", "/W4", "/EHsc", "/utf-8",
                            str(ROOT / "feedback" / (name + ".cpp")), *libs], env=env, cwd=out, check=True)

        def check(text, valid):
            result = subprocess.run([str(Path(out) / "verify.exe")], input=text, text=True,
                                    cwd=out, capture_output=True)
            assert result.returncode == (0 if valid else 1), result
            if valid:
                print(result.stdout.strip())

        for csv in captures.values():
            check(csv, True)
        good = captures["bends"]
        check(good.replace("bends,0,0,0,", "bends,0,0,5,", 1), False)
        check(good.replace("bends,0,0,0,", "bends,0,nan,0,", 1), False)
        check(good.replace("bends,0,0,0,", "bends,1,0,0,", 1), False)
        check(good.replace("bends,0,0,0,", "bends,0,0,0,1,", 1), False)


if __name__ == "__main__":
    native_test(browser_test())
    print("Feedback preview, virtual controller gating and interruption checks passed")
