package local.roadlab.dvr;

import android.app.*;
import android.os.*;
import android.content.*;
import android.hardware.camera2.*;
import android.util.Log;
import java.io.*;
import java.util.*;

public class Recorder extends Service {
    static volatile String status="只观察可用状态 · 未打开摄像头";
    static volatile boolean running,foregroundOnly=true;
    private final HandlerThread worker=new HandlerThread("DVR");
    Handler h;
    CameraManager manager;
    Ring ring;
    final List<Channel> streams=new ArrayList<>();
    final Set<String> free=new HashSet<>();
    String[] ids;
    boolean initialized,ending,retry,waiting,loop;
    volatile boolean cancelled;
    long deadline,readySince,lastDisplay;
    String summary="";
    static synchronized void log(Context ctx,String text) {
        Log.i("RoadLabDVR",text);
        File root=ctx.getExternalFilesDir(null);
        if(root==null)return;
        File dir=new File(root,"roadlab");
        if(!dir.isDirectory() && !dir.mkdirs())return;
        File f=new File(dir,"events.log");
        if(f.length()>=128*1024){
            File old=new File(dir,"previous.log");
            if((old.exists()&&!old.delete())||!f.renameTo(old))return;
        }
        try(FileWriter out=new FileWriter(f,true)){
            out.write(System.currentTimeMillis()+" "+SystemClock.elapsedRealtime()+" "+text+"\n");
        }catch(IOException e){Log.w("RoadLabDVR","log unavailable");}
    }
    void note(String s){log(this,s);}
    final CameraManager.AvailabilityCallback observer=new CameraManager.AvailabilityCallback(){
        public void onCameraAvailable(String id){free.add(id);}
        public void onCameraUnavailable(String id){free.remove(id);readySince=0;}
    };
    public IBinder onBind(Intent i){return null;}
    public void onCreate(){
        super.onCreate();worker.start();h=new Handler(worker.getLooper());
        manager=getSystemService(CameraManager.class);
    }
    public int onStartCommand(Intent intent,int flags,int startId) {
        if(intent==null || "STOP".equals(intent.getAction())) {stopSelf();return START_NOT_STICKY;}
        if(initialized)return START_NOT_STICKY;
        initialized=true;
        String channel="roadlab_recording";
        getSystemService(NotificationManager.class).createNotificationChannel(
            new NotificationChannel(channel,"录像状态",NotificationManager.IMPORTANCE_LOW));
        PendingIntent open=PendingIntent.getActivity(this,0,new Intent(this,Main.class),PendingIntent.FLAG_IMMUTABLE);
        PendingIntent stop=PendingIntent.getService(this,1,new Intent(this,Recorder.class).setAction("STOP"),PendingIntent.FLAG_IMMUTABLE);
        try{
            startForeground(1,new Notification.Builder(this,channel).setSmallIcon(android.R.drawable.presence_video_online)
                .setContentTitle("RoadLab · 录像服务").setContentText("点击查看写入状态")
                .setContentIntent(open).setOngoing(true).addAction(new Notification.Action.Builder(
                android.R.drawable.ic_delete,"停止录像",stop).build()).build());
            h.post(()->begin(intent));
        }catch(Exception e){status="前台服务不可用 "+e;stopSelf();}
        return START_NOT_STICKY;
    }
    void begin(Intent i){
        if(cancelled)return;
        try{
            loop=i.getBooleanExtra("loop",false);
            retry=loop && i.getBooleanExtra("resume",false);
            List<String> listed=Arrays.asList(manager.getCameraIdList());
            if(listed.isEmpty())throw new IOException("未发现相机");
            ids=i.getBooleanExtra("single",false)?new String[]{listed.get(0)}:new String[]{"0","1","2","3"};
            note("start ids="+Arrays.toString(ids)+" visible="+listed+" continuous="+loop+" resume="+retry);
            if(!listed.containsAll(Arrays.asList(ids)))throw new IOException("可见相机 "+listed+" 未满足所选通道");
            File base=getExternalFilesDir(null);
            if(base==null)throw new IOException("存储不可用");
            File dir=new File(base,"roadlab");
            if(!dir.isDirectory()&&!dir.mkdirs())throw new IOException("无法创建目录");
            ring=new Ring(dir,i.getIntExtra("limit",1024)*Ring.MB);
            manager.registerAvailabilityCallback(observer,h);
            h.postDelayed(this::open,800);
            if(!loop)h.postDelayed(()->end("30 秒试录结束"),30000);
        }catch(Exception e){end(e.toString());}
    }
    boolean allFree(){return free.containsAll(Arrays.asList(ids));}
    void open(){
        if(cancelled||ending)return;
        if(!allFree()){end("相机已占用或状态未知，取消打开。可用 "+free);return;}
        waiting=false;
        deadline=SystemClock.elapsedRealtime()+10000;
        status="等待全部通道的首个关键帧…";
        openNext();
        if(!ending)h.post(this::tick);
    }
    void openNext(){
        if(ending||cancelled)return;
        try{
            if(streams.size()==ids.length){
                for(Channel c:streams)c.prepare();
                return;
            }
            String id=ids[streams.size()];
            if(!free.contains(id))throw new IOException("相机被占用 "+id);
            Channel c=new Channel(this,id);streams.add(c);
            manager.openCamera(id,c,h);
        }catch(Exception e){end("打开失败 "+e);}
    }
    void lost(Channel channel,String reason){
        if(!streams.contains(channel)||ending||cancelled)return;
        note("lost id="+channel.id+" "+reason);
        if(!retry || !allWriting()){end("通道 "+channel.id+" 中断 "+reason);return;}
        retry=false; waiting=true; readySince=0;
        free.clear();
        manager.unregisterAvailabilityCallback(observer);
        if(!releaseAll()){end("中断后封存失败");return;}
        manager.registerAvailabilityCallback(observer,h);
        deadline=SystemClock.elapsedRealtime()+60000;
        status="已释放全部镜头，等待相机可用，最多 60 秒";
        h.postDelayed(this::waitFree,300);
    }
    void waitFree(){
        if(cancelled||ending||!waiting)return;
        long now=SystemClock.elapsedRealtime();
        if(now>=deadline){end("相机仍忙，已停止");return;}
        if(!allFree())readySince=0;
        else if(readySince==0)readySince=now;
        else if(now-readySince>=5000){note("retry once");open();return;}
        h.postDelayed(this::waitFree,250);
    }
    boolean allWriting(){
        if(streams.size()!=ids.length)return false;
        for(Channel c:streams)if(c.frames==0)return false;
        return true;
    }
    void tick(){
        if(cancelled||ending||waiting)return;
        try{
            for(Channel c:streams)c.drain();
            long now=SystemClock.elapsedRealtime();
            if(now>deadline&&!allWriting())throw new IOException("首帧超时");
            for(Channel c:streams)if(c.frames>0&&now-c.lastWrite>3000)
                throw new IOException("ID "+c.id+" 超过 3 秒无写入");
            if(now-lastDisplay>=1000){
                if(ring.dir.getUsableSpace()<Ring.MARGIN)throw new IOException("存储余量过低");
                StringBuilder s=new StringBuilder(allWriting()?"正在录像":"启动中");
                s.append("   ").append(ring.used()/Ring.MB).append(" / ").append(ring.limit/Ring.MB)
                 .append(" MiB   已封存 ").append(ring.count()).append("   覆盖 ").append(ring.evictions);
                for(Channel c:streams)s.append("\nID ").append(c.id).append("    ").append(c.size)
                    .append("    ").append(c.frames).append(" 帧");
                status=s.toString();lastDisplay=now;
            }
            h.postDelayed(this::tick,12);
        }catch(Exception e){end("录像停止 "+e);}
    }
    boolean releaseAll(){
        ArrayList<Channel> old=new ArrayList<>(streams);streams.clear();
        for(Channel c:old)c.releaseCamera();
        boolean ok=true;
        for(Channel c:old)ok &= c.close();
        if(!old.isEmpty() && ring!=null)summary="\n已封存 "+ring.count()+" 段 · 覆盖 "+ring.evictions+" 段";
        return ok;
    }
    void end(String why){
        if(ending)return;
        ending=true;
        manager.unregisterAvailabilityCallback(observer);
        if(!releaseAll())why+=" · 有分段未能封存";
        status=why+summary;note("end "+status.replace('\n',' '));
        stopSelf();
    }
    public void onTaskRemoved(Intent i){stopSelf();}
    public void onDestroy(){
        cancelled=true;
        h.post(()->{
            if(!ending)end("手动停止或离开前台");
            // Allow a pending Camera2 open callback to close a late device after cancellation.
            h.postDelayed(worker::quitSafely,3000);
            running=false;
        });
        super.onDestroy();
    }
}
