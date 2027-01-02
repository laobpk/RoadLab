# RoadLab · 现在做到哪了

2027-01-02 更新。用 [AGENT.md](../AGENT.md) 恢复协作偏好，用 `python -B -X utf8 project_state.py` 看当前版本。外部意见见[评审与建议](reviews/README.md)。这里留最近的判断，过程和旧版本可从主题文档及 Git 找回。

## 我现在最想弄明白的事

**观察更远之后，哪些动作真能做到又快又稳？** 用户强调分清单辆慢车、前方拥堵和视野受限。先查接触和急停余量，再看行程、踏板和车速起伏。1.21 的新策略只在「远处车流」实验页运行。已发现的反例是干地 55 米、前车一秒就恢复时，可见车队使制动峰值从 0.37% 增到 3.61%，少走约 3.1 米。下一步想让远车与近车的减速时机、持续时间独立变化，加入短时丢帧、观测延迟和邻车误配。保留持续减速和突然急停来约束优化，尤其要看让快车期间有没有提前花掉原车道的急停余量。

用户提醒过示廓灯、坏灯、接线异常和频繁点刹。灯光只提示复核，不直接决定动作，没亮也不能抵消风险证据。五趟的 35 次去重接近提示里，8 次邻车同步接近，只有 4 次该邻车四帧都有严格的车道投影支持。提示帧没有同道第二辆车候选，全程仅 20 帧有候选，均需外推标线，没有连续两帧支持。不要从单目漏检推断道路畅通。优先探索相邻车流能否提供独立证据。

## 可以直接接着用的成果

