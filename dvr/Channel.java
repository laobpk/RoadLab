package local.roadlab.dvr;

import android.hardware.camera2.*;
import android.hardware.camera2.params.StreamConfigurationMap;
import android.media.*;
import android.os.*;
import android.util.*;
import android.view.Surface;
import java.io.*;
import java.nio.ByteBuffer;
import java.util.*;

final class Channel extends CameraDevice.StateCallback {
    final Recorder r;
    final String id;
    CameraDevice cam;
    CameraCaptureSession session;
    MediaCodec encoder;
    Surface input;
    MediaFormat output;
    MediaMuxer mux;
    File file;
    Size size;
    final MediaCodec.BufferInfo info=new MediaCodec.BufferInfo();
    long frames,lastWrite,baseUs,prevUs=-1,bytes;
    int samples;
    boolean closed,started,requested;

    Channel(Recorder recorder,String id){r=recorder;this.id=id;}
    boolean live(){return !closed && !r.ending && !r.cancelled;}
    public void onOpened(CameraDevice device){
        if(!live()){device.close();return;}
        cam=device;r.note("opened id="+id);r.openNext();
    }
    public void onDisconnected(CameraDevice device){
        device.close();
        if(live())r.lost(this,"disconnected");
    }
    public void onError(CameraDevice device,int error){
        device.close();
        if(!live())return;
        if(error==ERROR_CAMERA_IN_USE || error==ERROR_MAX_CAMERAS_IN_USE)
            r.lost(this,"busy code="+error);
        else r.end("ID "+id+" Camera2 error="+error);
    }

