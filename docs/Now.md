# RoadLab · 现在做到哪了

2026-12-30 更新。用 [AGENT.md](../AGENT.md) 恢复协作偏好，用 `python -B -X utf8 project_state.py` 看当前版本。这里留最近的判断，过程和旧版本可从主题文档及 Git 找回。

## 我现在最想弄明白的事

**同样是右车靠近，什么时候值得收油，又该什么时候结束观察、恢复跟车？** 目前一次会做一个冻结时刻的判断。下一步我想沿同一辆车连续跟踪，把「更早发现」「不过度反应」「及时解除」放在同一个实验里。尤其要找出原本已在降速、右车从更远处并入、相机起伏造成假逼近的反例。先用这些反例挑战策略，再拿没参与开发的新行程做对照。看到更值得做的问题也可以换方向。

## 可以直接接着用的成果

| 线索 | 怎么打开 | 目前的证据与空白 |
| --- | --- | --- |
| [日常录制](../DailyCapture.md) | Z Flip5 日常模式 START / STOP，回家接 USB 后运行 RoadLab-Daily.cmd | 手机采集，电脑 4070 复核。录像时序、GPS、IMU 可用，定位会有空档。独立 OBD 版还没实车验证 |
| [右车与前车](../MergeWatch.md) | RoadLab-Watch.cmd 里切换「多车交互预测」 | 先看车道、右车和本车道前车。近远关系靠图像线索。1 秒预测有时输给匀速直推，遮挡时核对也会失效 |
| [实录影子驾驶](../RecordedShadow.md) | RoadLab-Watch.cmd 里点「首次收油」，再看随后车速 | 3 趟开发行程，16 个首次靠近时刻有 8 保持、2 收油、6 证据不足。5 个入选时刻有 4 收油、1 保持。两组重叠。制动候选仅合成样例覆盖 |
| [模拟驾驶](../README.md) | RoadLab.cmd，方向盘用 RoadLab-T300.cmd | 已有道路、导航、仿真、盲区、变道和主动超车。影子决策尚未反馈进控制器 |
| [其他会话](Handoff.md) | 赛车与手机采集各读自己的 AGENT.md | 最近整理时赛车基线 7a9d14d、采集基线 6bd9503。接口变动看实际分支，未提交实验在原地 |

## 已形成的经验

- 驾驶者重视开阔路段的效率和动作连贯，遇到遮挡、斑马线、汇入口或恶劣天气会主动留余量。希望少做无缘由的制动。对话中的偏好可用于设计实验，不能直接充当场景标签。
- [驾驶余量](../Reserve.md)、[高速超车](../Trend.md)、[盲区](../Sight.md)、[滑行](../CoastEvidence.md) 都能提供可控对照。2025 款 03 与其他年款分开。湿地制动和滑行阻力仍有假设，性能拟合够用，当前更关心决策质量。
- [迁移](../RecorderPaths.md) 已将运行所需的历史模型与样例冻结到本地。旧手机工程原位归档。新增本机复盘在 `private/Review.md`，注记在 `private/trip-notes` 与 `private/merge-notes`。这些与原片都不进仓库。

## 验证记录

功能提交 `b3450b4` 和 `a811625`。运行所需快照 228 个文件回验通过，三份 Daily 缓存键不变。早期加塞实验通过新路径重跑，输出 92 帧。86 项 Python 测试、36 项主线 JS、52 项赛车 JS 通过。Chrome 离线核对 21 次选段、两种预测时长与 51 次影子步骤切换。单独截掉未来帧复算 49 次决策结果相同，去重后 46 个时刻。上述结果只代表当前样本。OBD 联测使用合成回包。

```powershell
python -B -X utf8 recorder_snapshot.py
python -B -X utf8 probe.py --out build/workspace-probe
python -B -X utf8 -m unittest test_gpu_replay test_pull_recorder test_obd_review test_recorder_paths test_drive_vision test_coast_evidence test_stop_pairs test_trip_context test_merge_watch test_interaction test_interaction_check test_recorder_snapshot test_shadow_policy test_shadow_review
node --test test_drive_dynamics.mjs test_drive_controls.mjs test_drive_brake100.mjs test_drive_shadow.mjs
python -B -X utf8 check_obd_bridge.py
python -B -X utf8 merge_watch.py --shadow
python -B -X utf8 test_interaction_ui.py build/merge-watch/interaction.html
```

想拆题给别的会话时，参见[交接示例](Handoff.md)。
