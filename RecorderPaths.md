# RoadLab 的本机采集目录

基础模拟可以单独运行。实录对比、视觉推理和采集分析各自按需读取文件。四个路径相互独立，换手机端源码时，旧报告和视觉模型仍指向原来的位置。

| 本机 JSON 键 | 环境变量 | 本机用途 | 未配置时的相对路径 |
| --- | --- | --- | --- |
| `recorder` | `ROADLAB_RECORDER` | 当前 Android 项目根目录，用于检查应用清单 | `private/adas-recorder` |
| `sessions` | `ROADLAB_SESSIONS` | 采集会话的上一级目录，每组含 `session.json` | `private/sessions` |
| `reports` | `ROADLAB_REPORTS` | 历史 `reports` 目录，保留原采样时序和场景 | `private/reports` |
| `replay` | `ROADLAB_REPLAY` | 已验证的 `tools/replay`，含解码脚本和 `models` | `private/replay` |

长期配置写在 RoadLab 根目录的 `recorder.local.json`。它已被 Git 忽略。可以只填部分键，Windows 路径可用正斜杠。示例布局如下。

```json
{
  "recorder": "../capture/adas-recorder",
  "sessions": "../capture",
  "reports": "private/runtime/reports",
  "replay": "private/runtime/replay"
}
```

同名环境变量优先于本机文件。相对路径以 RoadLab 根目录为准。更改后重启 RoadLab。只将 `replay` 指向可信且与现有模型匹配的代码目录，视觉功能会执行其中的 Python 脚本。

在 RoadLab 根目录运行 `python -B -X utf8 recorder_paths.py` 可只读检查文件。它只统计直接子目录，不输出会话名、路径或轨迹，也不启动推理。文件存在不代表有有效样本或模型兼容。

`python -B -X utf8 coast_evidence.py` 默认使用配置的会话目录，显式传入目录时优先使用该参数。分析结果写入已忽略的 `build/`。

## 冻结历史回放依赖

本机整理后，手机源码和原始行程继续各自维护。回放代码、模型和必要的历史采样已固定到 `private/runtime`，日常运行不用旧手机工程。用 Python 3.11 执行 `python -B -X utf8 recorder_snapshot.py` 可只读复核文件清单、大小、时间戳、SHA-256 和三份模型摘要。清单与数据保存在一起，适合检查搬迁和误改，不能证明来源可信。换电脑时连同清单备份，保留时间戳以免 Daily 缓存失效。

从可信的历史工程重建时，源目录应包含 `tools/replay` 和 `reports`，包括场景导出模块、模型、许可、两份采样及三段回放。以下示例只在新的目标目录生成副本。先验证后再手动调整本机配置，已有目标不会被覆盖。它不备份完整历史工程或私人行程。

```powershell
python -B -X utf8 recorder_snapshot.py --freeze "D:/archive/adas-recorder" --dest private/runtime-next
python -B -X utf8 recorder_snapshot.py --dest private/runtime-next
```
