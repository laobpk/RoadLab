package local.roadlab.frametest;
import android.app.Activity;
import android.os.*;
import android.hardware.camera2.*;
import android.graphics.*;
import android.media.Image;
import android.media.ImageReader;
import android.widget.*;
import android.util.Log;
import java.io.*;
import java.nio.ByteBuffer;
import java.util.*;

public class Main extends Activity {
    final Handler h=new Handler(Looper.getMainLooper());
    CameraDevice device;
    CameraCaptureSession session;
    ImageReader reader;
    TextView status;
    Button start;
    int id,token,count;
    long first;
    boolean active;
    void note(String s){Log.i("RoadLabProbe",s);status.append(s+"\n");}
    public void onCreate(Bundle b){
        super.onCreate(b);
        LinearLayout v=new LinearLayout(this);v.setOrientation(1);v.setPadding(40,40,40,40);
        status=new TextView(this);status.setTextSize(18);
        start=new Button(this);start.setText("停车试读四路相机");
        v.addView(start);v.addView(status);setContentView(v);
        note("RoadLab   /   仅限停车测试，按返回键立即退出。每路仅在本应用缓存保存一帧。");
        start.setOnClickListener(view->{
            if(checkSelfPermission(android.Manifest.permission.CAMERA)!=0){
                requestPermissions(new String[]{android.Manifest.permission.CAMERA},1);return;
            }
            start.setEnabled(false);active=true;id=0;next();
        });
    }
    void close(){
        token++;
        if(session!=null){session.close();session=null;}
        if(device!=null){device.close();device=null;}
        if(reader!=null){reader.close();reader=null;}
    }
    public void onPause(){active=false;close();super.onPause();}
    void end(String result,boolean stop){
        note("ID "+id+" "+result);
        close();id++;
        if(stop||id==4){note("DONE");active=false;return;}
        h.postDelayed(this::next,300);
    }
    void next(){
        if(!active)return;
        count=0;int stamp=++token;
        try{
            CameraManager manager=getSystemService(CameraManager.class);
            if(id==0)note("IDs "+Arrays.toString(manager.getCameraIdList()));
            final String key=Integer.toString(id);
            reader=ImageReader.newInstance(1280,800,ImageFormat.YUV_420_888,3);
            reader.setOnImageAvailableListener(r->{
                if(stamp!=token)return;
                String result=null;
                try(Image im=r.acquireLatestImage()){
                    if(im==null)return;
                    if(++count==1)first=im.getTimestamp();
                    if(count<8)return;
                    result=save(im);
                }catch(Exception e){result="image "+e;}
                end(result,false);
            },h);
            h.postDelayed(()->{if(token==stamp)end("timeout frames="+count,true);},4500);
            manager.openCamera(key,new CameraDevice.StateCallback(){
                public void onOpened(CameraDevice cam){
                    if(token!=stamp){cam.close();return;}
                    device=cam;
                    try{
                        cam.createCaptureSession(Collections.singletonList(reader.getSurface()),new CameraCaptureSession.StateCallback(){
                            public void onConfigureFailed(CameraCaptureSession s){if(token==stamp)end("configure failed",false);}
                            public void onConfigured(CameraCaptureSession s){
                                if(token!=stamp){s.close();return;}
                                session=s;
                                try{
                                    CaptureRequest.Builder b=cam.createCaptureRequest(CameraDevice.TEMPLATE_PREVIEW);
                                    b.addTarget(reader.getSurface());
                                    s.setRepeatingRequest(b.build(),null,h);
                                }catch(Exception e){end("request "+e,false);}
                            }
                        },h);
                    }catch(Exception e){end("session "+e,false);}
                }
                public void onError(CameraDevice cam,int e){cam.close();if(token==stamp)end("camera error "+e,true);}
                public void onDisconnected(CameraDevice cam){cam.close();if(token==stamp)end("disconnected",true);}
            },h);
        }catch(Exception e){end("open "+e,true);}
    }
    String save(Image im)throws Exception{
        int w=im.getWidth(),ht=im.getHeight(),n=w*ht;
        byte[] nv=new byte[n*3/2];
        Image.Plane[] planes=im.getPlanes();
        for(int i=0;i<3;i++){
            Image.Plane p=planes[i];
            ByteBuffer buf=p.getBuffer();
            int off=buf.position();
            int width=i==0?w:w/2,rows=i==0?ht:ht/2;
            for(int y=0;y<rows;y++){
                int from=off+y*p.getRowStride(),to=(i==0?0:n+(2-i))+y*w;
                for(int x=0;x<width;x++)nv[to+x*(i==0?1:2)]=buf.get(from+x*p.getPixelStride());
            }
        }
        long sum=0,sq=0;
        for(int i=0;i<n;i++){int a=nv[i]&255;sum+=a;sq+=a*a;}
        double mean=(double)sum/n;
        File f=new File(getCacheDir(),"view"+id+".jpg");
        try(FileOutputStream out=new FileOutputStream(f)){
            if(!new YuvImage(nv,ImageFormat.NV21,w,ht,null).compressToJpeg(new Rect(0,0,w,ht),94,out))throw new IOException("JPEG");
        }
        return String.format(Locale.US,"OK %dx%d frames=%d interval=%.1fms mean=%.1f sd=%.1f bytes=%d",w,ht,count,(im.getTimestamp()-first)/1e6/(count-1),mean,Math.sqrt((double)sq/n-mean*mean),f.length());
    }
}
