# RoadLab 共享方向盘输出 · Windows DirectInput 8

这个模块可独立移植到其他 RoadLab 驾驶入口。它只接收车辆动力学的 `alignTorque`（模拟转向柱 N·m，向右为正）和车速 `v`，不依赖赛道、圈速或 ADAS 决策。原有 [反馈实验室](../Feedback.md) 和输入标定仍只预览方向盘信号。

## 边界与保护

- 默认关闭。需由宿主明确启用本地服务功能，用户在前台点击一次，页面和 Python 都要确认 Windows T300 已就绪。授权只存在内存中。只有唯一一台 044F:B66E、X 轴为执行轴、支持恒力和时长的设备能通过原生检查。启动时方向盘须回正并松开三个独立踏板。网页还会检查实际 HID 的 X 轴绑定、正向极性和中位偏差，不能仅凭设备预设名称放行。
- 独立子进程创建窗口，使用后台独占协作级别让浏览器保持前台。进程记录启动时前台窗口，每次轮询都复核窗口、Esc、F8、DirectInput 设备状态。没有自动重新获取、断线重连或对驱动增益、回中参数的永久设置。
- 首帧必须为零。输入超出车辆模型范围或非有限即断开。低速渐弱，±4 模拟 N·m 截断至 ±500 DI 单位（标称量程的 5%），变化率至多每秒 2500 单位，每步至多 80 单位。请求归零和停止直接释放。**实际轴向、扭矩和停止延迟未经实机测量**，驱动回中力、固件等可能独立起作用。这个限幅只约束本程序的恒力指令。
- 每次更新只启动一次 60 ms 恒力，首个零帧之后 120 ms 无新帧即退出。管道时间戳超过或等于 60 ms、乱序、断管、丢失焦点、设备异常、停止命令均结束会话。正常清理依次请求 Stop、STOPALL、Unload、Unacquire 并释放对象。进程被强杀时依赖驱动执行有限时长。系统或驱动故障时软件无法保证物理急停。
- **按 F8 或 Esc 紧急释放**。暂停、离开页面、标定和重开时宿主也应主动调用 `stop()`。首次实机联测前固定好设备，确保能安全切断电源，先在厂商面板核对设备并调低增益。若有反向助力、振荡、失控或持续施力，立即停止并在安全情况下断电。验证方向和释放前不要提高力度。

## 接入

1. 在仓库根目录执行 `feedback\build_ffb.cmd`，依赖 Visual Studio C++ 与 Windows SDK。运行 `python -B test_roadlab_ffb.py`，测试使用内存替身及 `--dry-run` 私有管道，不打开真实设备。
2. 宿主创建 `feedback.bridge.Bridge(enabled=False)`，显式选择输出模式才允许传 True。将 `bridge.command(dict)` 绑定到经同源、主机、随机令牌和请求大小校验的本机 POST `/drive/ffb`。拒绝公开网络访问。服务退出时调用 `bridge.close()`。
3. 仅在可用页面插入 `roadlab-ffb` 值为 `enabled` 的 meta 和原有的 `roadlab-wheel` 随机密钥。导入 `web/drive_ffb.js`，调用 `createFFB(input.wheelState, onStop)`。在用户可信点击中调用 `await ffb.arm(event)`，仅在前台、人工驾驶、物理有新帧时调用 `ffb.update(car)`。任何退出驾驶的路径调用 `ffb.stop()`。一个页面只创建一个控制器。宿主在其他输入接管方向时必须停止反馈或使 wheelState().t300Steering 返回 false。
4. 为实机验收分别记录输入与电机方向、轻微左右转动时的回正趋势、急停、切窗、拔线、进程中断、断连后保持关闭的结果。将 `feedback/capabilities.cpp` 链接 `dinput8.lib dxguid.lib` 编译后，运行 `capabilities.exe --read-only` 确认能力。切勿同时开启多个力效应用。

## 技术依据

[微软的独占访问要求](https://learn.microsoft.com/en-us/previous-versions/windows/desktop/ee416848(v=vs.85))、[单轴方向](https://learn.microsoft.com/en-us/previous-versions/windows/desktop/ee417536(v=vs.85))、[恒力的相对幅值](https://learn.microsoft.com/en-us/previous-versions/windows/desktop/ee416604(v=vs.85))、[效果参数与时长](https://learn.microsoft.com/en-us/previous-versions/windows/desktop/ee416616(v=vs.85))、[单次更新与启动](https://learn.microsoft.com/en-us/previous-versions/windows/desktop/ee417952(v=vs.85))、[停止所有效果](https://learn.microsoft.com/en-us/previous-versions/windows/desktop/ee417918(v=vs.85))、[T300 RS GT 驱动与手册](https://support.thrustmaster.com/product/t300rsgtedition/)。
