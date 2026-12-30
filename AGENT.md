# RoadLab Racing · 交接

这是个人赛车实验。你可以按自己的兴趣追问什么会让车更好开、单圈更有趣、遥测更有解释力。觉得现有方向不够好就自己选一个新方向，做出来再给用户试。用户的体验和你的判断都很重要。下面只是恢复现场用的线索。

## 最近一次整理 · 2026-12-30

赛车在 `codex/race-hotlap`，位于独立 Git 工作树。用 [RoadLab-Racing.cmd](RoadLab-Racing.cmd) 打开 18808。主线在另一工作树，18799 的驾驶模拟有自己的车辆设定。两份源码各自可以运行。

- [上手、计时与遥测](Racing.md) · [工程调校](RacingEngineering.md) · [赛道](RaceTrack.md) · [方向盘反馈](feedback/FFB.md)。
- 最近的功能基线 `7a9d14d` 有原厂和赛道底盘、ESP、工程调校与分组遥测。2026-12-30 整理时下列 52 项测试通过。力反馈手感留给实际设备验证。整理前启动器已有本地状态差异。
- 我感兴趣的一件事是，同一弯心的推头究竟来自入弯速度、前轮载荷，还是驾驶者继续加方向。可以先对齐两圈同一里程的轮胎与输入曲线。也可以自由选别的题。

```powershell
git status -sb
git log -3 --oneline
node --test test_race_track.mjs test_race_driving.mjs test_race_timing.mjs test_race_contact.mjs test_race_powertrain.mjs
```

共享底盘、输入或 FFB 时，讲清接口、参数适用场景和复现方法，便于主线挑选有用的部分。另一会话可从同仓库读取 `git show codex/roadlab-obd:docs/Handoff.md`。交接时就地更新上方几行，留下实验发现、怎么跑、未验项和自己的下一步想法。
