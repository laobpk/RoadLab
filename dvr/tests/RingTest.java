package local.roadlab.dvr;

import java.io.*;
import java.nio.file.*;
import java.util.*;

public final class RingTest {
    static void check(boolean ok){if(!ok)throw new AssertionError();}
    static void write(File f,int bytes)throws Exception{
        try(RandomAccessFile out=new RandomAccessFile(f,"rw")){out.setLength(bytes);}
    }
    public static void main(String[] args)throws Exception{
        File dir=Files.createTempDirectory("roadlab-ring").toFile();
        try{
            File unrelated=new File(dir,"user.mp4");
            write(unrelated,123);
            Ring ring=new Ring(dir,800,100,50,()->10000);
            File[] current=new File[4];
            for(int i=0;i<4;i++)current[i]=ring.begin(""+i);
            for(int n=0;n<1000;n++){
                int i=n%4;
                write(current[i],70+n%30);
                check(ring.used()<=ring.limit);
                check(ring.finish(current[i],true).exists());
                current[i]=ring.begin(""+i);
                for(File f:current)check(f.exists());
            }
            check(ring.evictions>980);
            System.out.println("four slots / 1000 rotations: "+ring.evictions+" evictions, "+ring.used()+" bytes");
            Ring restart=new Ring(dir,400,100,50,()->500);
            for(File f:current)check(!f.exists());
            check(unrelated.length()==123 && restart.used()<=400);
            File bad=restart.begin("0");write(bad,101);
            try{restart.finish(bad,true);throw new AssertionError();}catch(IOException expected){}
            check(!bad.exists());
            Ring low=new Ring(dir,400,100,50,()->149);
            try{low.begin("1");throw new AssertionError();}catch(IOException expected){}
            check(unrelated.exists());
            System.out.println("restart / shrink / oversized / low-space / unrelated file OK");
        }finally{
            for(File f:dir.listFiles())Files.delete(f.toPath());
            Files.delete(dir.toPath());
        }
    }
}
