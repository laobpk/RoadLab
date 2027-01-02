# RoadLab 1.21

[当前进度](docs/Now.md) · [评审与建议](docs/reviews/README.md) · [协作偏好](AGENT.md) · [新会话交接](docs/Handoff.md) · [实录影子驾驶](RecordedShadow.md)

双击 `RoadLab-Ahead.cmd` 打开[远处车流实验](Ahead.md)。第 1 秒切换「两道降速」与「远处受挡」，第 4 秒切换「单辆慢车」与「左后快车」。同一辆前车做完全相同的动作，观察自车何时收油、何时等待、何时超车。

双击 `RoadLab-Pace.cmd` 打开[高速跟车对照](Pace.md)。把时间停在第 3 秒，切换前车恢复、持续减速和急停，比较原跟车与滑行优先的制动、行程和最小净距。

已有 Daily 行程时双击 `RoadLab-Watch.cmd`，在[连续跟车](RecordedShadow.md)查看右车靠近时何时收油、何时接替原前车、何时恢复跟车。可打开 GPS 曲线或故意少给算法一帧检测做对照。

[日常行程复核](DailyCapture.md)　Z Flip5 点 START 录制，STOP 保存。手机接回电脑后双击 `RoadLab-Daily.cmd`，导入新行程，用 RTX 4070 分析并打开最近的报告。

[手机采集与 OBD 复核](RecorderBridge.md) · [本机路径配置](RecorderPaths.md)　双击 `RoadLab-OBD.cmd` 选择 ADAS Recorder 导出的 ZIP。采集、数据和仿真分开管理。

一个可手动接管的驾驶与辅助驾驶仿真项目。在山海环线设置导航，让模拟车辆通过市区、山路和高速，或在实验场反复测试同一组车流。重点观察智驾何时松油、何时制动，以及什么情况下应该放弃变道。

从「选路线」进入[驾驶余量](Evidence.md)，在同一辆车上逐步补全胎型和制动参考。拖动视距，观察何时需要改变速度。点「进入雨区」看前视画面、轮胎水雾和智驾决策。[驾驶风格](Styles.md)按车型与路况分开学习。

1.20 可在速度表下方观察油门、松油滑行与实际制动。阵雨预告会按当前挡位、坡度和阻力提前收油。参阅[滑行规划与历史记录分析](CoastEvidence.md)，复测空路减速、积水前补刹和遇障制动。

[高速阵雨](Rain.md)保留原有预设，方便单独观察雨势变化。底盘实验室的「百公里制动」可切换 [MC6 湿地假设](Tyres.md)。

![距离积水段还有一百多米时，智驾已开始降速](docs/rain.jpg)

按 **O** 进入[主动超车实验](Trend.md)，选择「让快车先行」。改变与慢车的初始距离或再加一辆快车，比较两版智驾松油滑行、制动和并线的时机。

## 运行

在仓库根目录打开终端。仅体验驾驶和底盘实验时，有 Python 3 和支持 WebGL 2 的浏览器即可。

```powershell
python -m http.server 18790 --bind 127.0.0.1 --directory web
```

