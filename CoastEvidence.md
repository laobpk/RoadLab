# 高速松油与制动

[空路对照](http://127.0.0.1:18799/drive.html?v=120#margin) · [阵雨前视](http://127.0.0.1:18799/drive.html?v=120#raincam) · [湿路基准](http://127.0.0.1:18799/drive.html?v=120#squall)

## 先看踏板

速度表下方直接显示油门、松油滑行、制动和停车。条长对应模拟踏板信号。旧版用加速度正负着色，因此收油和踩刹车都可能显示橙色。行程导出的 `chassis.ticks` 中，`throttle`、`braking` 独立记录两个信号。

| 2025 款 03 实验 | 1.19 | 1.20 |
| --- | --- | --- |
| 驾驶余量默认 B 组，120 → 约 103 km/h | 制动峰值约 8.9% | 约 8.5 秒松油滑行 |
| 阵雨 120 → 110，110 → 100 km/h | 两次踩刹车 | 先后两次松油，行车制动为零 |
| 积水前 100 → 80 km/h | 制动峰值约 6.9% | 先松油，再补刹，峰值约 4.2% |
| 桥上出弯，前方将降限速 | 短暂回升到约 109 km/h | 直接滑行衔接下一个限速 |

表中为模拟器的空路复测。两个版本的数值都只用于对照行为。保持原车的风阻、滚阻和发动机反拖曲线。智驾估算当前挡位和坡度下的滑行减速度，按剩余距离计算需要的减速度。若滑行足够则提前收油。现有雨区预告最多 190 米，距积水段约 190 米时从 100 自然滑到 80 还需要更远的距离，所以仍会制动。

视距很短、画面失效、陡下坡或短时大幅降速时，保留原先的减速能力。其他跟车、避障、急停和弯道约束可以随时要求更强的减速度。水迹强烈时暂时保持较保守的视觉上限，降低明暗交替带来的来回补油。导出行程中的 `conditions.coastRequested` 表示规划器要求收油，可能同时存在补刹。是否真正踩刹车要读 `braking`。

## 本地历史数据对照

分析工具读取标记为 `lynkco_03` 的 ADAS Recorder 会话。每组需有 `session.json`、`gps.csv` 和 `imu.csv`。不读取经纬度列、视频或音频。原始目录只读，生成的匿名片段与图表仅放在 Git 忽略的 `build/`。模拟器不加载这些数据。

1. 使用 GPS 的定位时间 `location_elapsed_ns` 与惯性传感器的 `sensor_timestamp_ns`，按各传感器独立对齐，跳过缺帧和长间隔。定位回调时间可能晚于测量时刻。可参阅 Android 的 [Location](https://developer.android.com/reference/android/location/Location) 和 [SensorEvent](https://developer.android.com/reference/android/hardware/SensorEvent) 定义。
2. 每次行程用低于 80 km/h 的动态片段估计手机纵向、重力方向和速度信号时延，再在 80 km/h 以上的片段核对相关性。拟合不按模拟器阻力筛选，也不把加速度幅值缩放成匹配 GPS 的结果。
3. 以至少 90 km/h 开始，要求各秒速度持续下降，航向变化小，角速度低，GPS 与 IMU 的平均减速度差不超过 0.24 m/s²，且两者的秒间标准差均不超过 0.22 m/s²。同一次连续减速不重复计数。起速分组包含下界，不含上界。
4. 报告用各段起速和实际时长重新运行 2025 款 03，按巡航挡位起步。比较平路和正负 1% 坡度。每个窗口长度独立筛选，不应把不同窗口的样本数相加。

这些片段可能有轻刹、部分油门、坡度、风和换挡影响。手机安装姿态也可能变化，GPS 与 IMU 的一致性只能帮助筛掉部分异常。没有同步踏板和挡位信号，无法据此推断真实零油门、零制动的反拖曲线。未来自然行程中若有相同时间基准的油门、刹车、挡位或转速记录，优先用来识别纯收油区间。

## 复测

浏览器测试需要 Playwright、Chrome、本地服务与打包后的离线版。历史分析另需 Python 的 NumPy、pandas 和 Node.js。将 `$sessionRoot` 设为存放会话子目录的目录。

```powershell
node --test test_drive_coast_plan.mjs test_drive_weather.mjs test_drive_margin.mjs
python -B -X utf8 test_drive_margin_ui.py --drive
python -B -X utf8 test_coast_evidence.py
foreach ($duration in 5,6,7) {
    python -B -X utf8 coast_evidence.py $sessionRoot --seconds $duration
}
node coast_compare.mjs
```

用浏览器打开生成的 `build/coast-evidence.html`，可以切换速度区间、观察窗口和模拟坡度。
