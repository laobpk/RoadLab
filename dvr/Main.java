package local.roadlab.dvr;

import android.app.*;
import android.os.*;
import android.content.*;
import android.hardware.camera2.*;
import android.graphics.Color;
import android.view.*;
import android.widget.*;
import android.provider.MediaStore;
import android.net.Uri;
import java.io.*;
import java.util.zip.*;
import java.util.*;

public class Main extends Activity {
    final Handler ui = new Handler(Looper.getMainLooper());
    final Map<String,Boolean> available = new TreeMap<>();
    LinearLayout column;
    TextView status, monitor;
    CheckBox single, background, resume;
    Spinner quota;
    Button test, loop, stop, export;
    static volatile boolean exporting;
    CameraManager manager;
    static final int[] LIMITS={256,512,1024,2048,4096,8192};
    static final int INK=0xff0c151e, MINT=0xff76e6ce;
    final CameraManager.AvailabilityCallback observer = new CameraManager.AvailabilityCallback() {
        public void onCameraAvailable(String id) { observe(id,true); }
        public void onCameraUnavailable(String id) { observe(id,false); }
    };
    void observe(String id,boolean free) {
        available.put(id,free);
        StringBuilder line=new StringBuilder("系统相机  ");
        available.forEach((key,v)->line.append("  ").append(key).append(v?" 可用":" 占用"));
        monitor.setText(line);
        Recorder.log(this,"availability id="+id+" free="+free+" recorder="+Recorder.running);
    }
    TextView label(String s,float size,int color) {
        TextView v=new TextView(this);
        v.setTextSize(size); v.setTextColor(color); v.setText(s);
        v.setPadding(0,8,0,8); column.addView(v); return v;
    }
    CheckBox option(String name) {
        CheckBox box=new CheckBox(this);
        box.setText(name); column.addView(box); return box;
    }
    Button button(LinearLayout row,String title,int color,View.OnClickListener click) {
        Button b=new Button(this); b.setText(title); b.setTextColor(INK);
        b.setBackgroundTintList(android.content.res.ColorStateList.valueOf(color));
        b.setOnClickListener(click);
        row.addView(b,new LinearLayout.LayoutParams(0,-2,1)); return b;
    }
    public void onCreate(Bundle bundle) {
        super.onCreate(bundle);
        ScrollView scroll=new ScrollView(this);
        column=new LinearLayout(this); column.setOrientation(LinearLayout.VERTICAL);
        int p=(int)(18*getResources().getDisplayMetrics().density);
        column.setPadding(p,p,p,p*2); scroll.setBackgroundColor(INK);
        scroll.addView(column); setContentView(scroll);
        label("ROADLAB    /    四路记录仪",23,MINT);
        monitor=label("监听相机可用状态，未请求取流",16,Color.WHITE);
        label("仅限停车验证。打开原车功能前先停止录像，未验证相机优先级。本人录像也会显示占用。",14,0xffe9c883);
        LinearLayout row=new LinearLayout(this); column.addView(row);
        test=button(row,"试录 30 秒",MINT,v->start(false));
        loop=button(row,"循环录制",0xffa9cffa,v->start(true));
        stop=button(row,"停止",0xffffa58f,v->halt());
        status=label("",16,Color.WHITE);
        label("视频总上限 · 所有通道共享，超额先删最早封存的片段",14,0xffa2b7c6);
        quota=new Spinner(this);
        List<String> sizes=new ArrayList<>();
        for(int n:LIMITS)sizes.add(n+" MiB");
        quota.setAdapter(new ArrayAdapter<>(this,android.R.layout.simple_spinner_dropdown_item,sizes));
        quota.setSelection(getPreferences(0).getInt("quota",2)); column.addView(quota);
        single=option("单路诊断（只打开首个可见相机）");
        background=option("循环录制时允许切到后台（通知栏可停止）");
        resume=option("循环录制意外断开后，全部可用 5 秒再尝试一次");
        export=new Button(this);export.setText("导出每路最新 3 段及日志到下载目录");
        export.setOnClickListener(v->{
            if(exporting||Recorder.running)return;
            new AlertDialog.Builder(this).setTitle("导出到共享下载目录")
                .setMessage("ZIP 含车外影像和相机事件日志，其他有权限的应用可能读取。副本不计入循环上限，使用后请及时移走。")
                .setNegativeButton("取消",null).setPositiveButton("导出",(dialog,which)->{
                    if(exporting||Recorder.running)return;
                    exporting=true;Recorder.status="正在导出…";
                    new Thread(this::exportRecent,"export").start();
                }).show();
        });
        column.addView(export);
        label("Camera2  ·  AVC / MP4  ·  约 10 秒分段  ·  不录音\nAndroid/data/local.roadlab.dvr/files/roadlab",14,0xffa2b7c6);
        manager=getSystemService(CameraManager.class);
        manager.registerAvailabilityCallback(observer,ui);
        ui.post(refresh);
    }
    final Runnable refresh=new Runnable(){
        public void run(){
            boolean busy=Recorder.running||exporting;
            for(View v:new View[]{quota,test,loop,single,background,resume,export}) v.setEnabled(!busy);
            stop.setEnabled(Recorder.running);
            if(!Recorder.status.contentEquals(status.getText()))status.setText(Recorder.status);
            ui.postDelayed(this,350);
        }
    };
    void start(boolean continuous) {
        if(Recorder.running||exporting)return;
        if(checkSelfPermission(android.Manifest.permission.CAMERA)!=0) {
            requestPermissions(new String[]{android.Manifest.permission.CAMERA},1);
            Recorder.status="授权后请再次点击录制。";return;
        }
        int index=quota.getSelectedItemPosition();
        getPreferences(0).edit().putInt("quota",index).apply();
        Intent i=new Intent(this,Recorder.class)
            .putExtra("limit",LIMITS[index]).putExtra("single",single.isChecked())
            .putExtra("loop",continuous).putExtra("resume",continuous && resume.isChecked())
            .putExtra("bg",continuous && background.isChecked());
        Recorder.foregroundOnly=!i.getBooleanExtra("bg",false);
        Recorder.running=true; Recorder.status="正在检查相机与存储…";
        try { startForegroundService(i); }
        catch(RuntimeException e) {Recorder.running=false;Recorder.status=e.toString();}
    }
    void exportRecent(){
        Uri uri=null;
        ContentResolver cr=getContentResolver();
        try{
            File root=getExternalFilesDir(null);
            if(root==null)throw new IOException("存储不可用");
            File dir=new File(root,"roadlab");
            File[] files=dir.listFiles();
            if(files==null)throw new IOException("暂无日志或录像");
            Arrays.sort(files,Comparator.comparing(File::getName).reversed());
            int[] count=new int[4];
            List<File> selected=new ArrayList<>();
            long size=0;
            for(File f:files){
                String n=f.getName();
                if(n.matches(Ring.NAME+"[.]mp4")){
                    int id=n.charAt(n.length()-5)-'0';
                    if(count[id]++>=3)continue;
                }else if(!n.equals("events.log")&&!n.equals("previous.log"))continue;
                selected.add(f);size+=f.length();
            }
            if(selected.isEmpty())throw new IOException("暂无数据");
            if(dir.getUsableSpace()<Ring.MARGIN+size+Ring.MB)throw new IOException("导出空间不足");
            ContentValues values=new ContentValues();
            String name="RoadLab-"+System.currentTimeMillis()+".zip";
            values.put(MediaStore.Downloads.DISPLAY_NAME,name);
            values.put(MediaStore.Downloads.MIME_TYPE,"application/zip");
            values.put(MediaStore.Downloads.IS_PENDING,1);
            uri=cr.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI,values);
            if(uri==null)throw new IOException("下载目录不可写");
            try(ZipOutputStream zip=new ZipOutputStream(new BufferedOutputStream(cr.openOutputStream(uri)))){
                zip.setLevel(0);
                byte[] buf=new byte[65536];
                for(File f:selected){
                    zip.putNextEntry(new ZipEntry(f.getName()));
                    try(FileInputStream in=new FileInputStream(f)){
                        int n;while((n=in.read(buf))!=-1)zip.write(buf,0,n);
                    }
                    zip.closeEntry();
                }
            }
            values.clear();values.put(MediaStore.Downloads.IS_PENDING,0);
            if(cr.update(uri,values,null,null)!=1)throw new IOException("未能发布文件");
            Recorder.status="已导出 Download/"+name;
        }catch(Exception e){
            if(uri!=null)try{cr.delete(uri,null,null);}catch(Exception ignored){}
            Recorder.status="导出失败 "+e;
        }finally{exporting=false;}
    }
    void halt() { stopService(new Intent(this,Recorder.class)); }
    public void onPause(){
        if(Recorder.running && Recorder.foregroundOnly) halt();
        super.onPause();
    }
    public void onDestroy(){
        manager.unregisterAvailabilityCallback(observer); ui.removeCallbacksAndMessages(null);
        super.onDestroy();
    }
}