保持终端运行，在 Chrome 或 Edge 打开[山海环线](http://127.0.0.1:18790/drive.html#loop)。按 **F** 切换人工和智驾，**WASD** 驾驶，**M** 打开地图，**C** 切换视角，**V** 回看驾驶。可在页面的「03 车库」选择车型。

Windows 完整版使用 Python 3.11 和 Visual Studio C++ 构建工具。双击 [RoadLab.cmd](RoadLab.cmd)，首次启动会编译本地核心。需要本机方向盘桥时使用 [RoadLab-T300.cmd](RoadLab-T300.cmd)。静态服务没有本机方向盘桥、视觉模型或日志回放接口。完整版默认使用 18799 端口。

| 场景 | 静态预览 | 完整版 | 观察重点 |
| --- | --- | --- | --- |
| [驾驶余量](Evidence.md) | [进入](http://127.0.0.1:18790/drive.html?v=119#margin) | [进入](http://127.0.0.1:18799/drive.html?v=119#margin) | 保持车辆相同，比较已知资料和熟悉程度 |
| [前视实验](Evidence.md) | [进入](http://127.0.0.1:18790/drive.html?v=119#raincam) | [进入](http://127.0.0.1:18799/drive.html?v=119#raincam) | 观察阵雨、前方车辆带起的水雾和路面反光 |
| [高速阵雨](Rain.md) | [进入](http://127.0.0.1:18790/drive.html?v=118#squall) | [进入](http://127.0.0.1:18799/drive.html?v=118#squall) | 观察前方雨势、智驾目标车速和目标跟车时距 |
| [让快车先行](Trend.md) | [进入](http://127.0.0.1:18790/drive.html?v=117&reaction=follow&front=124#passing) | [进入](http://127.0.0.1:18799/drive.html?v=117&reaction=follow&front=124#passing) | 对照滑行时间、最低车速和并线净距 |
| [后车加速](Trend.md) | [进入](http://127.0.0.1:18790/drive.html?v=117&reaction=far&space=100&accel=3.7#passing) | [进入](http://127.0.0.1:18799/drive.html?v=117&reaction=far&space=100&accel=3.7#passing) | 对照提速时机与回右制动 |
| [绿带分流](Reserve.md) | [进入](http://127.0.0.1:18790/drive.html?v=114&split=reserve#split) | [进入](http://127.0.0.1:18799/drive.html?v=114&split=reserve#split) | 两侧都没有空间时，能否留出停车距离 |
| [路口盲区](Sight.md) | [进入](http://127.0.0.1:18790/drive.html#sight) | [进入](http://127.0.0.1:18799/drive.html#sight) | 遮挡出现后、行人露头前的松油与制动 |
| [高速超车](Reserve.md) | [进入](http://127.0.0.1:18790/drive.html?v=114&reserve=1#passing) | [进入](http://127.0.0.1:18799/drive.html?v=114&reserve=1#passing) | 取消超车后能否留在原车道跟车 |
| [加速功率](Performance.md) | [进入](http://127.0.0.1:18790/drive.html#pull) | [进入](http://127.0.0.1:18799/drive.html#pull) | 按车速切换道路拟合、轮上测功及两组气象条件 |
| [百公里制动](Tyres.md) | [进入](http://127.0.0.1:18790/drive.html?v=118#stop100) | [进入](http://127.0.0.1:18799/drive.html?v=118#stop100) | 在同一距离对比干地、两档薄水膜与低附着 |

![2025 款 03 动力与风阻](docs/pull.jpg)

## 测试与资源

在支持 ES 模块的 Node.js 22.12 或更高版本下运行核心回归测试。浏览器界面测试另外需要 Python Playwright、本地 Chrome 或 Edge 和已启动的完整版服务。

```powershell
node --test test_drive_trend.mjs test_drive_trend_road.mjs test_drive_active_guard.mjs
node --test test_drive_yield.mjs test_drive_yield_guard.mjs
node --test test_drive_weather.mjs test_drive_rain_traffic.mjs
node --test test_drive_margin.mjs test_drive_styles.mjs test_drive_shadow.mjs
node --test test_drive_coast_plan.mjs
node --test test_drive_reserve.mjs test_drive_pass_reserve.mjs test_drive_sight.mjs
node --test test_drive_power.mjs test_drive_brake100.mjs test_drive_dct.mjs
```

[历史实验与模块索引](Experiments.md)保留开发记录。文档中 `build/`、`out/` 和 `rerun/` 下的本地报告、录屏、离线包需另行生成。使用本机 esbuild 可执行 `python -B -X utf8 drive_package.py` 构建离线版。仓库含浏览器运行所需的车模、处理过的发动机音色、封面和 [Three.js 许可](web/three.LICENSE.txt)。不含原始参考文件、行车视频、证件、设备日志、签名密钥或外部 ADAS Recorder 工程。

RoadLab 用于仿真、算法回归和交互演示。测试记录的车辆参数和传感器效果存在简化，不能用于实车控制或道路安全判定。
