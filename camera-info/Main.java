package local.roadlab.camerainfo;

import android.app.Activity;
import android.os.Build;
import android.os.Bundle;
import android.hardware.camera2.CameraCharacteristics;
import android.hardware.camera2.CameraManager;
import android.hardware.camera2.params.StreamConfigurationMap;
import android.graphics.ImageFormat;
import android.util.Size;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;
import android.view.View;
import org.json.JSONObject;
import org.json.JSONArray;

public final class Main extends Activity {
    private TextView result;
    private Button scan;

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        ScrollView scroll = new ScrollView(this);
        LinearLayout panel = new LinearLayout(this);
        panel.setOrientation(LinearLayout.VERTICAL);
        int pad = (int)(24 * getResources().getDisplayMetrics().density);
        panel.setPadding(pad, pad, pad, pad);
        scroll.addView(panel);
        TextView title = new TextView(this);
        title.setText("RoadLab    /    CAMERA INFO     0.7");
        title.setTextColor(0xff63ebc0);
        title.setTextSize(24);
        panel.addView(title);
        TextView note = new TextView(this);
        note.setText("仅在停车状态下操作。只查询 Android 公开的 Camera2 元数据，不打开镜头或采集画面。"
            + "列出 ID 不代表有视频读取权限，方向标签不能确定车辆上的安装位置。\n");
        note.setTextSize(17);
        panel.addView(note);
        scan = new Button(this);
        scan.setText("查询本机公开的相机信息");
        panel.addView(scan);
        result = new TextView(this);
        result.setTextIsSelectable(true);
        result.setTextSize(17);
        panel.addView(result);
        setContentView(scroll);
        scan.setOnClickListener(v -> {
            scan.setEnabled(false);
            result.setText("查询中…");
            new Thread(() -> {
                final String report = inspect();
                runOnUiThread(() -> {
                    if (isDestroyed()) return;
                    result.setText(report);
                    scan.setEnabled(true);
                });
            }).start();
        });
    }

    private String inspect() {
        try {
            CameraManager manager = getSystemService(CameraManager.class);
            if (manager == null) return "系统未提供 CameraManager。";
            String[] ids = manager.getCameraIdList();
            JSONArray devices = new JSONArray();
            for (String id : ids) {
                JSONObject item = new JSONObject().put("id", id);
                try {
                    CameraCharacteristics info = manager.getCameraCharacteristics(id);
                    item.put("lensFacing", info.get(CameraCharacteristics.LENS_FACING));
                    item.put("sensorOrientation", info.get(CameraCharacteristics.SENSOR_ORIENTATION));
                    item.put("hardwareLevel", info.get(CameraCharacteristics.INFO_SUPPORTED_HARDWARE_LEVEL));
                    StreamConfigurationMap formats = info.get(CameraCharacteristics.SCALER_STREAM_CONFIGURATION_MAP);
                    Size[] sizes = formats == null ? null : formats.getOutputSizes(ImageFormat.YUV_420_888);
                    JSONArray list = new JSONArray();
                    if (sizes != null) for (Size size : sizes) list.put(size.toString());
                    item.put("yuv420", list);
                } catch (Exception e) {
                    item.put("metadataError", e.getClass().getSimpleName());
                }
                devices.put(item);
            }
            return "可枚举相机 " + ids.length + " 个。零个仅表示当前应用未发现公开相机。\n"
                + new JSONObject().put("apiLevel", Build.VERSION.SDK_INT).put("devices", devices).toString(2);
        } catch (Exception e) {
            return "系统查询失败，未尝试打开任何相机。\n" + e.getClass().getSimpleName();
        }
    }
}
