# RoadLab · 现在做到哪了

2026-12-30 更新。用 [AGENT.md](../AGENT.md) 恢复协作偏好，用 `python -B -X utf8 project_state.py` 看当前版本。这里留最近的判断，过程和旧版本可从主题文档及 Git 找回。

## 我现在最想弄明白的事

**一次漏检，应该忘掉多少历史？** 现在能连续跟踪右车，区分收油、减弱、跟随对象接替和恢复。只删去恢复前一帧的目标框，3 个开发片段都重新积累了证据，恢复推迟约 1.80 至 2.73 秒。我想做一组短暂漏检和真实遮挡的对照，看看能否保留部分历史，同时避免在丢失身份、第三辆车插入或突然逼近时提前解除。另一个值得做的题目是分清本车变道与邻车横移。新行程尽量在未调参时先留一次基线。题目可以随发现改变。

## 可以直接接着用的成果

| 线索 | 怎么打开 | 目前的证据与空白 |
| --- | --- | --- |
| [日常录制](../DailyCapture.md) | Z Flip5 日常模式 START / STOP，回家接 USB 后运行 RoadLab-Daily.cmd | 手机采集，电脑 4070 复核。录像时序、GPS、IMU 可用，定位会有空档。独立 OBD 版还没实车验证 |
| [右车与前车](../MergeWatch.md) | RoadLab-Watch.cmd 里切换「多车交互预测」 | 先看车道、右车和本车道前车。近远关系靠图像线索。1 秒预测有时输给匀速直推，遮挡时核对也会失效 |
| [连续跟车](../RecordedShadow.md) | RoadLab-Watch.cmd 直接打开，点时间轴、GPS 或「少一帧检测」 | 3 趟开发行程共 16 段，10 段触发收油，3 段确认恢复，7 段未确认。重点 5 段是子集，4 段收油，3 段确认恢复。每段最多 14 秒，跟丢不等于一直收油 |
| [实录影子驾驶](../RecordedShadow.md) | 从连续跟车右上切回单帧判断，再点「首次收油」 | 单帧策略与连续策略的采样时刻和证据要求不同。制动候选仅合成样例覆盖，目前没有真实踏板信号 |
| [模拟驾驶](../README.md) | RoadLab.cmd，方向盘用 RoadLab-T300.cmd | 已有道路、导航、仿真、盲区、变道和主动超车。影子决策尚未反馈进控制器 |
| [其他会话](Handoff.md) | 赛车与手机采集各读自己的 AGENT.md | 最近整理时赛车基线 7a9d14d、采集基线 6bd9503。接口变动看实际分支，未提交实验在原地 |

## 已形成的经验

- 驾驶者重视开阔路段的效率和动作连贯，遇到遮挡、斑马线、汇入口或恶劣天气会主动留余量。希望少做无缘由的制动。对话中的偏好可用于设计实验，不能直接充当场景标签。
- [驾驶余量](../Reserve.md)、[高速超车](../Trend.md)、[盲区](../Sight.md)、[滑行](../CoastEvidence.md) 都能提供可控对照。2025 款 03 与其他年款分开。湿地制动和滑行阻力仍有假设，性能拟合够用，当前更关心决策质量。
- [迁移](../RecorderPaths.md) 已将运行所需的历史模型与样例冻结到本地。旧手机工程原位归档。新增本机复盘在 `private/Review.md`，注记在 `private/trip-notes` 与 `private/merge-notes`。这些与原片都不进仓库。

## 验证记录

当前连续跟车在 3,376 个原始帧时刻重放。102 项 Python 测试通过，Chrome 离线覆盖 21 次选段、两个速度与 6 次漏检对照入口。抽查 82 处截掉未来画面重算，已有判断相同。结果仅代表开发样本。早期快照和单帧版本为 `b3450b4`、`a811625`，迁移时已验证 228 个依赖、36 项主线 JS、52 项赛车 JS 和合成 OBD 联测。

```powershell
python -B -X utf8 recorder_snapshot.py
python -B -X utf8 probe.py --out build/workspace-probe
python -B -X utf8 -m unittest test_gpu_replay test_pull_recorder test_obd_review test_recorder_paths test_drive_vision test_coast_evidence test_stop_pairs test_trip_context test_merge_watch test_interaction test_interaction_check test_recorder_snapshot test_shadow_policy test_shadow_review test_follow_replay test_follow_report
node --test test_drive_dynamics.mjs test_drive_controls.mjs test_drive_brake100.mjs test_drive_shadow.mjs
python -B -X utf8 check_obd_bridge.py
python -B -X utf8 merge_watch.py --follow
python -B -X utf8 test_follow_ui.py build/merge-watch/follow.html
python -B -X utf8 test_interaction_ui.py build/merge-watch/interaction.html
```

想拆题给别的会话时，参见[交接示例](Handoff.md)。
