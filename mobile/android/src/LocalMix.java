package com.tohrumeow.osuwave.preview;

import android.app.Dialog;
import android.content.*;
import android.graphics.*;
import android.media.*;
import android.os.*;
import android.view.*;
import android.widget.*;
import java.util.ArrayList;
import java.util.concurrent.*;
import java.io.File;
import static com.tohrumeow.osuwave.preview.Home.*;
import static com.tohrumeow.osuwave.preview.TrackOptions.lang;

// A foreground-only two-deck audition. Neither decoder owns the library queue.
final class LocalMix {
    private final Home home;
    private final Library app;
    private final AudioManager audio;
    private final AudioFocusRequest focus;
    private final Handler clock=new Handler(Looper.getMainLooper());
    private final ExecutorService peaks=Executors.newFixedThreadPool(2,r->new Thread(()->{
        android.os.Process.setThreadPriority(android.os.Process.THREAD_PRIORITY_BACKGROUND);r.run();
    },"mix-wave"));
    final Dialog sheet;
    private Dialog choosing;
    int position(int i){return channels[i].ready?channels[i].deck.getCurrentPosition():-1;}
    private final LinearLayout body;
    private final TextView play;
    private final Channel[] channels=new Channel[2];
    private final SharedPreferences prefs;
    private boolean running,quiet,closed;
    private int curve,zoom=1;
    private boolean centered,linked,recovering,retried;
    private void decoderError(Channel failed,int error){
        boolean retry=running&&!retried&&error==-2147483646&&app.visible&&app.activeRoom==null;
        failed.ready=false;
        pause();
        if(!retry){
            recovering=false;failed.release();play.setEnabled(false);
            failed.failed=true;failed.plot.invalidate();failed.label.setText(lang("Unavailable","Недоступно"));return;
        }
        // Some Android decoders lose the stream on start after a seek. Reopen
        // both decks once at the last known aligned positions, never just one.
        long fadeTime=elapsed;
        retried=recovering=true;
        for(Channel c:channels){
            int pos=c.lastPosition;
            float rate=c.rate;
            c.load(c.song);
            c.rate=rate;c.lastPosition=pos;c.updateLabel();
        }
        elapsed=fadeTime;
    }
    private void preparedPair(){
        for(Channel c:channels)if(!c.ready||c.seeking)return;
        play.setEnabled(true);
        if(!recovering)return;
        recovering=false;
        if(!closed&&sheet.isShowing()&&app.visible&&!running)toggle();
    }
    private float balance=.5f;
    private void redraw(){for(Channel c:channels)c.plot.invalidate();}
    private LinearLayout.LayoutParams slot(int index){
        LinearLayout.LayoutParams p=new LinearLayout.LayoutParams(0,px(46),1);
        if(index>0)p.leftMargin=px(7);return p;
    }
    private final class Alignment {
        final TextView center,link,scale;
        Alignment(){
            LinearLayout row=line(home,false);
            center=home.button(lang("Center","Центр"),this::center);center.setTag("mixCenter");
            link=home.button(lang("Link","Связать"),this::link);link.setTag("mixLink");
            scale=text(home,"1×",14,WHITE);scale.setGravity(Gravity.CENTER);
            row.addView(center,slot(0));row.addView(link,slot(1));
            TextView less=home.button("−",()->zoom(zoom/2)),more=home.button("+",()->zoom(zoom*2));
            more.setTag("mixZoom");less.setTextSize(20);more.setTextSize(20);
            row.addView(new Space(home),px(7),1);
            row.addView(less,px(44),px(46));row.addView(scale,px(42),px(46));row.addView(more,px(44),px(46));
            body.addView(row,-1,px(60));
        }
        void center(){centered=!centered;if(!centered)zoom=1;sync();}
        void link(){linked=!linked;if(linked)centered=true;sync();}
        void zoom(int value){zoom=Math.max(1,Math.min(64,value));centered=zoom>1;sync();}
        void sync(){
            WaveUI.select(center,centered,17);WaveUI.select(link,linked,17);
            scale.setText(zoom+"×");redraw();
        }
    }

