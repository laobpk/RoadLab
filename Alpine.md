# RoadLab 1.2 · 山海环线

[双击启动](RoadLab.cmd) · [进入全程](http://127.0.0.1:18799/drive.html#loop) · [33 秒实机演示](build/roadlab-alpine.mp4) · [城区与风格拟合说明](Drive.md)

![实机驾驶路线](build/alpine-routes.png)

## 第一次驾驶

启动后先让智驾跑一段。按 **C** 坐进座舱，按 **H** 隐藏界面和导航线，再按一次恢复。按 **F** 切换人工与智驾，踩踏板、打方向或按 WASD 也会接管。空格制动，停车后按 **Q** 换前进或倒车，**R** 复位，**P** 暂停。浏览器失焦会暂停，点击继续或按 P 恢复。

「选路线」可以从常用路段开始。勾选「人工起步」会从静止开始手动驾驶。换一条起步路线、改变交通密度或选择重新出发都会重置本次行程，保留本机驾驶风格。需要留存轨迹时先在设置中导出。自己开时建议用 1 倍速。

| 快速入口 | 默认车流实跑里程 | 可以体验的内容 |
| --- | ---: | --- |
| [山海全程](http://127.0.0.1:18799/drive.html#loop) | 10.61 km | 从北山出城，翻越山口，穿过隧道，经大桥回到白帆湾 |
| [松岚山道](http://127.0.0.1:18799/drive.html#mountain) | 3.58 km | 连续弯和爬坡，适合观察前视车道识别 |
| [S7 环湾高速](http://127.0.0.1:18799/drive.html#highway) | 5.40 km | 在加速车道提速，汇入、向内变道、回外道、驶出 |
| [望海大桥](http://127.0.0.1:18799/drive.html#bridge) | 2.30 km | 从桥前起步，建议试一次落日和一次夜间 |
| [反向穿越](http://127.0.0.1:18799/drive.html#reverse) | 10.64 km | 从白帆湾出城，先走高速，再沿山路下行 |
| [湾岸市区](http://127.0.0.1:18799/drive.html#city) | 0.63 km | 从南岸至东港码头，保留原有路口、车流和八站巡游 |

地图按 **M** 打开。切换「城区 / 全域」，可预览路线、距离和海拔，确认后从当前位置规划。道路按车头方向搜索，通常需要沿前方道路绕行才能回到已经错过的站点。全域图中的等高线和海岸是示意，路线与海拔取自实际模拟道路。外环中心线长约 10.70 km，快速起点和终点位于路口附近，里程还受内外侧车道和坡度影响。

**试一次完整进出城。** 从湾岸市区出发，在全域选「云顶垭口」，抵达后在城区选「东港码头」。这条线路经过山路、高速和市区，连续约 12.84 km，途中无需重置。反向可先选「望海大桥」，到站后再选「星湾体育场」。

![全域路线预览](build/alpine-map.png)

## 手柄和 T300 RS GT

- 浏览器识别为标准布局的手柄默认使用左摇杆转向、右扳机加速、左扳机制动。首次连接后在设备上按一下按钮。可调死区、方向和踏板响应曲线。布局依据 [W3C Gamepad 标准映射](https://www.w3.org/TR/gamepad/#remapping)。
- 使用 T300 时，按基座标识选 PC / PS3 档。先在驱动面板的 Test Input 检查方向、踏板和总转角。参见 [Thrustmaster T300RS GT 官方支持](https://support.thrustmaster.com/product/t300rsgtedition/)。
- 进入「方向盘」点「T300 快速标定」。默认 1080°，独立踏板可直接预览并保存。详见[图解和手感排查](Champion.md)。使用其他总转角或共轴踏板时选「手动绑定」，将总转角设为与驱动一致。按钮快捷键可绑定视角、智驾、暂停与复位。
- 在本机服务打开快速标定时，自动切到「Windows 本机」。T300RS 044F:B66E 使用共享只读 HID，其他控制器继续走 [微软 joyGetPosEx](https://learn.microsoft.com/en-us/windows/win32/api/joystickapi/nf-joystickapi-joygetposex) 和 [joyGetDevCapsW](https://learn.microsoft.com/en-us/windows/win32/api/joystickapi/nf-joystickapi-joygetdevcapsw)。浏览器与本机模式分别保存。刷新后需主动选择本机输入。
- Windows 试读期间直接关窗口会停止轮询。保存后仅在本页可见时轮询，正常约 40 Hz。超过 180 毫秒没有新读数或断连时输入归零。切回浏览器、停用或刷新即停止。重新连接时先回正、松开踏板。
- 实体 T300 已验证静止读数，实际打角和踩踏仍待驾驶者复核。输入不控制电机。2025 款仪表与声音采用 7DCT 模型的挡位和转速，未接入手排和手动离合。

![山路净屏座舱](build/alpine-cabin.png)

## 智驾、画面识别和驾驶风格

默认控制器读取模拟路网、参与者位置与信号灯。根据速度选择前视距离，按曲率、可用制动距离和限速规划速度。高速按道路弧长判断同向前车间距，进入相邻车道前估计车辆相对位置。转向参考 [Coulter 的纯追踪技术报告](https://www.ri.cmu.edu/publications/implementation-of-the-pure-pursuit-path-tracking-algorithm/)和 [Regulated Pure Pursuit](https://arxiv.org/abs/2305.20026) 的曲率调速思路，具体数值为本模拟环境的参数。

在「松岚山道」打开 **AI 前视 → 山路视觉转向**。前视来自独立的 640 × 360 渲染，不含仪表和导航带。浏览器从像素中寻找成对黄白线，在局部地平面拟合二次曲线，估算前视点和转向。算法借鉴[车道标线检测中的逆透视方法](https://arxiv.org/abs/1411.7113)。在允许范围内，测量值占转向指令的 68%，地图占 32%。入弯前调速仍用规划路线。颜色适配这套合成场景，无法据此推断真实道路效果。

只有松岚山道单车道段、车速高于 3 m/s、图像未过期、标线拟合通过检查且与规划转向一致时才融合。测量超过 0.20 秒、检测质量不足或两者差异过大时完全使用地图。可在设置中选「局部遮挡」观察回退。高倍速会让图像更快过期，建议用 1 倍速观察。

「实验性减速」是另一套独立功能，使用相邻 ADAS Recorder 项目的本地 YOLOX 检测框估距，会误检或漏检。路口灯色仍来自模拟状态。两个视觉实验默认关闭。全程无需连接车辆或手机。

![黄白线观测和控制](build/alpine-optical.png)

手动前进时以 5 Hz 采样，在「驾驶风格」里可对照试跑和应用巡航、跟车、加速、制动、转弯五项参数。对照使用固定的南岸至云溪公园路线。详见[风格拟合和样本管理](Drive.md)。此功能采用统计拟合。设置中的行程导出使用 roadlab.bay.2 格式，按 columns 解释各列，新增海拔、坡度、横向加速度、道路位置、限速和视觉转向参与标志。手动训练记录有单独的导出按钮。

## 复验证据与范围

- [12 组山海测试](build/drive-alpine.json) 合计 72.66 km，覆盖独立路段、正反向、湿路和城区前往五个新站点。全部到达，未记录自车与参与者的接触、红灯越线或新路段边界越出。[浏览器全程导出](build/drive-loop-ui.json) 使用加速渲染时钟，仿真步长仍为 1/60 秒。
- [连续进出城](build/drive-crossing.json)、[城区 30 个目的地](build/drive-routes-30.json)、[八站连续巡游](build/drive-routes-tour.json) 和 [NPC 跟车与让行](build/express-traffic.json) 单独验证。
- [图像转向测试](build/drive-lane-steering.json) 每 0.1 秒处理一帧晴天上山画面，2,323 帧中包含 70 帧人工遮挡，遮挡帧全部拒绝。符合位置、车速且未遮挡的 2,158 个采样时刻中，2,157 个时刻有视觉参与转向。最大横向偏差约 0.14 m，相对本次模拟规划线计算。
- 以上为固定初始车流、默认风格、特定路线与天气的回归。物理模型考虑坡度、纵横向共同受限的抓地力、湿路和车身姿态，仍是简化的运动学模型。没有完整轮胎、悬架、碰撞损伤模型。山路以对向车为主。高速使用预设加减速车道和变道区间，车流影响调速和让行。道路以外为布景。

在 RoadLab 目录启动 `python -X utf8 -B server.py --no-browser --drive`，已有服务时可直接复验。图形测试用 Edge 与 Playwright，视频生成另需 FFmpeg。

```powershell
node --test test_drive_controls.mjs
node test_drive_alpine.mjs
node test_drive_crossing.mjs
node test_express_traffic.mjs
node test_drive_routes.mjs --all
node test_drive_routes.mjs --tour
python -X utf8 -B test_drive_input.py
python -X utf8 -B test_drive_wheel.py
python -X utf8 -B test_drive_ui.py --drive
python -X utf8 -B test_drive_alpine_ui.py --drive --full
python -X utf8 -B test_drive_lanes.py --drive
python -X utf8 -B test_drive_optical_ui.py --drive
python -X utf8 -B drive_alpine_video.py --drive
python -X utf8 -B drive_alpine_video.py --drive --film
```

