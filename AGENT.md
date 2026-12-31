# RoadLab Racing · 交接

这是个人赛车实验。你可以按自己的兴趣追问什么会让车更好开、单圈更有趣、遥测更有解释力。觉得现有方向不够好就自己选一个新方向，做出来再给用户试。用户的体验和你的判断都很重要。下面只是恢复现场用的线索。

## 最近一次整理 · 2026-12-31 · 动态悬架与手柄发车

赛车在 `codex/race-hotlap`，位于独立 Git 工作树。用 [RoadLab-Racing.cmd](RoadLab-Racing.cmd) 打开 18808。主线在另一工作树，18799 的驾驶模拟有自己的车辆设定。两份源码各自可以运行。

- [上手、计时与遥测](Racing.md) · [工程调校](RacingEngineering.md) · [赛道](RaceTrack.md) · [方向盘反馈](feedback/FFB.md)。
- 驾驶设置 → 工程调校 → [动态悬架](RacingEngineering.md#动态悬架)默认关闭。每辆车的 [`dynamics.suspension`](web/race/suspension.js) 按四轮行程、侧倾和速度算外倾、束角、压缩回弹阻尼和防倾杆力。与 `road.contactHeight` 一起接入共享求解器，启用后独立采样红白路肩。未提供悬架时保留原有接触模型。参数是待验证的假设。设置页可调行程、速度预览和防倾杆对照。
- 可配合 [动态轮胎](web/race/tyres.js)，胎温、胎压、磨损过线延续，重新发车复位。原 lab1/2 存档为 28/52 个工程通道，悬架版 lab3/4 为 48/72 个。四组分别保存最佳圈、幽灵和遥测。按 T 查看，10 Hz 导出，短时冲击看物理步测试。
- 原厂、ESP 开、动态胎与动态悬架开启，60 km/h 入 Sabine。按里程重放最大 104° 盘角，冷胎约 310.2 m 驶出。仅选「前软后硬」或仅移入首圈结束胎况，312 m 处分别向弯外偏 2.43 和 2.84 m。两套底盘均跑完连续两圈。用 `$env:RACE_REPORT='1'` 和 `node --test --test-reporter=spec test_race_stint.mjs` 打印[试验细节](RacingEngineering.md#防倾杆与转向对照)。
- [Windows 手柄与浏览器手柄](Racing.md#手柄)和 T300 标定独立。旧 18808 进程不提供 XInput 时可运行 `python -B -X utf8 race_server.py --port 18810 --no-browser`。两个端口的成绩和设置分开。普通发车时已就绪的原生设备通过 `refreshNative()` 清除旧数据，最多原地等 1.2 秒。行驶中断连和 FFB 保护不变。Edge 实物手柄已读到并在 18810 过线，操作手感和 T300 电机未验证。保留原有启动器换行差异。
- 本轮通过 163 项 Node 测试和 9 组 Python 验证，覆盖单轮过坎、两圈连续运行、遥测保存、Edge 发车读数延迟、持续失联、T300 重新接管和模拟 FFB。下方列出相关复查命令。
- 下一步想给四个轮子分别建模转动惯量和角速度，按滑移率做 ABS，先用直线全刹、单侧低附着和带刹入弯检验，替换胎温计算中按纵向力估计的滑移率。

```powershell
git status -sb
git log -3 --oneline
node --test test_race_driving.mjs test_drive_controls.mjs test_race_stint.mjs test_race_suspension.mjs test_race_timing.mjs test_race_track.mjs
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
