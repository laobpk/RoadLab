# 马牌 MC7 和 SC7 的干湿地测试

两期 ABV 车比得的四轮 ABS 测试都给出了从 100 km/h 到静止的平均制动距离。湿沥青上的水膜厚度均为 0.7 mm，见 [2024 年 04:34](https://www.bilibili.com/video/BV1G2DdY2Eor/?t=274) 和 [2026 年 06:05](https://www.bilibili.com/video/BV1Mdhi68Ecc/?t=365)。表内链接跳转至相应视频片段。

| 轮胎与规格 | 干地 | 湿地 | 多用距离 | 增幅 | 湿地等效减速度 |
| --- | ---: | ---: | ---: | ---: | ---: |
| [2024 MaxContact MC7](https://www.bilibili.com/video/BV1G2DdY2Eor/?t=67) · 235/45 R18 98Y | [33.42 m](https://www.bilibili.com/video/BV1G2DdY2Eor/?t=503) | [43.95 m](https://www.bilibili.com/video/BV1G2DdY2Eor/?t=287) | 10.53 m | 31.5% | 8.78 m/s² |
| [2026 SportContact 7](https://www.bilibili.com/video/BV1Mdhi68Ecc/?t=1102) · 245/40 R19 98 XL Y | [33.32 m](https://www.bilibili.com/video/BV1Mdhi68Ecc/?t=158) | [41.25 m](https://www.bilibili.com/video/BV1Mdhi68Ecc/?t=375) | 7.93 m | 23.8% | 9.35 m/s² |

后面三列由各自当期的成绩计算。增幅为湿地距离除以干地距离再减一。等效减速度取 (100 ÷ 3.6)² ÷ (2 × 湿地距离)，表示以恒定减速度刹停同样距离所需的数值，无法由此单独辨识轮胎摩擦系数、建压时间或 ABS 调节曲线。

## 在 RoadLab 里对照

打开[百公里制动](http://127.0.0.1:18799/drive.html?v=118#stop100)，选择 MC6 湿地假设，再点 MC7 或 SC7。时间轴会跳到模拟车湿地全刹时最接近该距离的一帧，采样频率为 60 Hz。如果模拟车已经停住，显示提前刹停的距离。点击参考点不会更换轮胎。

![在实验室对照实测距离和模拟车余速](docs/tyres.jpg)

2025 款领克 03 的 MC6 干地标定点为 31.57 m。根据车主建议，薄水膜下的仿真距离可设为增加 30% 或 35%，默认采用较长的 42.62 m。低附着工况的 61.97 m 保留给积水压力测试。两期视频的轮胎规格、测试年份均不同，具体测试车型、温度、胎压和磨损程度未全部核实。不能据此对两条轮胎作跨期排名或推定 MC6 实车湿地成绩。详见[动力与制动对照](Performance.md)。

## 单独记录的积水、操控和滚阻数据

SC7 全部数值可在 [18:22 成绩总表](https://www.bilibili.com/video/BV1Mdhi68Ecc/?t=1102)复核。直线水滑试验记录前轮滑移率超过 15% 时的速度，横向水滑试验记录指定速度区间内的平均剩余横向加速度。两者均不能作为实际道路的安全车速依据。

| 项目与条件 | MC7 | SC7 |
| --- | ---: | ---: |
| 直线水滑 · 积水 9 mm | [75.6 km/h](https://www.bilibili.com/video/BV1G2DdY2Eor/?t=728) | [74.8 km/h](https://www.bilibili.com/video/BV1Mdhi68Ecc/?t=637) |
| 横向水滑 · 积水 5 mm，60–90 km/h | [2.92 m/s²](https://www.bilibili.com/video/BV1G2DdY2Eor/?t=835) | [3.19 m/s²](https://www.bilibili.com/video/BV1Mdhi68Ecc/?t=727) |
| 湿地绕圆 · 内径 57.5 m，平均圈时 | [11.38 s](https://www.bilibili.com/video/BV1G2DdY2Eor/?t=925) | [11.75 s](https://www.bilibili.com/video/BV1Mdhi68Ecc/?t=847) |
| 湿地操控赛道均速 | [79.28 km/h](https://www.bilibili.com/video/BV1G2DdY2Eor/?t=187) | 83.69 km/h |
| 干地操控赛道均速 | [123.92 km/h](https://www.bilibili.com/video/BV1G2DdY2Eor/?t=444) | 125.77 km/h |
| 平滑沥青路面车内噪声 · 100 km/h | [66.4 dB(A)](https://www.bilibili.com/video/BV1G2DdY2Eor/?t=642) | [66.0 dB(A)](https://www.bilibili.com/video/BV1Mdhi68Ecc/?t=952) |
| 滚动阻力 | [8.81 kg/t](https://www.bilibili.com/video/BV1G2DdY2Eor/?t=1163) | 8.46 kg/t |

例如，MC7 的湿地操控在 0.8 mm 水膜的赛道上测试。该成绩描述整圈平均速度，不能与 0.7 mm 水膜直线制动或深积水测试共用同一个抓地参数。
