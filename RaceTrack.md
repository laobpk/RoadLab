# RoadLab Racing · 纽博格林北环

本赛道按[纽博格林官方全圈计时路线](https://www.nuerburgring.de/info/nuerburgring/records?locale=en)设置，在 T13 同一条线起计和停表，顺时针跑满 20.832 km。起终点取 [Start-Ziel T13](https://www.openstreetmap.org/node/344795876) 在平滑中心线上的最近位置。轨迹与海拔表随项目提供，驾驶、回放和遥测均可离线使用。

## 赛道数据

| 项目 | 本版数值与处理方式 |
| --- | --- |
| 路线 | 1,067 个 OpenStreetMap 节点，按单向赛道首尾相接。跳过维修区、GP 赛道和连接匝道 |
| 位置 | 以北纬 50.3378295°、东经 6.9507701° 为投影中心，采用 WGS84 方位等距投影 |
| 距离 | 周期三次样条、6 m 标准差高斯平滑，再按水平弧长等距重采样。平面坐标等比放大约 0.307% 对齐官方全圈里程 |
| 宽度 | OSM 的道路全宽标签约 7–12 m。段间用 14 m 标准差高斯平滑过渡 |
| 路段 | 相邻同名段合并，Döttinger Höhe 包含直道前的短桥。共 42 段，段界用于定位 |
| 高程 | 德国莱茵兰-普法尔茨州 DGM1，21 幅 2025 年 1 m 格网。中心线约 334.8–627.4 m，累计爬升约 521 m |

高程取自缩放前的中心线，按 ETRS89 / UTM 32N 坐标在格网上做双线性插值。裸地模型记录的是桥下地表，五段跨桥处按两侧引道插值补回桥面，再沿里程做 6 m 标准差高斯平滑。处理后的纵坡约为 −14.1% 至 +15.4%。

第一阶段使用水平横断面，Karussell 等弯道的倾斜路面尚未模拟。位置、宽度、桥面和坡度均有近似，未逐弯测绘路肩、护栏或路面细节，游戏圈速不具备实车认证精度。

「独立轮速」按每个轮子的位置区分铺装带和草地。白线外侧还有约 62 cm 窄带，到外边缘按 245 mm 胎宽平滑过渡，单侧轮先上草时会先损失抓地力。草地采用横向摩擦系数 0.62 相对当前轮胎的缩放近似。车身中心越界时仍整车增加阻力、启用粗糙路面并判当前圈无效。

开启工程调校的「动态悬架」时，四个车轮独立采样红白路肩。[显示网格](web/race/circuit.js)和[接触高度](web/race/track.js)复用同一份 2 米分段表。斜面从沥青边线内侧 6 cm 开始，到边线外 62 cm 处升至 62 mm。物理高度在外缘用 24 cm 过渡，在升高路肩的首尾用 50 cm 过渡。轮心位置由车身朝向、轴距、轮距和局部曲率估算，未计算完整接地印迹。常规模式和原工程分组保持原先的路面模型。驶出判罚仍以车身中心为准。

## 模块约定

[`web/race/track.js`](web/race/track.js) 导出 `LENGTH`、`SECTIONS` 和 `sample(s, r = 0)`。表中每 4 m 一个采样点，加载时以周期三次插值构建每米道路数据，随后复用 [`drive_express.js`](web/drive_express.js) 的 `roadFrame` 求任意里程的切线与横向位置。

* `s` 按水平里程计，单位为米，可传入负值或多圈累计值。返回值按全圈长度取模。横向偏移 `r` 向驾驶员右侧为正。
* `x` 向东、`z` 向南、`y` 为海拔，均以米计。`grade` 为高程对里程的变化率。`width` 为路面全宽。`name` 为当前路段名。
* `yaw` 从北向东顺时针增加，`k` 以右弯为正。`heading` 使用 `atan2(dx, dz)`，对应的 `curvature` 以左弯为正。角度单位为弧度，曲率单位为 1/m。
* 还原投影平面位置时，将 `[x, -z]` 除以 `nordschleife.js` 内的 `origin.scale`。刻度缩放不作用于宽度和海拔。

## 检查与重建

运行 `node test_race_track.mjs` 可离线检查整圈站距、切向、坡度、横向偏移、绕行方向、路段切换、跨圈连续性及地标。

仅在更新数据时才需要联网重建。建议在独立 Python 3.11 环境中运行以下命令。

```powershell
python -m pip install numpy scipy Pillow pyproj requests
python race_track.py
node test_race_track.mjs
```

[`race_track.py`](race_track.py) 通过 Overpass 获取 2026-12-23 11:20 UTC 的 OSM 快照，按需读取州测绘局 2025 年 DGM1 GeoTIFF。下载结果缓存于 `build/racegeo/`。若上游替换瓦片年份，请先核对[官方 DGM1 数据目录](https://geoshop.rlp.de/opendata-dgm1.html)和投影，再更新脚本并重新检查桥面与坡度。更新中心线或路段参数时，请同步检查历史幽灵及遥测版本的兼容性。

## 数据署名与许可

* [中心线、路段和宽度数据](web/race/nordschleife.js) 来自 [© OpenStreetMap contributors](https://www.openstreetmap.org/copyright)。本项目按 [Open Database License 1.0](https://opendatacommons.org/licenses/odbl/1-0/) 提供处理后的道路数据库。
* [高程数据](web/race/elevation.js) 来自 [DGM1 Rheinland-Pfalz](https://geoshop.rlp.de/opendata-dgm1.html)。© GeoBasis-DE / LVermGeoRP 2026, [dl-de/by-2-0](https://www.govdata.de/dl-de/by-2-0), [www.lvermgeo.rlp.de](https://www.lvermgeo.rlp.de/) [Daten bearbeitet]。
