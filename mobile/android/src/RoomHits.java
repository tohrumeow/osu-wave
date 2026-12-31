package com.tohrumeow.osuwave.preview;

import android.media.SoundPool;
import android.content.res.AssetFileDescriptor;
import android.os.Handler;
import android.os.Looper;
import java.io.*;
import java.util.concurrent.*;

final class RoomHits implements Runnable {
    private static final ExecutorService io=Executors.newSingleThreadExecutor();
    private final Handler timer=new Handler(Looper.getMainLooper());
    private final Library app;
    private final int[] samples=new int[4];
    private SoundPool pool;
    private String file;
    private int map,serial,previous=-1;
    private int[] hits;
    private double rate;
    private Future<?> job;
    boolean missing;
    private int lastStream;
    RoomHits(Library app){this.app=app;}
    void stop(){
        timer.removeCallbacks(this);
        if(job!=null)job.cancel(true);
        job=null;serial++;file=null;hits=null;previous=-1;missing=false;lastStream=0;
        if(pool!=null){pool.release();pool=null;}
    }
    void follow(String audio,int id,double speed){
        rate=Math.max(.25,Math.min(2,speed));
        if(audio.equals(file)&&map==id)return;
        stop();
        file=audio;map=id;
        int ticket=serial;
        job=io.submit(()->{
            File path=new File(app.getDir("music",0),audio+".hits-"+id);
            int[] read=null;
            long bytes=path.length();
            if(bytes>0&&bytes<=262144&&bytes%4==0)try(DataInputStream in=new DataInputStream(new BufferedInputStream(new FileInputStream(path)))){
                int[] data=new int[(int)bytes/4];
                for(int i=0;i<data.length;i++)data[i]=in.readInt();
                read=data;
            }catch(IOException ignored){}
            final int[] events=read;
            timer.post(()->{
                if(ticket!=serial)return;
                if(events==null){missing=true;return;}
                pool=new SoundPool.Builder().setMaxStreams(8).setAudioAttributes(MusicFocus.MUSIC).build();
                try{
                    for(int i=0;i<4;i++)try(AssetFileDescriptor fd=app.getAssets().openFd("room-hit"+i+".wav")){
                        samples[i]=pool.load(fd,1);
                    }
                }catch(IOException e){pool.release();pool=null;missing=true;return;}
                hits=events;run();
            });
        });
    }
    public void run(){
        Player p=app.player;
        if(file==null||hits==null||pool==null||p==null||p.track==null||!file.equals(p.track.file)||!p.playing||!p.ready){previous=-1;return;}
        int ms=p.position();
        if(ms==previous){timer.postDelayed(this,18);return;}
        int start=previous<0||ms<previous||ms-previous>95?ms-14:previous;
        int lo=0,hi=hits.length;
        while(lo<hi){int mid=(lo+hi)>>>1;if((hits[mid]>>>4)<=start)lo=mid+1;else hi=mid;}
        int mask=0;
        while(lo<hits.length&&(hits[lo]>>>4)<=ms)mask|=hits[lo++]|1;
        float gain=Math.max(0,Math.min(1,p.gain))*.38f;
        for(int i=0;i<4;i++)if((mask&(1<<i))!=0)lastStream=pool.play(samples[i],gain,gain,1,0,1);
        previous=ms;
        if(lo<hits.length)timer.postDelayed(this,Math.max(5,Math.min(150,(long)(((hits[lo]>>>4)-ms)/rate))));
    }
    // Only inspect timing files when the local picker opens. Never scan the music directory.
    static void available(Library app,String audio,java.util.Set<Integer> ids,java.util.function.Consumer<java.util.List<Integer>> done){
        io.execute(()->{
            File dir=app.getDir("music",0);
            java.util.List<Integer> choices=new java.util.ArrayList<>();
            for(int id:ids){
                long n=new File(dir,audio+".hits-"+id).length();
                if(n>0&&n<=262144&&n%4==0)choices.add(id);
            }
            new Handler(Looper.getMainLooper()).post(()->done.accept(choices));
        });
    }
    void resume(){
        if(hits!=null){timer.removeCallbacks(this);run();}
    }
}