| 线索 | 怎么打开 | 目前的证据与空白 |
| --- | --- | --- |
| [远处车流](../Ahead.md) | RoadLab-Ahead.cmd 或选路线 → 远处车流 | 同一个近车脚本，四场景同一时刻切换。2025 款 98 米干地看见两道降速时提前 1.35 秒滑行，制动峰值 10.57% → 3.75%。只是仿真，模型直接取得可见目标速度和覆盖范围 |
| [高速跟车对照](../Pace.md) | RoadLab-Pace.cmd 或选路线 → 高速跟车对照 | 仅在实验中用滑行优先。2025 款、干湿、50–75 米，短暂减速有制动的从 14/52 降至 6/52。持续减速有 7 组制动峰值变重。使用仿真速度，未接实车 |
| [接近后复核](../DailyCapture.md#视觉线索和事后核对) | 车流预判 → 同趟对照 → 揭开后 6 秒。点紫色柱或同降幅按钮 | 原有 35 次提示中，前车框先大后小 2 次、持续变大 3 次、横移干扰 13 次、同车证据中断 17 次。两次先大后小的轨迹相连，可能是同一次跟车。像素变化不能直接换算成距离 |
| [日常录制](../DailyCapture.md) | Z Flip5 日常模式 START / STOP，回家接 USB 后运行 RoadLab-Daily.cmd | 手机采集，电脑 4070 复核。录像时序、GPS、IMU 可用，定位会有空档。独立 OBD 版还没实车验证 |
| [全程通行](../DailyCapture.md#看平常的一分钟) | Daily 顶部「全程通行」或 RoadLab-Flow.cmd，点「同位并看」 | 5 趟开发行程约 4 小时 51 分钟，常规采样 34,916 帧。21 段稳速多车分钟中，18 段完全在原重点外，16 段能匹配另日同向轨迹。出画只能提供相对运动线索，GPS 不能判道路等级 |
| [车流预判](../DailyCapture.md#车流预判) | 全程通行 → 车流预判。固定路段自动按另日匹配，切到同趟对照可以先遮住未来 | 5 趟符合速度条件的 3,653 个时刻里，2,325 个证据不足。去重后 35 次接近提示，12 次随后检出标线过轴，9 次陀螺仪方向相符。视觉先于偏转 2 次、相近 5 次、晚 2 次。偏转只作事后检查。固定样本与同趟检验均为探索性对照 |
| [灯光变化](../DailyCapture.md#从三处灯区寻找更早的提示) | 车流预判 → 灯光变化，切换新增亮斑与待核原片 | 77 次候选，64 次有局部新亮斑，13 次待核。前车 42 次中，当时已有同车接近提示 2 次，之后才有 20 次，未匹配到 20 次。后续定位完整 41 次，其中 25 次本车回落不到 8 km/h。门槛用这五趟开发，缺独立真值 |
| [右车与前车](../MergeWatch.md) | RoadLab-Watch.cmd 里切换「多车交互预测」 | 先看车道、右车和本车道前车。近远关系靠图像线索。1 秒预测有时输给匀速直推，遮挡时核对也会失效 |
| [连续跟车](../RecordedShadow.md) | RoadLab-Watch.cmd 直接打开，点时间轴、GPS 或「少一帧检测」 | 5 趟共 18 段，10 段触发收油，3 段确认恢复，7 段未确认。人工单帧漏检下，短时记忆让两段额外延迟从 1.80 秒降到 0.47 秒，另一段车道证据中断回退到 2.73 秒。真实遮挡、换车还缺验证 |
| [实录影子驾驶](../RecordedShadow.md) | 从连续跟车右上切回单帧判断，再点「首次收油」 | 单帧策略与连续策略的采样时刻和证据要求不同。制动候选仅合成样例覆盖，目前没有真实踏板信号 |
| [模拟驾驶](../README.md) | RoadLab.cmd，方向盘用 RoadLab-T300.cmd | 已有道路、导航、仿真、盲区、变道和主动超车。[前车灯光与运动](../Trend.md#前车灯光与运动分开测试)已拆开，控制器用模拟速度变化，故障可在脚本里注入。影子决策尚未反馈进控制器 |
| [其他会话](Handoff.md) | 赛车与手机采集各读自己的 AGENT.md | 最近整理时赛车基线 7a9d14d、采集基线 6bd9503。接口变动看实际分支，未提交实验在原地 |

## 已形成的经验

- 驾驶者重视开阔路段的效率和动作连贯，遇到遮挡、斑马线、汇入口或恶劣天气会主动留余量。希望少做无缘由的制动。对话中的偏好可用于设计实验，不能直接充当场景标签。
- [驾驶余量](../Reserve.md)、[高速超车](../Trend.md)、[盲区](../Sight.md)、[滑行](../CoastEvidence.md) 都能提供可控对照。2025 款 03 与其他年款分开。湿地制动和滑行阻力仍有假设，性能拟合够用，当前更关心决策质量。
- [迁移](../RecorderPaths.md) 已将运行所需的历史模型与样例冻结到本地。旧手机工程原位归档。新增本机复盘在 `private/Review.md`，注记在 `private/trip-notes` 与 `private/merge-notes`。这些与原片都不进仓库。

## 验证记录

182 项 Python 和 246 项主线驾驶 JS 测试通过。远处车流 98 对持续减速回放，制动峰值均降低、最低模型余量均未下降，30 秒行程最多少约 0.035 米。另测 96 组观测组合最低模型余量 2.04 米，400 组早期及 108 组稍晚急停无接触。原高速跟车 588 组压力测试无接触，最低模型余量 1.10 米。Chrome 核对本机与离线两种实验页，实录核对 35 次观测说明揭开前后一致、77 处灯区、92 次选段和 68 次隐藏未来。此前仍保留湿地短距碰撞负例。

```powershell
python -B -X utf8 recorder_snapshot.py
python -B -X utf8 probe.py --out build/workspace-probe
python -B -X utf8 -m unittest test_gpu_replay test_pull_recorder test_obd_review test_recorder_paths test_drive_vision test_coast_evidence test_stop_pairs test_trip_context test_merge_watch test_interaction test_interaction_check test_recorder_snapshot test_shadow_policy test_shadow_review test_follow_replay test_follow_report test_traffic_flow test_flow_route test_flow_anticipation test_flow_anchors test_flow_lateral test_flow_yaw test_distance_context test_lamp_signal test_flow_release test_flow_visibility
python -B -X utf8 flow_report.py --lights
python -B -X utf8 test_flow_ui.py build/gpu-trips/flow.html
python -B -X utf8 test_anticipation_ui.py build/gpu-trips/anticipation.html
node --test --test-concurrency=4 (Get-ChildItem -File -Filter 'test_drive_*.mjs').Name
node test_drive_pace.mjs --stress
node test_drive_ahead.mjs --stress
python -B -X utf8 drive_package.py
python -B -X utf8 test_drive_pace_ui.py --drive
python -B -X utf8 test_drive_ahead_ui.py --drive
python -B -X utf8 check_obd_bridge.py
python -B -X utf8 merge_watch.py --follow
python -B -X utf8 test_follow_ui.py build/merge-watch/follow.html
python -B -X utf8 test_interaction_ui.py build/merge-watch/interaction.html
```

想拆题给别的会话时，参见[交接示例](Handoff.md)。
