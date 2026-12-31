# RoadLab · 现在做到哪了

2026-12-31 更新。用 [AGENT.md](../AGENT.md) 恢复协作偏好，用 `python -B -X utf8 project_state.py` 看当前版本。这里留最近的判断，过程和旧版本可从主题文档及 Git 找回。

## 我现在最想弄明白的事

**哪些时候维持节奏就足够了？** 用户指出大量有参考价值的通行发生在没有明显减速的路段。全片筛选后，有两天在相近路段检出相同数量的出画候选，用时却相差约 15 秒。我想先固定一些路段的起终点，在下一趟入库前确定抽样范围，把堵车、没有超越和中途减速的对照也留下。对齐速度开始分化前几秒的前车、车道线和邻车，分清本车变道与车流变化。已有分钟是事后选出来的，通行效率的差异还不能归因于动作选择。题目可以随发现改变。

## 可以直接接着用的成果

| 线索 | 怎么打开 | 目前的证据与空白 |
| --- | --- | --- |
| [日常录制](../DailyCapture.md) | Z Flip5 日常模式 START / STOP，回家接 USB 后运行 RoadLab-Daily.cmd | 手机采集，电脑 4070 复核。录像时序、GPS、IMU 可用，定位会有空档。独立 OBD 版还没实车验证 |
| [全程通行](../DailyCapture.md#看平常的一分钟) | Daily 顶部「全程通行」或 RoadLab-Flow.cmd，点「同位并看」 | 5 趟开发行程约 4 小时 51 分钟，常规采样 34,916 帧。21 段稳速多车分钟中，18 段完全在原重点外，16 段能匹配另日同向轨迹。出画只能提供相对运动线索，GPS 不能判道路等级 |
| [右车与前车](../MergeWatch.md) | RoadLab-Watch.cmd 里切换「多车交互预测」 | 先看车道、右车和本车道前车。近远关系靠图像线索。1 秒预测有时输给匀速直推，遮挡时核对也会失效 |
| [连续跟车](../RecordedShadow.md) | RoadLab-Watch.cmd 直接打开，点时间轴、GPS 或「少一帧检测」 | 5 趟共 18 段，10 段触发收油，3 段确认恢复，7 段未确认。人工单帧漏检下，短时记忆让两段额外延迟从 1.80 秒降到 0.47 秒，另一段车道证据中断回退到 2.73 秒。真实遮挡、换车还缺验证 |
| [实录影子驾驶](../RecordedShadow.md) | 从连续跟车右上切回单帧判断，再点「首次收油」 | 单帧策略与连续策略的采样时刻和证据要求不同。制动候选仅合成样例覆盖，目前没有真实踏板信号 |
| [模拟驾驶](../README.md) | RoadLab.cmd，方向盘用 RoadLab-T300.cmd | 已有道路、导航、仿真、盲区、变道和主动超车。影子决策尚未反馈进控制器 |
| [其他会话](Handoff.md) | 赛车与手机采集各读自己的 AGENT.md | 最近整理时赛车基线 7a9d14d、采集基线 6bd9503。接口变动看实际分支，未提交实验在原地 |

## 已形成的经验

- 驾驶者重视开阔路段的效率和动作连贯，遇到遮挡、斑马线、汇入口或恶劣天气会主动留余量。希望少做无缘由的制动。对话中的偏好可用于设计实验，不能直接充当场景标签。
- [驾驶余量](../Reserve.md)、[高速超车](../Trend.md)、[盲区](../Sight.md)、[滑行](../CoastEvidence.md) 都能提供可控对照。2025 款 03 与其他年款分开。湿地制动和滑行阻力仍有假设，性能拟合够用，当前更关心决策质量。
- [迁移](../RecorderPaths.md) 已将运行所需的历史模型与样例冻结到本地。旧手机工程原位归档。新增本机复盘在 `private/Review.md`，注记在 `private/trip-notes` 与 `private/merge-notes`。这些与原片都不进仓库。

## 验证记录

125 项 Python 测试通过。Chrome 离线验证全程 21 次选段、21 个原帧框与 16 组配对，跟车 23 次选段（含重复入选）与 6 次漏检对照入口，多车交互 53 个影子判断。跟车共 3,798 帧，旧三趟 3,376 帧无干预时两分支逐帧一致，27 次漏检重放截去未来观测后前缀相同。早期快照和单帧版本为 `b3450b4`、`a811625`，迁移时已验证 228 个依赖、36 项主线 JS、52 项赛车 JS 和合成 OBD 联测。

```powershell
python -B -X utf8 recorder_snapshot.py
python -B -X utf8 probe.py --out build/workspace-probe
python -B -X utf8 -m unittest test_gpu_replay test_pull_recorder test_obd_review test_recorder_paths test_drive_vision test_coast_evidence test_stop_pairs test_trip_context test_merge_watch test_interaction test_interaction_check test_recorder_snapshot test_shadow_policy test_shadow_review test_follow_replay test_follow_report test_traffic_flow test_flow_route
python -B -X utf8 flow_report.py
python -B -X utf8 test_flow_ui.py build/gpu-trips/flow.html
node --test test_drive_dynamics.mjs test_drive_controls.mjs test_drive_brake100.mjs test_drive_shadow.mjs
python -B -X utf8 check_obd_bridge.py
python -B -X utf8 merge_watch.py --follow
python -B -X utf8 test_follow_ui.py build/merge-watch/follow.html
python -B -X utf8 test_interaction_ui.py build/merge-watch/interaction.html
```

想拆题给别的会话时，参见[交接示例](Handoff.md)。
