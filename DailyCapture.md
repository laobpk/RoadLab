# Z Flip5 录制与电脑复核

## 每次出车

1. 在车停稳时打开日常版 ADAS Recorder。确认「日常采集」已勾选。车辆、支架没有变化就点一次 **START**，看到 RECORDING 即已开始。换车或调整支架时先更新记录。打开应用或接 USB 都不会启动录制。
2. 到达并停稳后点 **STOP**，等到 IDLE。手机保留视频、相机时间戳、GPS、IMU、健康记录和会话信息。日常模式使用 720p、目标 15 fps、固定对焦 0.05 D、目标曝光补偿 −1.2 EV，关闭手机推理、分析预览和锥桶实验。实际镜头和曝光以相机回读为准。
3. 用数据线接到这台已授权 ADB 的电脑，双击 [RoadLab-Daily.cmd](RoadLab-Daily.cmd)。从 2026-12-29 开始扫描已停止的日常录像，可以累积多次一起导入。导入和校验期间保持连接。处理结束后默认浏览器打开最新行程，建议使用 Chrome 或 Edge。

只导入主应用的录像。独立 OBD 试验版使用 [RoadLab-OBD.cmd](RecorderBridge.md)。两条路径都不写车辆。

## 报告怎么看

左边播放原片，右边冻结当前时刻之前最近的采样帧。每个右侧画面须通过浏览器帧时间戳核对，允许 2 ms 误差。青色框为 YOLOP 车辆候选，橙色短线为车道分割的横向采样。用左右键逐样本复核，点击时间轴或片段按钮跳转。GPS 间隔超过 1.25 秒时显示空缺。

全片约 2 Hz，GPS 选出的明显减速、高速缓降、低速提速窗口约 10 Hz。没有连续定位或典型片段时抽检中段。速度变化不能证明收油或制动，窗口未覆盖所有可能的事件。候选框与车道供离线复核，不作为训练真值。

## 看清一次动作的前后经过

点击低速提速片段时，如果能从连续 GPS 找到此前的减速和至少 8 秒的近零速区间（≤ 1 km/h），页面提供减速、停车和起步的跳转按钮。即使之前的减速没有入选，仍可回看当时的原片。中途定位断开或出现另一次停车时不跨段配对。停车原因需要另外核对。

驾驶员回忆、录像与传感器复核、待验证的仿真假设分开保存。情境标签不覆盖原运动标签，也不改变仿真参数。标记的时间可以在原选段以外，点「回到」按钮返回。含局部曲线的片段可以点按曲线回看原片。亮灯和已跨线时间来自原帧复核，不能当成系统在线识别时间或驾驶员反应时间。

本机附注放在 `private/trip-notes/<行程ID>.json`，随行程单独备份。正常运行 Daily 就会更新报告。以下是虚构的格式示例。

```json
{
  "session": "20260101_100000",
  "sourceFrames": 900,
  "items": [
    {"peak": 10, "motion": "明显减速", "label": "排队", "driver": "准备右转", "marks": [[24,"进入弯道"]]},
    {"peak": 30, "window": [27,35], "label": "并线", "native": true, "detail": "观察右侧来车", "observation": "可见灯光变化", "featured": true}
  ]
}
```

已有片段使用 `analysis.json` 中准确的 `peak` 秒数和原 `title` 对应的 `motion`。补充片段用独立的 `peak` 和最长 60 秒的 `window`。启用 `native` 后，GPU 只补算该时段缺少的原帧，结果放在 `extra-frames.json`。修改文字或时间标记不需要重算整段录像。原始日志保持不变。独立的 `--focus` 报告仍使用自行指定的选段。

## 右侧并线观察

完成 Daily 后，双击 [RoadLab-Watch.cmd](RoadLab-Watch.cmd) 打开[连续跟车](RecordedShadow.md)，可以切换到实录影子驾驶、多车交互预测或[右侧并线观察](MergeWatch.md)。它在电脑上读取已有车框和本地原片，独立筛选灯光和横移片段，不需要再接手机。日常导入不会等待这项实验完成。

## 数据和重跑

- 原始行程存放在 [本机配置](RecorderPaths.md) 的 `sessions`。只读取一台已授权的 SM_F7310。只接收 STOPPED 且文件齐备的行程，临时目录逐文件比对手机端 SHA-256 后发布。跳过本地已存在的同名目录，不覆盖、不删除手机文件。留意手机剩余空间，清理前另行备份。
- 输出在 `build/gpu-trips/<行程ID>/`。保留原片相对位置，双击 `index.html` 可再次查看。缓存位于 `analysis.json`。原片和结果仅保存在本地，包含私人行程信息。不要把素材、报告或路径配置放进 Git。
- 重复执行会复用已完成的分析。若 USB 断开，重连后再双击。已导入的行程可直接运行下面的本地命令。需要强制复算时添加 `--force`，指定时间的加密采样结果保存在独立子目录。

```powershell
python -B -X utf8 gpu_replay.py --since 20261229 --open
python -B -X utf8 gpu_replay.py --session "D:/capture/20261229_193325" --focus 921 --open
```

## 本机环境

本机使用 Windows、Python 3.11、PyTorch 2.8.0+cu126、NumPy 1.26.4、PyAV 13.1.0、OpenCV 5.1.0、Android platform-tools，以及本机 `replay` 目录中的 YOLOP 权重和解码模块。保留现有 Python 环境的依赖，单独安装 GPU 运行库。若清理了 build 目录，可在 RoadLab 根目录恢复它。

```powershell
python -m pip install --no-deps --target build/gpu-env onnxruntime-gpu==1.22.0
python -B -X utf8 -m unittest test_pull_recorder test_gpu_replay test_stop_pairs test_trip_context
python -B -X utf8 test_gpu_trip_ui.py "build/gpu-trips/20261229_193325/index.html"
```

程序在推理前检查 RTX 4070、权重摘要和一次实际模型执行的卷积日志。无法确认 CUDA 时停止并保留行程。视频解码、图像缩放、框筛选、GPS 处理和写报告由 CPU 完成。网页测试另需 Playwright、Chrome 和一份实际生成的报告。
