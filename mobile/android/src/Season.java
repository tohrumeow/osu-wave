package com.tohrumeow.osuwave.preview;

import android.content.SharedPreferences;
import android.graphics.*;
import android.os.*;
import android.view.*;
import android.widget.*;
import static com.tohrumeow.osuwave.preview.Home.*;
import static com.tohrumeow.osuwave.preview.TrackOptions.lang;

final class Season extends View {
    private final Paint ink=new Paint(Paint.ANTI_ALIAS_FLAG);
    private final float scale;
    private static final int[] colors={0xffff91b1,0xff89d7fe,0xffffde8e,0xff8ce6cf};
    private final int snow;
    private final boolean lights;
    private final PowerManager power;
    // Process CPU includes audio and decoding. Lower only the cosmetic frame rate
    // under load. A busy decoder must never park the animation for seconds.
    static final class Budget {
        private long sampleAt,cpuAt;
        private int fps=30;
        void reset(){sampleAt=0;fps=30;}
        void sample(long now,long cpu){
            if(sampleAt>0&&now>sampleAt){
                long pct=Math.max(0,cpu-cpuAt)*100/(now-sampleAt);
                if(pct>=55)fps=15;
                else if(pct>=30)fps=20;
                else if(pct<24)fps=30;
            }
            sampleAt=now;cpuAt=cpu;
        }
        int fps(long now){
            if(sampleAt==0||now-sampleAt>=1000)sample(now,android.os.Process.getElapsedCpuTime());
            return fps;
        }
    }
    private final Budget budget=new Budget();
    private final Choreographer clock=Choreographer.getInstance();
    private final Choreographer.FrameCallback redraw=this::nextSnowFrame;
    private final float[] particles;
    private long due,lastTick,elapsed;
    private boolean running,surfaceReady,painting;
    private SurfaceView layer;
    // Keep a moving tablet overlay from invalidating the entire library and cover.
    // The transparent buffer is bounded to one megapixel, independent of screen DPI.
    private void attachSurface(FrameLayout frame){
        layer=new SurfaceView(getContext());
        layer.setTag("snowPlane");layer.setZOrderOnTop(true);
        layer.setImportantForAccessibility(IMPORTANT_FOR_ACCESSIBILITY_NO);
        SurfaceHolder output=layer.getHolder();
        output.setFormat(PixelFormat.TRANSLUCENT);
        layer.addOnLayoutChangeListener((v,l,t,r,b,ol,ot,or,ob)->{
            int w=r-l,h=b-t;
            if(w<=0||h<=0)return;
            double fit=Math.min(1,Math.sqrt(1024000.0/w/h));
            output.setFixedSize((int)Math.round(w*fit),(int)Math.round(h*fit));
        });
        output.addCallback(new SurfaceHolder.Callback(){
            public void surfaceCreated(SurfaceHolder holder){}
            public void surfaceChanged(SurfaceHolder holder,int format,int w,int h){
                surfaceReady=true;invalidate();paintSnow();
            }
            public void surfaceDestroyed(SurfaceHolder holder){surfaceReady=false;}
        });
        frame.addView(layer,-1,-1);
    }
    private void paintSnow(){
        if(!surfaceReady||layer==null){invalidate();return;}
        if(getWidth()<=0||getHeight()<=0)return;
        SurfaceHolder holder=layer.getHolder();
        Canvas canvas=null;
        try{
            canvas=holder.lockCanvas();
            if(canvas==null)return;
            painting=true;
            canvas.drawColor(Color.TRANSPARENT,PorterDuff.Mode.CLEAR);
            canvas.scale(canvas.getWidth()/(float)getWidth(),canvas.getHeight()/(float)getHeight());
            draw(canvas);
        }finally{
            painting=false;
            if(canvas!=null)holder.unlockCanvasAndPost(canvas);
        }
    }
    private boolean visible(){
        return snow!=0&&isAttachedToWindow()&&isShown()&&hasWindowFocus()&&getWindowVisibility()==VISIBLE;
    }
    private boolean motion(){
        return power.isInteractive()&&!power.isPowerSaveMode()&&android.animation.ValueAnimator.areAnimatorsEnabled();
    }
    private void nextSnowFrame(long now){
        if(!visible()){stopSnow();return;}
        if(now+1000000L>=due){
            long ms=now/1000000L;
            int fps=budget.fps(ms);
            long interval=1000000000L/fps;
            // Keep the cadence aligned with vsync without replaying missed frames.
            due=(due==0||now-due>=interval?now:due)+interval;
            if(lastTick!=0)elapsed+=Math.min(110,Math.max(0,ms-lastTick));
            lastTick=ms;
            paintSnow();
        }
        if(running)clock.postFrameCallback(redraw);
    }
    private void startSnow(){
        if(!running&&visible()&&motion()){
            running=true;budget.reset();due=lastTick=0;
            clock.postFrameCallback(redraw);
        }
    }
    private void stopSnow(){
        if(running){running=false;clock.removeFrameCallback(redraw);}
    }
    @Override protected void onDetachedFromWindow(){stopSnow();super.onDetachedFromWindow();}
    Season(Home home,int type,boolean garland){
        super(home);
        scale=getResources().getDisplayMetrics().density;
        snow=type;lights=garland;
        particles=type==0?null:new float[15*(type==2?12:2)];
        power=home.getSystemService(PowerManager.class);
        setImportantForAccessibility(IMPORTANT_FOR_ACCESSIBILITY_NO);
    }
    private boolean rightSide;
    static void overlay(Home h,android.app.Dialog page){
        if(!h.getSharedPreferences("wave",0).getBoolean("stringLights",false))return;
        View decor=page.getWindow().getDecorView();
        if(!(decor instanceof FrameLayout)||decor.findViewWithTag("pageLights")!=null)return;
        Season strand=new Season(h,0,true);strand.rightSide=h.tablet!=null;
        strand.setTag("pageLights");((FrameLayout)decor).addView(strand,-1,-1);
    }
    static void apply(Home h,FrameLayout frame){
        View oldPlane=frame.findViewWithTag("snowPlane");
        if(oldPlane!=null)frame.removeView(oldPlane);
        View strand=frame.findViewWithTag("homeLights");
        if(strand!=null)frame.removeView(strand);
        View old=frame.findViewWithTag("season");
        if(old!=null)frame.removeView(old);
        SharedPreferences p=h.getSharedPreferences("wave",0);
        int snow=p.getInt("snowEffect",0);
        boolean lights=p.getBoolean("stringLights",false);
        for(String tag:new String[]{"snowEffect","stringLights"}){
            ImageButton b=frame.findViewWithTag(tag);
            if(b!=null){boolean on=tag.equals("snowEffect")?snow>0:lights;b.setSelected(on);b.setColorFilter(on?PINK:MUTED);}
        }
        if(snow==0&&!lights)return;
        // Keep the static lights in a separate display list while flakes move.
        if(lights&&snow!=0){
            Season bulbs=new Season(h,0,true);bulbs.setTag("homeLights");frame.addView(bulbs,-1,-1);
        }
        Season layer=new Season(h,snow,snow==0&&lights);
        layer.setTag("season");
        frame.addView(layer,-1,-1);
        if(h.tablet!=null&&snow!=0)layer.attachSurface(frame);
    }
    @Override protected void onVisibilityChanged(View v,int visible){
        super.onVisibilityChanged(v,visible);
        if(budget!=null){if(visible==VISIBLE)startSnow();else stopSnow();}
    }
    @Override protected void onWindowVisibilityChanged(int visibility){
        super.onWindowVisibilityChanged(visibility);
        if(visibility==VISIBLE)startSnow();else stopSnow();
    }
    @Override public void onWindowFocusChanged(boolean active){super.onWindowFocusChanged(active);if(active)startSnow();else stopSnow();}
    @Override public void onScreenStateChanged(int state){super.onScreenStateChanged(state);if(state==SCREEN_STATE_ON)startSnow();else stopSnow();}
    @Override protected void onDraw(Canvas c){
        float w=getWidth(),h=getHeight(),s=scale;
        if(w<=0||h<=0)return;
        if(lights){
            int origin=rightSide?Math.max(0,((Home)getContext()).getWindow().getDecorView().getWidth()-getWidth()):0;
            w+=origin;
            float len=(w+h)*2;
            int n=(int)(len/(s*38));
            for(int i=0;i<n;i++){
                float a=i*len/n;
                float inset=s*(3+(i%3)*1.5f);
                float x=a<w?a:a<w+h?w-inset:a<w*2+h?w*2+h-a:inset;
                float y=a<w?inset:a<w+h?a-w:a<w*2+h?h-inset:len-a;
                x-=origin;if(x<0)continue;
                ink.setColor(colors[i%4]);ink.setAlpha(38);c.drawCircle(x,y,5.5f*s,ink);
                ink.setAlpha(215);c.drawCircle(x,y,2.4f*s,ink);
            }
        }
        if(snow==0||(surfaceReady&&!painting&&c.isHardwareAccelerated()))return;
        if(running&&!motion())stopSnow();
        else if(!running)startSnow();
        double time=elapsed*.001;
        int n=Math.min(60,Math.max(24,(int)(w/s*h/s/12000)/4*4));
        ink.setColor(Color.WHITE);
        ink.setStrokeCap(Paint.Cap.ROUND);
        for(int layer=0;layer<4;layer++){
            float radius=s*(snow==3?3+layer:snow==2?3+layer*.65f:1+layer*.44f);
            ink.setAlpha(snow==3?50+layer*14:95+layer*23);
            int k=0;
            for(int i=layer;i<n;i+=4){
                float x=(float)(w*(.04+.92*((i*.618034+.3)%1))+s*10*Math.sin(time*.6+i));
                double phase=(i/4+.14+layer*.23+.09*Math.sin(i*7.0))/(n/4);
                float y=(float)(((h+16*s)*phase+time*s*(15+layer*6))%(h+16*s))-8*s;
                if(snow==2){
                    for(int j=-1;j<=1;j++){
                        float dx=j==0?radius:radius*.5f,dy=j*radius*.87f;
                        particles[k++]=x-dx;particles[k++]=y-dy;
                        particles[k++]=x+dx;particles[k++]=y+dy;
                    }
                }else{particles[k++]=x;particles[k++]=y;}
            }
            ink.setStrokeWidth(snow==2?s:radius*2);
            if(snow==2)c.drawLines(particles,0,k,ink);else c.drawPoints(particles,0,k,ink);
        }
    }
    static void shortcuts(Home h,LinearLayout header){
        SharedPreferences p=h.getSharedPreferences("wave",0);
        for(boolean snow:new boolean[]{true,false}){
            String key=snow?"snowEffect":"stringLights";
            String title=snow?lang("Snow","Снег"):lang("String lights","Гирлянда");
            ImageButton button=WaveUI.icon(h,snow?R.drawable.winter_snow:R.drawable.winter_lights,20,MUTED,title,()->{});
            button.setTag(key);button.setTooltipText(title);
            Runnable refresh=()->{
                boolean on=snow?p.getInt(key,0)>0:p.getBoolean(key,false);
                button.setSelected(on);button.setColorFilter(on?PINK:MUTED);
            };
            button.setOnClickListener(v->{
                if(snow){
                    int old=p.getInt(key,0);
                    if(old>0)p.edit().putInt("lastSnow",old).putInt(key,0).apply();
                    else p.edit().putInt(key,p.getInt("lastSnow",1)).apply();
                }else p.edit().putBoolean(key,!p.getBoolean(key,false)).apply();
                refresh.run();h.season();
            });
            if(snow)button.setOnLongClickListener(v->{
                GraphiteMenu.show(h,v,title,java.util.Arrays.asList(lang("Off","Выкл."),lang("Classic","Снег"),lang("Flakes","Хлопья"),lang("Circles","Круги")),n->{
                    p.edit().putInt(key,n).apply();refresh.run();h.season();
                },0,p.getInt(key,0),null);return true;
            });
            refresh.run();header.addView(button,dp(h,44),dp(h,44));
        }
    }
    static void settings(Home h,LinearLayout body,SharedPreferences prefs){
        String[] names={lang("Off","Выкл."),lang("Classic","Снег"),lang("Flakes","Хлопья"),lang("Circles","Круги")};
        body.addView(text(h,lang("Winter","Зима"),15,WHITE),-1,-2);
        LinearLayout row=line(h,false);
        for(int n=0;n<names.length;n++){
            int id=n;
            TextView choice=h.button(names[n],()->{
                prefs.edit().putInt("snowEffect",id).apply();
                for(int i=0;i<row.getChildCount();i++)WaveUI.select((TextView)row.getChildAt(i),id==i,10);
                h.season();
            });
            choice.setTextSize(12);choice.setPadding(0,0,0,0);
            WaveUI.select(choice,prefs.getInt("snowEffect",0)==id,10);
            LinearLayout.LayoutParams slot=new LinearLayout.LayoutParams(0,dp(h,44),1);
            if(n!=0)slot.setMarginStart(dp(h,6));row.addView(choice,slot);
        }
        body.addView(row,-1,-2);
        for(String key:new String[]{"stringLights","showRecord","spinRecord"}){
            Switch toggle=Solid.toggle(h,"");
            toggle.setText(key.equals("stringLights")?lang("String lights","Гирлянда"):key.equals("showRecord")?
                    lang("Show record","Показывать пластинку"):lang("Spin record label","Вращать этикетку"));
            toggle.setTextColor(WHITE);toggle.setMinHeight(dp(h,46));
            toggle.setChecked(prefs.getBoolean(key,false));
            toggle.setOnCheckedChangeListener((b,on)->{
                prefs.edit().putBoolean(key,on).apply();
                if(key.equals("stringLights"))h.season();
                else{if(h.tablet!=null)h.tablet.style();h.now();}
            });
            body.addView(toggle,-1,-2);
        }
    }