    private long started,elapsed;
    private final BroadcastReceiver unplug=new BroadcastReceiver(){
        public void onReceive(Context c,Intent intent){pause();}
    };
    static void open(Home home,Player player){
        if(player==null||!player.ready||player.inRoom()||player.track==null||player.track.remote)return;
        if(home.mix!=null)home.mix.close();
        home.mix=new LocalMix(home,player);
    }
    private LocalMix(Home h,Player player){
        home=h;app=(Library)home.getApplication();prefs=h.getSharedPreferences("wave",0);
        player.pause();
        audio=h.getSystemService(AudioManager.class);
        focus=MusicFocus.request(duck->{quiet=duck;volume();},this::pause);
        sheet=new Dialog(h,android.R.style.Theme_Material_NoActionBar);
        body=line(h,true);body.setPadding(px(18),0,px(18),px(6));
        body.addView(WaveUI.header(h,sheet,"Mashup"),-1,-2);
        LinearLayout styles=line(h,false);
        for(String name:new String[]{"Vinyl","Studio"}){
            TextView select=h.button(name,()->{
                prefs.edit().putString("mixStyle",name).apply();
                for(int i=0;i<2;i++)WaveUI.select((TextView)styles.getChildAt(i),name.equals(i==0?"Vinyl":"Studio"),10);
                for(Channel c:channels)c.style();
            });
            WaveUI.select(select,name.equals(prefs.getString("mixStyle","Vinyl")),10);
            styles.addView(select,slot(styles.getChildCount()));
        }
        body.addView(styles,-1,-2);
        channels[0]=new Channel(0);channels[1]=new Channel(1);
        LinearLayout buttons=line(h,false);
        for(int i=0;i<3;i++){
            int n=i;
            TextView choice=h.button(new String[]{"Overlap","Fade","Rise"}[i],()->{
                curve=n;
                for(int j=0;j<3;j++)WaveUI.select((TextView)buttons.getChildAt(j),n==j,10);
                volume();
            });
            WaveUI.select(choice,i==0,10);
            buttons.addView(choice,slot(i));
        }
        new Alignment();
        body.addView(buttons,-1,-2);
        LinearLayout blend=line(h,false);blend.addView(text(h,"A",14,WHITE));
        SeekBar cross=new SeekBar(h);cross.setProgress(50);cross.setContentDescription(lang("A / B balance","Баланс A / B"));
        cross.setProgressTintList(android.content.res.ColorStateList.valueOf(PINK));cross.setThumbTintList(android.content.res.ColorStateList.valueOf(WHITE));
        cross.setOnSeekBarChangeListener(new SeekBar.OnSeekBarChangeListener(){
            public void onStartTrackingTouch(SeekBar s){}
            public void onStopTrackingTouch(SeekBar s){}
            public void onProgressChanged(SeekBar s,int v,boolean user){balance=v/100f;volume();}
        });
        blend.addView(cross,stretch());blend.addView(text(h,"B",14,WHITE));body.addView(blend,-1,px(52));
        play=h.button(lang("Play both","Слушать вместе"),this::toggle);
        WaveUI.select(play,true,17);play.setTag("mixPlay");play.setEnabled(false);body.addView(play,-1,px(52));
        TextView hint=text(h,lang("Drag a lane to align it, or drag its right handle to change speed. Fades last 8 seconds.","Сдвигай дорожку пальцем. Потяни за правый край для смены скорости. Переход длится 8 секунд."),13,MUTED);
        hint.setSingleLine(false);hint.setPadding(0,px(12),0,0);body.addView(hint,-1,-2);
        ScrollView scroll=new ScrollView(h);scroll.setFillViewport(true);scroll.addView(body);scroll.setBackground(h.design.surface());WaveUI.edge(sheet.getWindow());
        WaveUI.insets(h,scroll,0,0,0);
        sheet.setContentView(scroll);
        sheet.setOnDismissListener(d->dispose());
        h.registerReceiver(unplug,new IntentFilter(AudioManager.ACTION_AUDIO_BECOMING_NOISY));
        sheet.show();
        channels[0].load(player.track);
        for(Maps.Track t:app.tracks.values())if(t.file!=null&&!t.remote&&!t.file.equals(player.track.file)){
            channels[1].load(t);break;
        }
    }
    private int px(int dp){return dp(home,dp);}
    private final class Channel {
        final int index;
        final ImageView cover;
        final TextView label,artist;
        boolean failed;
        final String loading=lang("Reading waveform…","Загрузка волны…");
        final String retry=lang("Tap to retry waveform","Повторить загрузку волны");
        final String chooseSong=lang("Choose a track","Выбрать трек");
        final View plot;
        final Paint paint=new Paint(Paint.ANTI_ALIAS_FLAG);
        MediaPlayer deck;
        Maps.Track song;
        Future<?> pending;
        boolean ready;
        byte[] bins;
        float gain=.5f,pan;
        int duration,lastPosition;
        boolean seeking;
        float rate=1,appliedRate=1;
        float span(){
            if(!centered)return duration;
            Channel other=channels[1-index];
            float otherLength=other.ready?other.duration/other.rate:0;
            return Math.max(duration/rate,otherLength)*rate/zoom;
        }
        void seek(int target){
            if(!ready)return;
            lastPosition=Math.max(0,Math.min(duration-1,target));
            seeking=true;play.setEnabled(false);
            deck.seekTo(lastPosition,MediaPlayer.SEEK_CLOSEST);plot.invalidate();
        }
        Channel(int n){
            index=n;
            LinearLayout row=line(home,false);
            row.setGravity(Gravity.CENTER_VERTICAL);
            cover=new ImageView(home);cover.setScaleType(ImageView.ScaleType.CENTER_CROP);
            row.addView(cover,px(44),px(44));
            LinearLayout info=labels(home,chooseSong,n==0?"A":"B");
            label=(TextView)info.getChildAt(0);artist=(TextView)info.getChildAt(1);
            row.addView(info,stretch());row.addView(text(home,n==0?"A  ⌄":"B  ⌄",14,n==0?PINK:0xff9ddcff));
            row.setPadding(0,px(2),0,0);row.setTag("mixSong"+n);row.setOnClickListener(v->{if(!recovering)choose();});body.addView(row,-1,px(62));
            plot=new View(home){
                private int initial,otherInitial;
                private float initialSpan,initialRate;
                private boolean stretch;
                private float start;
                protected void onDraw(Canvas c){
                    if(bins==null||!ready||duration<=0){
                        paint.setColor(failed?PINK:MUTED);paint.setTextSize(px(13));paint.setTextAlign(Paint.Align.CENTER);
                        c.drawText(song==null?chooseSong:failed?retry:loading,getWidth()/2f,getHeight()/2f+px(4),paint);return;
                    }
                    float span=span(),current=deck.getCurrentPosition(),ratio=centered?.5f:current/duration;
                    float left=centered?current-span/2:0;
                    float h=getHeight()*.5f,w=getWidth();
                    paint.setColor(0x44ffffff);c.drawLine(0,h,w,h,paint);
                    if(bins!=null&&bins.length>0){
                        int count=Math.max(1,getWidth()/Math.max(1,px(3)));
                        float step=w/count;
                        for(int i=0;i<count;i++){
                            float ms=left+span*i/count;
                            if(ms<0||ms>=duration)continue;
                            float v=Math.max(1,(bins[Math.min(bins.length-1,(int)(ms*bins.length/duration))]&255)*h/255);
                            paint.setColor(i*step<w*ratio?(index==0?PINK:0xff9ddcff):0x99ffffff);
                            c.drawRect(i*step,h-v,(i+.62f)*step,h+v,paint);
                        }
                    }
                    paint.setColor(WHITE);
                    c.drawRect(w*ratio-1,0,w*ratio+1,2*h,paint);
                    paint.setColor(0xccffffff);c.drawRoundRect(w-px(9),h-px(15),w-px(5),h+px(15),px(2),px(2),paint);
                }
                @Override public boolean onTouchEvent(MotionEvent event){
                    if(recovering||getWidth()==0)return false;
                    if(song==null||failed){
                        if(event.getActionMasked()==MotionEvent.ACTION_UP){
                            if(song==null)choose();else if(ready)analyze(deck,new File(home.getDir("music",0),song.file));else load(song);
                        }
                        return true;
                    }
                    if(!ready)return false;
                    int action=event.getActionMasked();
                    if(action==MotionEvent.ACTION_DOWN){
                        getParent().requestDisallowInterceptTouchEvent(true);
                        start=event.getX();initial=deck.getCurrentPosition();initialSpan=span();
                        otherInitial=position(1-index);initialRate=rate;stretch=start>=getWidth()-px(24);
                        return true;
                    }
                    if(action==MotionEvent.ACTION_UP||action==MotionEvent.ACTION_CANCEL)getParent().requestDisallowInterceptTouchEvent(false);
                    if(action==MotionEvent.ACTION_MOVE||action==MotionEvent.ACTION_UP){
                        float delta=event.getX()-start;
                        if(stretch){
                            float next=Math.max(.5f,Math.min(2f,Math.round(100*initialRate*(1-delta/getWidth()))/100f));
                            if(next!=rate){
                                rate=next;
                                if(running)applyRate();
                                updateLabel();redraw();
                            }
                            return true;
                        }
                        boolean tap=Math.abs(delta)<px(4)&&action==MotionEvent.ACTION_UP;
                        int pos=tap?Math.round(event.getX()/getWidth()*initialSpan)+(centered?initial-Math.round(initialSpan/2):0)
                            :initial-Math.round(delta*initialSpan/getWidth());
                        Channel other=channels[1-index];
                        if(linked&&other.ready&&otherInitial>=0){
                            float diff=(pos-initial)/rate;
                            diff=Math.max(Math.max(-initial/rate,-otherInitial/other.rate),
                                Math.min(diff,Math.min((duration-1-initial)/rate,(other.duration-1-otherInitial)/other.rate)));
                            other.seek(otherInitial+Math.round(diff*other.rate));pos=initial+Math.round(diff*rate);
                        }
                        seek(pos);
                    }
                    return true;
                }
            };
            plot.setTag("mixSeek"+n);plot.setContentDescription(lang("Seek track ","Перемотка ")+(n+1));
            plot.setBackground(WaveUI.choice(home,false,11));body.addView(plot,new LinearLayout.LayoutParams(-1,px(64),1));
            LinearLayout levels=line(home,false);
            for(int j=0;j<2;j++){
                boolean volume=j==0;
                TextView l=text(home,volume?lang("Vol","Громк."):lang("Pan","Баланс"),12,MUTED);
                l.setGravity(Gravity.CENTER);levels.addView(l,-2,px(44));
                SeekBar b=new SeekBar(home);b.setMax(100);b.setProgress(50);b.setContentDescription(l.getText());
                b.setProgressTintList(android.content.res.ColorStateList.valueOf(PINK));
                b.setThumbTintList(android.content.res.ColorStateList.valueOf(WHITE));
                b.setOnSeekBarChangeListener(new SeekBar.OnSeekBarChangeListener(){
                    public void onStartTrackingTouch(SeekBar s){}
                    public void onStopTrackingTouch(SeekBar s){}
                    public void onProgressChanged(SeekBar s,int v,boolean user){
                        if(volume)gain=v/100f;else pan=v/50f-1;
                        volume();
                    }
                });
                levels.addView(b,new LinearLayout.LayoutParams(0,px(44),1));
            }
            body.addView(levels,-1,-2);
            style();
        }
        void style(){
            boolean vinyl=prefs.getString("mixStyle","Vinyl").equals("Vinyl");
            cover.setBackground(bg(home,PANEL,vinyl?23:3));cover.setClipToOutline(true);
            plot.getLayoutParams().height=px(vinyl?60:92);plot.requestLayout();
        }
        void choose(){
            pause();
            Dialog d=new Dialog(home,android.R.style.Theme_Material_NoActionBar);
            LinearLayout all=line(home,true);all.setBackground(home.design.surface());
            WaveUI.insets(home,all,home.getResources().getDisplayMetrics().widthPixels,16);
            all.addView(WaveUI.header(home,d,lang("Select track","Выбрать трек")),-1,-2);
            ArrayList<Maps.Track> local=new ArrayList<>();
            for(Maps.Track track:app.tracks.values())if(track.file!=null&&!track.remote&&
                (channels[1-index].song==null||!track.file.equals(channels[1-index].song.file)))local.add(track);
            choosing=d;
            d.setOnDismissListener(ignored->{if(choosing==d)choosing=null;});
            ListView list=new ListView(home);WaveUI.separate(list);list.setTag("mixChoices");
            list.setAdapter(new BaseAdapter(){
                public int getCount(){return local.size();}
                public long getItemId(int i){return i;}
                public Maps.Track getItem(int i){return local.get(i);}
                public View getView(int i,View previous,ViewGroup parent){
                    return TrackList.row(home,previous,getItem(i),"",false);
                }
            });
            list.setOnItemClickListener((v,row,i,id)->{d.dismiss();if(!closed)load(local.get(i));});
            all.addView(list,-1,-1);d.setContentView(all);d.show();
        }
        void updateLabel(){
            label.setText(song.title);artist.setText((rate==1?"":rate+"×  ")+song.artist);
        }
        void showPeaks(MediaPlayer player,byte[] data,boolean ended){
            if(closed||player!=deck||!ready)return;
            if(data!=null&&data.length==Peaks.COUNT)bins=data;
            failed=ended&&bins==null;plot.invalidate();
        }
        void analyze(MediaPlayer player,File file){
            failed=false;plot.invalidate();
            final int length=duration;
            if(song.waveform!=null&&song.waveform.length==Peaks.COUNT){showPeaks(player,song.waveform,true);return;}
            pending=peaks.submit(()->{
                byte[] result=null;
                try{
                    result=Peaks.read(file,home.getCacheDir(),length,
                        part->home.runOnUiThread(()->showPeaks(player,part,false)));
                }catch(Exception unsupported){ /* Some Ogg containers are playable but not extractable. */ }
                if(result==null&&!Thread.currentThread().isInterrupted())result=Peaks.vorbis(file,home.getCacheDir());
                byte[] data=result;
                home.runOnUiThread(()->showPeaks(player,data,true));
            });
        }
        void applyRate(){
            try{deck.setPlaybackParams(deck.getPlaybackParams().setSpeed(rate).setPitch(1));appliedRate=rate;}
            catch(IllegalStateException|IllegalArgumentException ex){rate=1;updateLabel();home.toast(lang("Speed unavailable","Скорость недоступна"));}
        }
        void release(){
            if(pending!=null)pending.cancel(true);
            ready=false;bins=null;failed=false;
            if(deck!=null)deck.release();
            deck=null;
        }
        void load(Maps.Track selected){
            pause();elapsed=0;release();play.setEnabled(false);
            lastPosition=0;seeking=false;if(!recovering)retried=false;
            song=selected;rate=appliedRate=1;updateLabel();MapArt.bind(cover,song);plot.invalidate();
            File file=new File(home.getDir("music",0),song.file);
            try{
                MediaPlayer p=new MediaPlayer();deck=p;
                p.setAudioAttributes(MusicFocus.MUSIC);
                p.setOnErrorListener((mp,e,extra)->{if(mp==deck)decoderError(this,extra);return true;});
                p.setOnCompletionListener(mp->{if(mp==deck){pause();seek(0);elapsed=0;}});
                p.setOnSeekCompleteListener(mp->{if(mp==deck){seeking=false;plot.invalidate();preparedPair();}});
                p.setOnPreparedListener(mp->{
                    if(mp!=deck||closed)return;
                    ready=true;duration=mp.getDuration();
                    if(lastPosition>0)seek(lastPosition);else preparedPair();
                    analyze(mp,file);
                });
                p.setDataSource(file.getPath());p.prepareAsync();
            }catch(Exception ex){recovering=false;release();label.setText(lang("Unavailable","Недоступно"));}
        }
    }
    private void volume(){
        if(closed)return;
        float phase=Math.min(1,(elapsed+(running?SystemClock.elapsedRealtime()-started:0))/8000f);
        for(Channel c:channels)if(c!=null&&c.ready){
            float envelope=curve==0?1:curve==1?(c.index==0?1-phase:phase):(c.index==0?1:phase*phase);
            float gain=c.gain*envelope*Math.min(1,2*(c.index==0?1-balance:balance))*(quiet?.25f:1)*(app.player==null?0:app.player.gain);
            c.deck.setVolume(gain*Math.min(1,1-c.pan),gain*Math.min(1,1+c.pan));
        }
    }
    private final Runnable tick=new Runnable(){
        public void run(){
            if(closed||!running)return;
            if(app.player==null||app.player.playing||app.activeRoom!=null||!app.visible){pause();return;}
            volume();
            for(Channel c:channels){if(!c.seeking&&c.ready){int now=c.deck.getCurrentPosition();if(now>0)c.lastPosition=now;}c.plot.invalidate();}
            clock.postDelayed(this,curve!=0&&elapsed+SystemClock.elapsedRealtime()-started<8000?50:125);
        }
    };
    void toggle(){
        if(running){pause();return;}
        if(closed||recovering||channels[0].seeking||channels[1].seeking||!channels[0].ready||!channels[1].ready||app.player==null||app.player.playing||app.activeRoom!=null)return;
        if(audio.requestAudioFocus(focus)!=AudioManager.AUDIOFOCUS_REQUEST_GRANTED)return;
        started=SystemClock.elapsedRealtime();running=true;volume();
        try{for(Channel c:channels){c.deck.start();if(c.rate!=c.appliedRate)c.applyRate();}}catch(RuntimeException error){pause();return;}
        play.setText(lang("Pause","Пауза"));tick.run();
    }
    void pause(){
        if(!running)return;
        running=false;clock.removeCallbacks(tick);
        elapsed+=SystemClock.elapsedRealtime()-started;
        for(Channel c:channels)if(c.ready&&c.deck.isPlaying())c.deck.pause();
        audio.abandonAudioFocusRequest(focus);quiet=false;
        play.setText(lang("Play both","Слушать вместе"));
    }
    void close(){sheet.dismiss();dispose();}
    private void dispose(){
        if(closed)return;
        pause();closed=true;
        if(choosing!=null)choosing.dismiss();
        home.unregisterReceiver(unplug);
        for(Channel c:channels)c.release();
        peaks.shutdownNow();
        if(home.mix==this)home.mix=null;
    }
}
