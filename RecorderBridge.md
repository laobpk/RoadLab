# 从 Z Flip5 到 RoadLab

## 日常分工

| 内容 | 唯一维护位置 | 交接方式 |
| --- | --- | --- |
| 手机上的相机、GPS、IMU、蓝牙、时间戳和导出 | [ADAS Recorder](https://github.com/laobpk/adas_recorder) 的 Android 工程 | 一次行程一个目录或 ZIP |
| 仿真、智驾、驾驶风格、实录分析 | RoadLab | 只读行程，输出放在 `build/` |
| 真实录像和轨迹 | 两个 Git 仓库外的私人目录 | 保留原文件，按行程 ID 归档，另行备份 |
| 历史视觉模型和报告 | [本机配置](RecorderPaths.md)中的 `replay`、`reports` | 本机已将所用文件冻结到 `private/runtime`，可独立校验 |

两个项目各自提交和发布。换电脑时先恢复两个仓库、工作树和私人数据，再设置 `recorder.local.json`。本机的 VS Code 多根工作区 `RoadLab-Recorder.local.code-workspace` 同时打开智驾、手机采集和赛车。该工作区及路径配置均由 Git 忽略。Git 备份只覆盖已提交的内容，视频、模型和本地配置应另存。另见[多会话交接](docs/Handoff.md)。

## 平时开车

使用原安装包的「日常采集」模式。换车或移动支架时更新车辆和安装位置。手机只采集，回家后使用 [RoadLab-Daily.cmd](DailyCapture.md) 走 USB 增量导入和离线视觉复核。无需先导出 ZIP。

## 第一次试用独立 OBD 版

1. 车修好后，在停车状态打开 `ADAS Recorder · OBD`，选择实际车辆和安装位置。经典蓝牙先在系统配对，再点「已配对串口」。低功耗蓝牙点「查找 BLE」。只选自己的 ELM 兼容设备。选择会保留，点「关闭」可取消。
2. 初次可以取消 `Record video`，录约一分钟即可检查链路。等 STOP 保存完成，使用「录制文件 / 导出」取得 ZIP。无法连接也保留这次结果，连接事件能帮助定位问题。
3. 在电脑双击 `RoadLab-OBD.cmd` 选择该 ZIP。也可将 ZIP 或包含 `session.json` 的解压目录拖到启动文件上。程序只读取元数据和需要的 CSV。ZIP 内的相应文件在临时目录处理，结束后清理，不解包视频。大文件可使用手动解压的目录。单次复核默认更新 `build/obd/index.html` 和 `summary.json`。想分别留档可用 `--out` 指定各自目录。
4. 做多次行程对比时，将需要的行程按原目录名解压到 `sessions` 下，保留各自的 `session.json`。同名先核对，避免覆盖。历史 GPS / IMU 片段分析仍由 [coast_evidence.py](CoastEvidence.md) 完成。OBD 复核不会改变车辆参数或训练驾驶风格。

## 怎样判断数据能否用

先看连接事件。缺权限、蓝牙关闭、设备不可用、协议不支持和车辆无有效回复分别记录。连接成功仅表示已建立蓝牙通路。车辆支持位图和实际有效回复分开显示，不把缺失写成 0。若踏板只有一次有效回复，可能只是初次探测，需要查看该通道的持续覆盖。

全程 Hz 包含建连和掉线，适合判断一次行程实际拿到多少数据。同连接 Hz 仅使用同一次连接内相邻有效回包的时间差。往返延迟包含链路和适配器处理时间。时间戳覆盖只检查附近是否有同一手机时钟下的 GPS 和 IMU 样本。长空档内不推算踏板动作。节气门单独记录，未采集制动信号，不能判断驾驶员有没有踩刹车。

## 开发与复现

当前兼容 ADAS Recorder 的 `obdSchema=1`，CSV 表头为 `sent_ns,received_ns,connection,pid,signal,value,unit,status`。时间为手机单调时钟纳秒。只有数据行 `status=ok` 才计入有效样本。连接编号在重试时递增。历史会话无需迁移。

```powershell
python -B -X utf8 recorder_paths.py
python -B -X utf8 obd_review.py --demo
python -B -X utf8 obd_review.py "D:/Trips/20260101_120000.zip" --out build/obd/test01
python -B -X utf8 -m unittest test_recorder_paths test_obd_review
python -B -X utf8 check_obd_bridge.py
```

复核使用 Python 3.10 以上标准库。双击选文件还需要 Tk。最后一条命令需要 JDK 17 或更高版本，会编译并运行 `recorder` 指向的 Java 源码，请只指向信任的仓库。它使用模拟串口和真实采集循环，验证权限拒绝、重连、通道切换、阻塞停止以及 ZIP 与原目录结果一致。生成的 `build/obd/bridge/index.html` 只代表软件测试。

每次改动采集格式时在两边同步更新版本、示例和测试，优先保留旧格式读取能力。先运行两仓联测，再记录双方提交号。