    // Keep the grooves fixed and animate only the center label.
    static final class Disc extends ImageView {
        private final Library app;
        private final SharedPreferences prefs;
        private float angle;
        private android.graphics.drawable.Drawable label;
        private boolean loading;
        // The same two layers as the desktop deck. Decode only on first reveal.
        private void loadArt(){
            if(loading||label!=null)return;
            loading=true;
            new Thread(()->{
                android.graphics.drawable.Drawable face=app.getDrawable(R.drawable.desktop_label);
                android.graphics.drawable.Drawable grooves=app.getDrawable(R.drawable.desktop_grooves);
                post(()->{
                    loading=false;
                    if(!isAttachedToWindow())return;
                    label=face;
                    setImageDrawable(grooves);
                    layoutLabel(getWidth(),getHeight());invalidate();
                });
            },"record-art").start();
        }
        private void layoutLabel(int width,int height){
            if(label==null)return;
            int x=width/2,y=height/2,r=Math.round(Math.min(width,height)*.22f);
            label.setBounds(x-r,y-r,x+r,y+r);
        }
        @Override protected void onSizeChanged(int w,int h,int oldW,int oldH){
            super.onSizeChanged(w,h,oldW,oldH);layoutLabel(w,h);
        }
        private long last;
        private final Budget budget=new Budget();
        Disc(Home h){
            super(h);
            app=(Library)h.getApplication();prefs=h.getSharedPreferences("wave",0);
            setScaleType(ScaleType.FIT_XY);
        }
        @Override public void onWindowFocusChanged(boolean active){super.onWindowFocusChanged(active);last=0;if(active){budget.reset();invalidate();}}
        @Override protected void onAttachedToWindow(){super.onAttachedToWindow();app.discs.add(this);}
        @Override protected void onDetachedFromWindow(){app.discs.remove(this);super.onDetachedFromWindow();}
        @Override protected void onDraw(Canvas c){
            if(label==null){loadArt();return;}
            super.onDraw(c);
            boolean live=prefs.getBoolean("spinRecord",false)&&app.player!=null&&app.player.playing&&isShown()&&hasWindowFocus()&&getWindowVisibility()==VISIBLE&&android.animation.ValueAnimator.areAnimatorsEnabled();
            long now=SystemClock.uptimeMillis();
            if(live&&last!=0)angle=(angle+.072f*Math.min(100,now-last))%360;
            last=live?now:0;
            int saved=c.save();
            c.rotate(angle,getWidth()*.5f,getHeight()*.5f);
            label.draw(c);
            c.restoreToCount(saved);
            int delay=live?Math.max(38,1000/budget.fps(now)):0;
            if(delay>0)postInvalidateDelayed(delay);
        }
    }
}
