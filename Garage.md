# RoadLab 03 · 2027 款宽体造型研究

另见 [2025 冠军版运动升级包](Champion.md)。车库可在两款车之间切换，原始 CFD 算例保持单独展示。

[车库](http://127.0.0.1:18799/drive.html#garage) · [20 秒环绕视频](build/lk03/roadlab-03.mp4) · [GLB](build/lk03/RoadLab-03.glb) · [Blender 场景](build/lk03/RoadLab-03.blend)

![前侧](build/lk03/front.png)
![侧视](build/lk03/profile.png)
![后侧](build/lk03/rear.png)

## 试车

启动 [RoadLab.cmd](RoadLab.cmd)，点顶部「03 车库」。也可以双击 [RoadLab-1.4.html](build/RoadLab-1.4.html)。按住车身拖动，滚轮调整距离。选中制动灯会移到后侧观察，换漆后点「应用车漆并返回」保存到当前浏览器。离开车库后转向和制动灯由驾驶状态控制。

[车库实拍](build/lk03/garage.jpg)与上面的 Blender 灯光渲染共用一套三维几何。实时版使用近似环境反射，转向、旋转、悬架和车灯分别由仿真驱动。驾驶中的影子车只保留部分外壳和简化车轮。

## 选型与尺寸

这次选了[领克官网 2027 款全新领克 03](https://www.lynkco.com.cn/cars/new03)的红黑宽体造型和固定尾翼。按[官图四个角度](https://www.autohome.com.cn/news/202610/1317891.html)比对车顶曲线、腰线、分体灯、前轮拱导风口、贯穿式尾灯和双边排气。根据[上市尺寸](https://www.ithome.com/1/026/947.htm)设定车长 4700 mm、车身宽 1901 mm、高 1456 mm、轴距 2730 mm。车库有额外的自定义颜色。

这是一辆用截面曲线和参数化零件搭出的仿真车。外形根据照片估计，没有厂方 CAD、内饰或实测标定。轮距取 1.612 m，轮胎半径取 0.335 m，前后悬按轴距中心对称处理。悬架、质量和轮胎模型仍采用 RoadLab 的实验参数。几何坐标单位为米，车头指向 −Z，+Y 向上，+X 向右。网格含 219,054 个三角面，四只车轮共用一套轮辋和制动件。

[接触判定](Contact.md)使用带朝向和高度的简化包围体。测试读取量化后的车身顶点，在静态姿态下对比前后外缘、两侧最大宽度和车顶与包围体的差值，容差 1 mm。外后视镜不计入车身宽度。这个约束检查模型与模拟器的一致性，不能用来推断实车精度。

「原算例网格」和「压力分布」均使用旧 STL 对应的 OpenFOAM 壁面。第 500 步颜色由壁面压力插值得到，显示范围为 −1 至 +1。切换到重建车身后不显示这份压力。要验证改造后的阻力，需要准备封闭的计算几何并重新求解。更多工况和限制见[气动复核](Aero.md)。

## 重建与复验

车身脚本与旧 STL 无关，轮毂由 `lk03_wheels.py` 生成。安装 NumPy、SciPy 后在 RoadLab 目录运行。仅在更新旧风洞展示时需要重新执行第二条命令。该步骤使用[气动分析环境](Aero.md)，优先读取 `ref/lk03/` 和 `ref/lk03.stl`，缺失项仍会从 RoadLab 的上级目录查找。

```powershell
python -X utf8 -B lk03_model.py
python -X utf8 -B lk03_field.py
python -X utf8 -B drive_package.py
python -X utf8 -B test_drive_vehicle.py
```

以下命令用于渲染、录制与界面测试。后两项需启动本地 RoadLab 服务并安装 Playwright、Chrome。录制另需 FFmpeg，静帧与场景使用 Blender 5.2。脚本会覆盖对应输出文件。

```powershell
blender -b --factory-startup --python-exit-code 1 -P lk03_studio.py
python -X utf8 -B lk03_video.py --drive
python -X utf8 -B test_drive_garage.py --drive
```

