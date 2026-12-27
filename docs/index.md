# RoadLab 文档与模块索引

本文是仓库整理的第一步：不移动现有代码，只把当前入口、领域边界、历史记录和后续迁移顺序写清楚。`main` 当前为 1.14 稳定基线；智驾、赛车与记录端开发已分别上传到开发分支，完整提交历史保留，未上传私人行车录像、采集数据和本机配置。

## 分支地图（2026-12-27 核对）

| 分支 | 最新提交 | 内容 | 与 `main` 的关系 |
| --- | --- | --- | --- |
| `main` | `560b08d` | RoadLab 1.14 稳定版 | 基线 |
| `baseline/v1.14` | `560b08d` | 1.14 基线标记分支 | 与 `main` 同一提交 |
| `codex/roadlab-obd` | `950fb7a` | 智驾 1.15–1.20、OBD 复核、ZIP 导入与两仓联测 | 比 `main` 多 7 个提交 |
| `codex/race-hotlap` | `7a9d14d` | 北环赛道、Racing、工程调校、遥测与 T300 力反馈 | 以 `codex/roadlab-obd` 为祖先，再多 11 个提交 |

`adas_recorder` 仓库的 `codex/recorder-obd` 分支最新提交为 `c29c769`。因此赛车分支已经包含智驾分支的全部提交；后续整理应以分支关系为准，不要把赛车和智驾当成两份互不相干的快照重复合并。

## 当前入口

| 入口 | 用途 | 说明 |
| --- | --- | --- |
| [README.md](../README.md) | 当前版本说明 | 运行方式、重点场景、测试命令和项目边界 |
| [CHANGELOG.md](../CHANGELOG.md) | 版本记录 | 从 1.14 基线开始记录可复查变化 |
| [Experiments.md](../Experiments.md) | 历史实验与开发记录 | 保留版本演进和实验结论，不作为当前模块手册 |
| [Guide.md](../Guide.md) | 早期智驾仿真指南 | 历史文档，入口和参数可能已变化 |
| [Decisions.md](../Decisions.md) | 自主决策实验 | 历史实验记录，适合复盘对照设计 |

## 领域地图

| 领域 | 当前位置 | 职责 | 后续方向 |
| --- | --- | --- | --- |
| 运动与底盘 | `web/drive_dynamics.js`、`core/`、根目录动力/制动/底盘相关脚本；赛车分支另有 `web/race/driving.js`、`powertrain.js`、`tuning.js` | 车辆状态、动力、制动、轮胎与底盘响应 | 智驾 `drive_sim.js` 与赛车 `race/driving.js` 已共用 `advanceVehicle`、`vehicleSpecs` 和底盘选择；下一步把这组共用接口显式命名并加契约测试 |
| 车型 | `lk03_*.py`、`web/drive_lk03_*.js`、[Champion.md](../Champion.md)、[Performance.md](../Performance.md) | 领克 03 参数、动力、风阻、制动和测功实验 | 参数与求解器分离，避免车型逻辑散落 |
| 世界与交通 | `city*.py`、`scenarios/`、[City.md](../City.md)、[Alpine.md](../Alpine.md)、[Coast.md](../Coast.md)；赛车分支另有 `race_track.py`、`web/race/track.js`、`nordschleife.js`、`elevation.js` | 道路/赛道几何、市区/山路/高速、NPC 与场景配置 | 北环赛道已复用道路插值；后续统一道路与赛道的采样、坡度、路肩和碰撞接口 |
| 感知 | `lens_*.py`、`dashcam_*.py`、[Vision.md](../Vision.md)、[Optics.md](../Optics.md)、[Dashcam.md](../Dashcam.md) | 相机、镜头、BEV、行车记录与视觉闭环 | 输出带时间戳、噪声和延迟的观测，不直接控制车辆 |
| 规划与智驾 | `planner.py`、`decision_*.py`、[Decisions.md](../Decisions.md)、[Reserve.md](../Reserve.md)、[Merge.md](../Merge.md)、[Blind.md](../Blind.md) | 跟车、变道、放弃变道、盲区与分流决策 | 只读观测，输出目标轨迹或加速度/转向请求 |
| 控制 | `core/world.cpp` 及相关控制器 | 轨迹跟踪、纵横向约束 | 与规划接口固定后独立回归 |
| 呈现 | `web/` | WebGL 驾驶界面、HUD、地图、声音和复盘 | 只负责渲染与交互，不做物理权威计算 |
| 记录端 | `dvr/`、`camera-info/`、`frame-test/` | Android 记录、相机信息和帧测试 | 作为独立应用维护，接口和数据格式单独记录 |
| 工具 | 根目录 `*_video.py`、audit/package/calibration 脚本 | 视频生成、审计、标定、打包 | 后续迁入 `tools/`，保留兼容入口 |
| 测试 | 根目录 `test_*.py`、`test_*.mjs` | 单元、集成、UI 与场景回归 | 后续迁入 `tests/unit`、`tests/integration`、`tests/ui` |

## 共用底盘接口原则

赛道、道路智驾和人工驾驶应共用同一套车辆模型。耦合前先固定小接口：

- 运动引擎输入：方向、油门、制动、挡位/驱动模式、路面与天气、固定时间步长。
- 运动引擎输出：位置、航向、速度、加速度、横摆、轮速、载荷转移等车辆状态。
- 感知输出：带时间戳的观测、置信度、噪声和延迟说明。
- 规划输出：目标轨迹或加速度/转向请求；规划不直接修改物理状态。
- 控制负责跟踪规划，并执行曲率、加速度变化率等限制。
- 呈现层只读取状态和事件，不反向决定物理结果。

这样赛道模式可以关闭交通和感知，只用共用底盘跑圈；智驾模式在同一底盘上叠加感知、规划和控制。人工、智驾和赛道极限使用同一把车辆模型尺子。

## 导入与整理顺序

1. **冻结基线**：1.14 基线提交为 `560b08df578529a74d19cad448c365433d76b358`。后续版本变化写入 `CHANGELOG.md`。
2. **确认开发分支为事实来源**：智驾以 `codex/roadlab-obd` 为准，赛车以其后代分支 `codex/race-hotlap` 为准，记录端以 `adas_recorder/codex/recorder-obd` 为准；未提交的本机改动不纳入整理基线。
3. **清点与接口地图**：列出文件、依赖、重复实现和可共用核心，确认第一刀切在哪里。
4. **低风险迁移**：先移文档和测试，再移工具脚本；根目录启动 `.cmd` 保留兼容入口。
5. **整理 Web 内部结构**：按页面/功能分组，保持静态服务路径兼容。
6. **最后动引擎代码**：先抽接口和状态定义，再搬实现；每一步跑对应回归测试。

## 测试入口

核心回归测试需要 Node.js 22.12 或更高版本：

```powershell
node --test test_drive_reserve.mjs test_drive_pass_reserve.mjs test_drive_sight.mjs
node --test test_drive_power.mjs test_drive_brake100.mjs test_drive_dct.mjs
```

浏览器界面测试另外需要 Python Playwright、本地 Chrome 或 Edge 和已启动的完整版服务。整理迁移时，测试命令和关键场景指标应保持不变；若必须变化，在 `CHANGELOG.md` 中说明原因。