    void prepare()throws Exception{
        CameraCharacteristics ch=r.manager.getCameraCharacteristics(id);
        StreamConfigurationMap map=ch.get(CameraCharacteristics.SCALER_STREAM_CONFIGURATION_MAP);
        Size[] choices=map==null?null:map.getOutputSizes(MediaCodec.class);
        if(choices==null)throw new IOException("ID "+id+" 无编码 Surface 输出");
        for(Size want:new Size[]{new Size(1280,800),new Size(1280,720),new Size(960,540),
                                new Size(800,600),new Size(640,480),new Size(640,360)}){
            if(Arrays.asList(choices).contains(want)){size=want;break;}
        }
        if(size==null)throw new IOException("ID "+id+" 无匹配尺寸 "+Arrays.toString(choices));
        MediaFormat fmt=MediaFormat.createVideoFormat("video/avc",size.getWidth(),size.getHeight());
        fmt.setInteger(MediaFormat.KEY_COLOR_FORMAT,MediaCodecInfo.CodecCapabilities.COLOR_FormatSurface);
        fmt.setInteger(MediaFormat.KEY_BIT_RATE,2500000);
        fmt.setInteger(MediaFormat.KEY_FRAME_RATE,25);
        fmt.setInteger(MediaFormat.KEY_I_FRAME_INTERVAL,1);
        fmt.setInteger(MediaFormat.KEY_MAX_B_FRAMES,0);
        encoder=MediaCodec.createEncoderByType("video/avc");
        r.note("configure id="+id+" size="+size+" encoder="+encoder.getName()+
            " timebase="+ch.get(CameraCharacteristics.SENSOR_INFO_TIMESTAMP_SOURCE));
        encoder.configure(fmt,null,null,MediaCodec.CONFIGURE_FLAG_ENCODE);
        input=encoder.createInputSurface();
        encoder.start();
        started=true;
        cam.createCaptureSession(Collections.singletonList(input),new CameraCaptureSession.StateCallback(){
            public void onConfigured(CameraCaptureSession s){
                if(!live()){s.close();return;}
                session=s;
                try{
                    CaptureRequest.Builder req=cam.createCaptureRequest(CameraDevice.TEMPLATE_RECORD);
                    req.addTarget(input);
                    Range<Integer>[] ranges=ch.get(CameraCharacteristics.CONTROL_AE_AVAILABLE_TARGET_FPS_RANGES);
                    if(ranges!=null)for(Range<Integer> range:ranges)
                        if(range.getUpper()==25){req.set(CaptureRequest.CONTROL_AE_TARGET_FPS_RANGE,range);break;}
                    session.setRepeatingRequest(req.build(),null,r.h);
                }catch(Exception e){r.end("ID "+id+" 取流失败 "+e);}
            }
            public void onConfigureFailed(CameraCaptureSession s){if(live())r.end("ID "+id+" 会话配置失败");}
        },r.h);
    }
    void drain()throws Exception{
        if(!started)return;
        for(int i=0;i<12;i++){
            int slot=encoder.dequeueOutputBuffer(info,0);
            if(slot==MediaCodec.INFO_TRY_AGAIN_LATER)return;
            if(slot==MediaCodec.INFO_OUTPUT_FORMAT_CHANGED){
                if(output!=null)throw new IOException("编码格式变更");
                output=encoder.getOutputFormat();
            }
            if(slot<0)continue;
            try{
                if((info.flags&MediaCodec.BUFFER_FLAG_END_OF_STREAM)!=0)throw new IOException("意外 EOS");
                if(info.size>0 && (info.flags&MediaCodec.BUFFER_FLAG_CODEC_CONFIG)==0)
                    accept(encoder.getOutputBuffer(slot));
            }finally{encoder.releaseOutputBuffer(slot,false);}
        }
    }
    void accept(ByteBuffer buf)throws Exception{
        boolean key=(info.flags&MediaCodec.BUFFER_FLAG_KEY_FRAME)!=0;
        long pts=info.presentationTimeUs;
        if(pts<=prevUs)throw new IOException("ID "+id+" 时间戳未递增");
        if(mux!=null && key && (pts-baseUs>=10000000 || bytes>=Ring.PAYLOAD*3/4 || samples>=500))
            seal();
        if(mux==null){
            if(!key)return;
            file=r.ring.begin(id);
            mux=new MediaMuxer(file.toString(),MediaMuxer.OutputFormat.MUXER_OUTPUT_MPEG_4);
            mux.addTrack(output);
            mux.start();
            bytes=0;samples=0;requested=false;baseUs=pts;
            r.note("segment "+file.getName()+" pts_us="+pts);
        }
        if(bytes+info.size>Ring.PAYLOAD || samples>=Ring.MAX_SAMPLES)
            throw new IOException("ID "+id+" 分段超限");
        info.presentationTimeUs=pts-baseUs;
        mux.writeSampleData(0,buf,info);
        frames++;samples++;bytes+=info.size;prevUs=pts;lastWrite=SystemClock.elapsedRealtime();
        if(!requested && (pts-baseUs>=9980000 || bytes>=Ring.PAYLOAD*3/4 || samples>=500)){
            Bundle b=new Bundle();b.putInt(MediaCodec.PARAMETER_KEY_REQUEST_SYNC_FRAME,0);
            encoder.setParameters(b);requested=true;
        }
    }
    void seal()throws IOException{
        if(file==null)return;
        File partial=file;
        file=null;
        MediaMuxer m=mux;mux=null;
        boolean valid=false;
        try{
            if(m!=null && samples>0){m.stop();valid=true;}
        }finally{
            try{if(m!=null)m.release();}
            finally{
                File completed=r.ring.finish(partial,valid);
                if(completed!=null)r.note("sealed "+completed.getName()+" frames="+samples+
                    " last_us="+prevUs+" bytes="+completed.length());
                samples=0;
            }
        }
    }
    void releaseCamera(){
        closed=true;
        try{if(session!=null)session.close();}catch(Exception e){r.note("session close "+e);}
        try{if(cam!=null)cam.close();}catch(Exception e){r.note("camera close "+e);}
    }
    boolean close(){
        boolean ok=true;
        try{seal();}catch(Exception e){ok=false;r.note("seal error id="+id+" "+e);}
        try{if(started)encoder.stop();}catch(Exception e){r.note("encoder stop "+e);}
        try{if(encoder!=null)encoder.release();}catch(Exception e){r.note("encoder release "+e);}
        if(input!=null)input.release();
        r.note("closed id="+id+" frames="+frames);
        return ok;
    }
}
