# RoadLab Racing · HOTLAP

在 `codex/race-hotlap` 工作树里双击 [RoadLab-Racing.cmd](RoadLab-Racing.cmd)。启动器打开 [本机单圈挑战](http://127.0.0.1:18808/)。使用 Python 3.11 与支持 WebGL 2 的 Edge 或 Chrome。场景、车模、声音和赛道数据全部从本机载入，无需构建 ADAS 仿真 DLL。

## 怎样跑第一圈

1. 选车漆，点「开始挑战」或按 Enter。领克 03 从 T13 前约 18 米以 55 km/h 滚动发车。穿过方格线起表，下一次穿线结算并开始下一圈。沿途路牌和可关闭的方向提示用于熟悉弯道。
2. W / S 或上下箭头控制油门和制动，空格也可制动。A / D 或左右箭头转向。键盘有随车速变化的转向限幅。C 切换追尾、驾驶舱和车头。触屏使用屏幕下方按键。
3. Esc / P 暂停与继续，R 回到滚动发车位置并舍弃当前圈。失焦、切到后台、明显卡顿或已就绪的方向盘断开时暂停。暂停期间计时冻结。
4. 全圈 20.832 km，三个**等长的游戏计时段**分别在 6.944、13.888 和 20.832 km 结束。计时按 60 Hz 物理步内插值。车身中心驶出路面、碰栏、逆行、异常跳跃或超过 30 分钟会判该圈无效。无效圈可以继续驾驶和复盘，不能刷新纪录。
5. 首个有效圈生成个人最佳幽灵。G 切换显示。透明车按经过时间播放，Δ 按相同里程比较，负值为领先。幽灵不参与碰撞，车辆重合时会淡出。
6. 按 T 或暂停后打开「遥测分析」。选赛道剖面、本圈、上一圈或个人最佳，沿里程查看车速、油门、制动和转向，点击地图或选择路段并放大，查看分段用时与出发时最佳圈的差值。方向键可精调光标，Shift 加方向键每次移动 50 m。导出 CSV 保留 10 Hz 采样和分段、起终点插值。速度包含 m/s 和 km/h，偏航角单位为弧度，正值向右。
7. 当前圈和上一圈只存在页面内存中。个人最佳及其回放保存在本机浏览器。存储不可用时仍可在当前页面对照，刷新前请导出。没有上传或公共排行榜。

## T300 RS GT 与输出保护

普通入口只读输入。在「驾驶设置」选「连接 T300」，Windows 驱动使用 1080°、独立踏板。方向盘回正、松开全部踏板，套用预设，确认左右转动、油门与制动互不串轴后保存。需要时使用「外设标定」逐轴调整。读数失效后先回正并松踏板才会再次接管。

**力反馈是实验功能，默认关闭。** 先读[共享力反馈说明与实机注意事项](feedback/FFB.md)。选择 [RoadLab-Racing-FFB.cmd](RoadLab-Racing-FFB.cmd) 会编译 Windows 原生程序并打开专用入口 18809，仍需在「驾驶设置」点击「启用本次力反馈并发车」。仅接受唯一的原生 T300 B66E 及正确的 X 轴绑定。F8 或 Esc 请求紧急释放。暂停、失焦、切换到键盘或触屏转向、重新发车或输入异常时停止，不自动恢复授权。首次启用前请确认轴向及停止条件，软件限幅不能代替硬件断电。

两个入口按浏览器来源隔离，设置、标定和最佳圈分别保存。需要在原端口保留成绩的开发者，可先关闭普通服务，在同一目录执行 `python -B -X utf8 race_server.py --enable-ffb`，默认仍使用 18808。服务仅绑定 127.0.0.1，关闭对应控制台或按 Ctrl+C 结束。只打开本地 HTML 文件无法加载模块和原生输入。

## 代码及合并边界

- [赛道数据](RaceTrack.md) 由 OpenStreetMap 中心线、宽度和莱茵兰-普法尔茨州 DGM1 高程生成。赛道路肩、护栏、看台与植被采用程序化布置，弯道横断面暂为水平。归属和离线重建方法见该页。
- [赛道采样](web/race/track.js) 与既有高速共用 [drive_express.js](web/drive_express.js) 的 `roadFrame`。渲染与物理共用同一坐标系。[场景](web/race/circuit.js) 分块加载。发车、计时和展示由 [主循环](web/race/main.js) 管理。
- [车辆](web/race/driving.js) 使用 [drive_dynamics.js](web/drive_dynamics.js) 的 2025 冠军版 2.0TD、前驱、7DCT 与运动悬架。前轮转向和四轮接地力由原有求解器计算。路外降低摩擦，护栏用简化接触响应。车体、幽灵、驾驶舱和引擎声分别复用 `drive_vehicle.js`、`drive_cockpit.js`、`drive_audio.js`。
- [计时](web/race/timing.js) 复用 `drive_shadow.js` 的 `shadowTrial` 计算同里程差异，使用独立存档结构。原主线的上坡挑战数据不会导入赛车。
- [外设](web/race/controls.js) 复用 `drive_input.js` 与 `drive_wheel.py`。原生输出不依赖赛车代码。共享提交 `d5a07a4` 可在后续 ADAS 集成时单独挑取，按 [FFB.md](feedback/FFB.md) 接入宿主的本机路由与人工驾驶生命周期。本次未合入 ADAS。
- 后续可在动力学接触层增加轮胎温度、磨损与组合滑移模型，在独立车辆状态上建立对手 AI。现有测试中的自动输入仅用于验证整圈可驾性。

## 验证

在本工作树根目录执行。浏览器测试依赖 Python Playwright 和本机 Edge。原生测试使用 Visual Studio C++ 及 Windows SDK。

```powershell
node --test test_race_track.mjs test_race_driving.mjs test_race_timing.mjs
python -B -X utf8 test_race_ui.py
python -B -X utf8 test_race_t300.py
python -B -X utf8 test_race_analysis.py
.\feedback\build_ffb.cmd
python -B -X utf8 test_roadlab_ffb.py
```

自动化验证覆盖整圈、最佳圈重载、计时判罚、遥测、模拟 HID、权限与紧急释放。测试不驱动电机。本机只读能力探测识别出一台 T300RS，支持 X 轴、恒力、时长及参数动态更新。未测实际电机方向、扭矩、手感或异常断电后的响应。
