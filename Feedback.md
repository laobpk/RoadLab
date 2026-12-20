# RoadLab 1.3 力反馈实验室

打开驾驶设置中的「力反馈实验室」。测试台默认只显示波形，**不会向 T300 发送扭矩、回正、振动或其他控制指令**。页面不保存振动授权，也不在驾驶期间自动触发手柄。

## 从驾驶画面到波形

1. 正常驾驶一段路，再打开实验室。它保留本次行程最近 8 秒的有效物理步，最多 960 帧。暂停和后台时间不计入，换行程后重新记录。数据只保留在页面内存。
2. 「最近驾驶」默认停在最后一帧。拖动滑块，或点播放回看回正力矩、四轮载荷、轮胎利用率和路面激励。绿色表示向右，橙色表示向左。轮序为左前、右前、左后、右后。
3. 「连续弯道」「单侧路肩」「极限制动」是每秒 60 帧的合成示例。它们用于检查波形显示、左右轮差异和饱和提示。没有足够的驾驶样本时默认打开连续弯道。切换示例不会改变驾驶行程。
4. 「导出波形 CSV」下载所选波形。文件首列 `source` 的 `drive` 表示模拟驾驶，`bends`、`kerb`、`braking` 是合成示例。时间以秒为单位，四轮载荷为牛顿，利用率 1 表示 100%，路面激励从米换算为毫米。

## 两种反馈各自表示什么

**转向柱力矩**由车辆模型给出，以 N·m 为单位，正值向右。虚拟仪表对 ±8 N·m 范围作线性映射，超出时指针和 DI 幅值限幅，波形、峰值和原始力矩仍保留。虚拟幅值的计算为 `sign(T) × round(min(1000, 125 × abs(T)))`。此比例只用于离线校验，没有做过 T300 电机标定。微软的 [DICONSTANTFORCE](https://learn.microsoft.com/en-us/previous-versions/windows/desktop/ee416604%28v%3Dvs.85%29) 定义了 −10000 到 10000 的相对幅值，[DIEFFECT](https://learn.microsoft.com/en-us/previous-versions/windows/desktop/ee416616%28v%3Dvs.85%29) 另外描述轴、方向、增益和以微秒计的持续时间。物理转向符号和实际输出扭矩都需要后续单独测量。

**标准手柄短振**只在浏览器报告标准映射、可识别的手柄名称、至少四轴十六键、双马达振动与停止接口时提供。未知名称、已识别的方向盘及非标准映射会被排除。请先在列表中确认手柄，再点「短振 60 ms」。每次只发一个固定脉冲，低频与高频幅值分别为 0.09 和 0.14。失焦、页面隐藏、切换设备或场景、拔出设备、关闭窗口时，页面立即请求停止。浏览器、驱动和手柄是否支持此功能会影响实际表现。该测试不模拟方向盘的有向回正力。[W3C Gamepad 规范](https://www.w3.org/TR/gamepad/#gamepadhapticactuator-interface)和 [MDN 播放](https://developer.mozilla.org/en-US/docs/Web/API/GamepadHapticActuator/playEffect)与[停止](https://developer.mozilla.org/en-US/docs/Web/API/GamepadHapticActuator/reset)说明了对应的浏览器接口。

## 离线验证

在 RoadLab 目录运行下列测试。浏览器使用模拟 Gamepad，所有资源从项目目录拦截提供。检测到 Visual Studio C++ 工具链和 Windows SDK 时，还会在临时目录编译两个原生程序。测试只执行 CSV 校验器。没有 C++ 工具链时会报告跳过原生检查。

```powershell
python -X utf8 -B test_drive_feedback.py
```

如需自行检查导出的文件，可在 Visual Studio 的 x64 开发人员命令提示符中执行下列命令。替换为实际下载的 CSV 路径。

```bat
cl /nologo /std:c++17 /EHsc /utf-8 feedback\verify.cpp
verify.exe "%USERPROFILE%\Downloads\roadlab-feedback-drive.csv"
```

校验器使用 SDK 的真实结构布局，在栈上构造单个虚拟轴的恒力参数。增益固定为零，持续时间字段为 30000 微秒，轴仅作占位。它没有 DirectInput 设备调用，逐行检查时间顺序、来源、一致性、有限数值、非负载荷和利用率，并复算虚拟幅值与限幅次数。正常返回码为 0，异常为 1。CSV 是前端和离线校验器之间的数据接口，不能下发设备命令。

## 设备能力与限制

[Thrustmaster 的官方说明](https://support.thrustmaster.com/product/t300rsgtedition/)区分了 T300 的输入测试、力效测试和增益设置。Windows 读到方向和踏板，仍无法确认驱动支持哪些力效。单独的 `feedback/capabilities.cpp` 提供可选的只读能力报告。它独立于网页和模拟器，编译需链接 `dinput8.lib` 和 `dxguid.lib`。只有用户在命令行显式传入 `--read-only` 时才查询已连接的力反馈控制器，报告驱动声明的执行轴数量、恒力和参数动态更新能力。它不获取设备控制权，不创建力效，也不更改设备设置。详见微软的 [EnumEffects](https://learn.microsoft.com/en-us/previous-versions/windows/desktop/ee417884%28v%3Dvs.85%29) 和[力效属性](https://learn.microsoft.com/en-us/windows/win32/api/dinputd/ns-dinputd-dieffectattributes)。

本次已完成模拟输入、界面和离线文件校验。只读设备探测程序仅编译，未在实际硬件运行。尚未验证真实手柄短振、T300 电机方向、输出扭矩、驱动能力或硬件延迟。
