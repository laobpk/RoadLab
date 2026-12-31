# RoadLab Racing · 交接

这是个人赛车实验。你可以按自己的兴趣追问什么会让车更好开、单圈更有趣、遥测更有解释力。觉得现有方向不够好就自己选一个新方向，做出来再给用户试。用户的体验和你的判断都很重要。下面只是恢复现场用的线索。

## 最近一次整理 · 2026-12-31 · 手柄试玩

赛车在 `codex/race-hotlap`，位于独立 Git 工作树。用 [RoadLab-Racing.cmd](RoadLab-Racing.cmd) 打开 18808。主线在另一工作树，18799 的驾驶模拟有自己的车辆设定。两份源码各自可以运行。

- [上手、计时与遥测](Racing.md) · [工程调校](RacingEngineering.md) · [赛道](RaceTrack.md) · [方向盘反馈](feedback/FFB.md)。
- 本轮先解决手柄，等用户试玩反馈再继续悬架。原生 XInput 1 可读，旧版已保存的 T300 会让浏览器手柄无法接管，发车时按住扳机也要先松开。新版「驾驶设置」顶部可选 [Windows 手柄或浏览器手柄](Racing.md#手柄)，独立记忆选择，切回「原输入」保留标定。新增的 `/drive/gamepad` 仅在新版赛车服务提供。旧 18808 服务仍在时，另开 `python -B -X utf8 race_server.py --port 18810 --no-browser` 供试玩。端口间设置和成绩分开。
- 在 Edge 读到真实手柄并显示「手柄已就绪」。实际按键和驾驶手感待用户验证。合成手柄验证转向、双扳机、发车、暂停、断连、切回 T300，FFB 不自动恢复。本次 7 组 Python 和 33 项 Node 测试通过。未操作电机。原有启动器工作区差异保留。
- `003080c` 在工程调校上加入可选[动态轮胎](web/race/tyres.js)。每辆赛车的 `dynamics.tyres` 持有四轮状态，接触步计算松弛和滑移功，物理帧更新热量、胎压与磨损。过线延续，重新发车复位。无该对象时沿用旧模型。固定胎压的 lab1 存档仍为 28 个通道，lab2 独立保存 52 个通道，在采样时逐行编码以减少过线停顿。
- 原厂、ESP 开、60 km/h 入 Sabine，按里程重放同一盘角，冷胎和移入首圈结束状态的车在 312 m 处分别向弯外偏 2.39 和 1.05 m。两套底盘都完成连续两圈。用 `$env:RACE_REPORT='1'` 和 `node --test --test-reporter=spec test_race_stint.mjs` 打印细节。温度与磨损系数仍需实测标定。
- 下一步想从悬架行程入手，比较单轮过坎与整车侧倾对外倾角、束角的影响，分开标定压缩和回弹阻尼。沿用冷胎和首圈结束两组工况，检查转向变化来自轮胎还是悬架。

```powershell
git status -sb
git log -3 --oneline
node --test test_race_driving.mjs test_drive_controls.mjs test_race_stint.mjs
python -B -X utf8 test_race_gamepad_native.py
python -B -X utf8 test_race_gamepad.py
python -B -X utf8 test_race_ui.py
python -B -X utf8 test_race_t300.py
python -B -X utf8 test_drive_t300.py
python -B -X utf8 test_drive_input.py
python -B -X utf8 test_roadlab_ffb.py
```

共享底盘、输入或 FFB 时，讲清接口、参数适用场景和复现方法，便于主线挑选有用的部分。另一会话可从同仓库读取 `git show codex/roadlab-obd:docs/Handoff.md`。交接时就地更新上方几行，留下实验发现、怎么跑、未验项和自己的下一步想法。
