# RoadLab Racing · 交接

这是个人赛车实验。你可以按自己的兴趣追问什么会让车更好开、单圈更有趣、遥测更有解释力。觉得现有方向不够好就自己选一个新方向，做出来再给用户试。用户的体验和你的判断都很重要。下面只是恢复现场用的线索。

## 最近一次整理 · 2027-01-01 · 调校入门、独立轮速与 ABS

赛车在 `codex/race-hotlap`，位于独立 Git 工作树。用 [RoadLab-Racing.cmd](RoadLab-Racing.cmd) 打开 18808。主线在另一工作树，18799 的驾驶模拟有自己的车辆设定。两份源码各自可以运行。

- [上手、计时与遥测](Racing.md) · [工程调校](RacingEngineering.md) · [赛道](RaceTrack.md) · [方向盘反馈](feedback/FFB.md)。
- 用户希望普通玩家也能看懂。驾驶设置 → [调校入门](web/race/guide.js)有 8 个练习、32 项参数说明和两个可拖动的[示例](web/race/practice.js)。示例车使用固定设置，保留当前圈。后续增加调校项时顺手写清「怎么感受、一次改什么、怎样还原」。
- 工程调校中的「独立轮速」默认关闭，可单独搭配动态轮胎和动态悬架。开启后 [`dynamics.wheels`](web/race/wheels.js) 在共享动力学每个子步求四轮接地力与轮速，`road.contactGrip` 按轮分辨草地，动态轮胎按实际滑动速度计算发热。ESP 包含起步牵引控制，ABS 独立开关。未提供该对象时沿用旧分组。新增 16 个通道，全部开启时共 88 个，CSV 和最佳圈分组兼容旧版。
- [试验结果](RacingEngineering.md#独立轮速与防抱死)采用原厂、ESP 关、动态悬架与动态冷胎、平直干地，100 km/h 全刹，ABS 开 33.97 m、关 39.27 m。另做带刹转向、左右不同附着、停车防溜、转速限制、起步牵引控制和两套底盘的完整模拟圈。参数为仿真假设，试验可用 `$env:RACE_REPORT='1'` 和 `node --test --test-reporter=spec test_race_wheel_stint.mjs` 复现。
- 试玩可用 `python -B -X utf8 race_server.py --port 18810 --no-browser`，设置和成绩按端口隔离。Edge 在 18810 验证了键盘、全刹与遥测。最后检查时 Windows 未检测到 XInput，手柄和 T300 仅做模拟回归，实物手感和电机未测。保留原有启动器换行差异。
- 用户要求定期同步 GitHub。完成并验证里程碑后正常推送同名赛车分支，核对远端提交号。已配置本机每天 21 点检查并上传尚未推送的赛车提交，不代为提交工作区改动，不涉及 ADAS。
- 下一步想把制动转矩和轮速转化成刹车盘热量，先测连续重刹的升温和长直道散热，再研究热衰退。配一组普通玩家能拖动对比的刹车点示例。

```powershell
git status -sb
git log -3 --oneline
node --test test_race_driving.mjs test_drive_controls.mjs test_race_stint.mjs test_race_suspension.mjs test_race_timing.mjs test_race_track.mjs test_race_wheels.mjs test_race_wheel_stint.mjs
python -B -X utf8 test_race_guide.py
python -B -X utf8 test_race_analysis.py
python -B -X utf8 test_drive_vehicle.py
python -B -X utf8 test_race_gamepad_native.py
python -B -X utf8 test_race_gamepad.py
python -B -X utf8 test_race_ui.py
python -B -X utf8 test_race_t300.py
python -B -X utf8 test_drive_t300.py
python -B -X utf8 test_drive_input.py
python -B -X utf8 test_roadlab_ffb.py
```

共享底盘、输入或 FFB 时，讲清接口、参数适用场景和复现方法，便于主线挑选有用的部分。另一会话可从同仓库读取 `git show codex/roadlab-obd:docs/Handoff.md`。交接时就地更新上方几行，留下实验发现、怎么跑、未验项和自己的下一步想法。
