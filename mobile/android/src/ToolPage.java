package com.tohrumeow.osuwave.preview;

import android.app.Dialog;
import android.view.*;
import android.widget.*;
import android.graphics.*;
import java.util.*;
import static com.tohrumeow.osuwave.preview.Home.*;
import static com.tohrumeow.osuwave.preview.TrackOptions.lang;
import static com.tohrumeow.osuwave.preview.Words.t;

/** Player tools share live transport, artwork and the player's existing analysis. */
final class ToolPage {
    static void show(Home h,Dialog page,LinearLayout body,Player p,java.util.function.Supplier<byte[]> waveform){
        ScrollView scroll=new ScrollView(h);scroll.setBackground(h.design.surface());scroll.setVerticalScrollBarEnabled(false);
        WaveUI.edge(page.getWindow());scroll.setFillViewport(true);
        android.content.res.Configuration config=h.getResources().getConfiguration();
        boolean split=config.screenWidthDp>=760&&config.screenWidthDp>config.screenHeightDp;
        LinearLayout root=line(h,!split);root.setBackground(h.design.surface());
        FrameLayout hero=new FrameLayout(h);
        ImageView art=new ImageView(h);art.setScaleType(ImageView.ScaleType.CENTER_CROP);
        if(h.sleeve.artwork()!=null)art.setImageBitmap(h.sleeve.artwork());else MapArt.bindLarge(art,p.track);
        hero.addView(art,-1,-1);
        LinearLayout overlay=line(h,true);overlay.setPadding(dp(h,22),0,dp(h,22),0);
        overlay.setBackground(new android.graphics.drawable.GradientDrawable(android.graphics.drawable.GradientDrawable.Orientation.TOP_BOTTOM,
            new int[]{0x80000000,0x33101012,0xcf101012,WaveUI.SURFACE}));
        LinearLayout bar=line(h,false);
        LinearLayout.LayoutParams left=new LinearLayout.LayoutParams(dp(h,44),dp(h,46));
        bar.addView(WaveUI.icon(h,R.drawable.glyph_chevron,20,WHITE,t(R.string.back),page::dismiss),left);
        TextView caption=text(h,t(R.string.wave_now),13,WHITE);caption.setTypeface(face(h,true));caption.setGravity(Gravity.CENTER);bar.addView(caption,stretch());
        LinearLayout.LayoutParams right=new LinearLayout.LayoutParams(dp(h,44),dp(h,46));
        bar.addView(WaveUI.icon(h,R.drawable.glyph_dots,22,WHITE,t(R.string.pc_more),()->WaveUI.choices(h,t(R.string.pc_more),
            Arrays.asList(t(R.string.add_to),t(R.string.wave_queue)),n->{if(n==0)h.editList(p.track,p.track);else p.showQueue(h);})),right);
        overlay.addView(bar,-1,dp(h,54));overlay.addView(new Space(h),new LinearLayout.LayoutParams(-1,0,1));
        LinearLayout row=line(h,false);LinearLayout info=labels(h,p.track.title,p.track.artist);
        info.setPadding(0,0,dp(h,10),0);((TextView)info.getChildAt(0)).setTextSize(22);((TextView)info.getChildAt(1)).setTextSize(14);row.addView(info,stretch());
        ImageButton play=WaveUI.icon(h,R.drawable.glyph_play,20,WaveUI.SURFACE,t(R.string.play),p::toggle);
        play.setBackground(bg(h,WHITE,24));row.addView(play,dp(h,46),dp(h,46));overlay.addView(row,-1,-2);
        View plot=new View(h){
            final Paint brush=new Paint(Paint.ANTI_ALIAS_FLAG);
            protected void onDraw(Canvas c){
                int width=getWidth(),count=Math.max(1,width/dp(h,4));float fraction=(float)p.position()/Math.max(1,p.duration());
                byte[] data=h.tablet==null?waveform.get():h.tablet.waveform();
                if(data==null&&p.track!=null)data=p.track.waveform;
                float[] live=p.guest!=null?p.guest.levels():null;
                for(int i=0;i<count;i++){
                    int x=i*width/count;
                    float a=live!=null&&live.length>0?live[i*live.length/count]:data==null||data.length==0?0:(data[i*data.length/count]&255)/255f;
                    float level=Math.max(dp(h,1),a*getHeight()*.7f),base=getHeight()*.73f;
                    brush.setColor(i<count*fraction?PINK:WHITE);c.drawRect(x,base-level,x+dp(h,2),base,brush);
                    brush.setAlpha(96);c.drawRect(x,base+2,x+dp(h,2),base+level*.32f+2,brush);
                }
            }
        };
        if(p.guest==null)plot.setOnTouchListener((v,e)->{
            if(e.getActionMasked()==MotionEvent.ACTION_UP)p.seek((int)(Math.min(1,Math.max(0,e.getX()/v.getWidth()))*p.duration()));
            return true;
        });
        overlay.addView(new Space(h),-1,dp(h,22));
        overlay.addView(plot,-1,dp(h,47));LinearLayout time=line(h,false);
        TextView from=text(h,"",11,PINK);time.addView(from,stretch());time.addView(text(h,stamp(p.duration()),11,MUTED));
        overlay.addView(time,-1,dp(h,18));hero.addView(overlay,-1,-1);
        if(split){
            root.addView(hero,new LinearLayout.LayoutParams(0,-1,.46f));
            root.addView(scroll,new LinearLayout.LayoutParams(0,-1,.54f));scroll.addView(body);
        }else{
            scroll.addView(root);
            root.addView(hero,-1,dp(h,220));
            root.addView(body,new LinearLayout.LayoutParams(-1,-2,1));
            scroll.addOnLayoutChangeListener((v,l,t,r,b,ol,ot,or,ob)->{
                int top=overlay.getPaddingTop()-dp(h,2);
                int free=Math.max(0,b-t-top-v.getPaddingBottom()-dp(h,814));
                int height=top+dp(h,220)+Math.round(.38f*free);
                if(hero.getLayoutParams().height!=height){hero.getLayoutParams().height=height;hero.post(hero::requestLayout);}
            });
        }
        View surface=split?root:scroll;
        surface.setOnApplyWindowInsetsListener((v,i)->{
            int top=i.getSystemWindowInsetTop(),bottom=WaveUI.bottom(h,i);
            overlay.setPadding(dp(h,22)+i.getSystemWindowInsetLeft(),top+dp(h,2),dp(h,22)+(split?0:i.getSystemWindowInsetRight()),split?bottom:0);
            if(!split&&scroll.getHeight()==0)hero.getLayoutParams().height=dp(h,220)+top;
            scroll.setPadding(0,split?top:0,split?i.getSystemWindowInsetRight():0,bottom);
            return i;
        });
        Maps.Track original=p.track;
        Runnable tick=new Runnable(){
            public void run(){
                if(!page.isShowing())return;
                if(p.track!=original){page.dismiss();return;}
                if(overlay.hasWindowFocus()&&(split||hero.getBottom()>scroll.getScrollY())){
                    from.setText(stamp(p.position()));play.setImageResource(p.playing?R.drawable.glyph_pause:R.drawable.glyph_play);
                    play.setContentDescription(t(p.playing?R.string.pause:R.string.play));plot.invalidate();
                }
                root.postDelayed(this,p.playing&&overlay.hasWindowFocus()?250:750);
            }
        };
        page.setContentView(surface);page.setOnDismissListener(d->root.removeCallbacks(tick));page.show();root.post(tick);
    }
    static void action(Home h,LinearLayout box,String title,int icon,Runnable tap){
        boolean mix=icon==R.drawable.glyph_sliders;
        LinearLayout item=line(h,false);WaveUI.rounded(item,WaveUI.choice(h,false,11));item.setOnClickListener(v->tap.run());
        item.setPadding(dp(h,14),0,dp(h,15),0);
        ImageView symbol=new ImageView(h);symbol.setScaleType(ImageView.ScaleType.CENTER);
        symbol.setImageDrawable(Solid.icon(h,mix?5:6,20,WHITE));item.addView(symbol,dp(h,22),dp(h,34));
        TextView label=text(h,title,14,WHITE);label.setTypeface(face(h,true));label.setPadding(dp(h,11),0,dp(h,5),0);
        item.addView(label,stretch());
        if(mix)item.addView(new View(h){
            final Paint paint=new Paint(Paint.ANTI_ALIAS_FLAG);
            protected void onDraw(Canvas c){
                paint.setStrokeWidth(dp(h,1));paint.setStrokeCap(Paint.Cap.ROUND);
                for(int n=0;n<19;n++){
                    float y=dp(h,2)+(float)Math.abs(Math.sin(n*2.7)*Math.sin(n*.18+.8))*dp(h,8);
                    paint.setColor(n<9?Solid.PINK:0xffada6cb);float x=dp(h,2+3*n);
                    c.drawLine(x,getHeight()/2f-y,x,getHeight()/2f+y,paint);
                }
            }
        },dp(h,60),dp(h,28));
        else{
            TextView value=text(h,"",13,MUTED);value.setMaxWidth(dp(h,95));
            value.getViewTreeObserver().addOnWindowFocusChangeListener(focused->{if(focused){
                String marker=h.getSharedPreferences("wave",0).getString("seekMarker","line");
                value.setText("line".equals(marker)?lang("Line","Линия"):marker);
            }});
            item.addView(value);
        }
        ImageView arrow=new ImageView(h);arrow.setImageDrawable(WaveUI.glyph(h,R.drawable.glyph_right,14,MUTED));
        arrow.setScaleType(ImageView.ScaleType.CENTER_INSIDE);arrow.setPadding(dp(h,4),dp(h,4),dp(h,4),dp(h,4));
        LinearLayout.LayoutParams end=new LinearLayout.LayoutParams(dp(h,22),dp(h,34));end.leftMargin=dp(h,12);item.addView(arrow,end);
        LinearLayout.LayoutParams lp=new LinearLayout.LayoutParams(-1,dp(h,60));lp.topMargin=dp(h,10);box.addView(item,lp);
    }
    static final class Ruler extends SeekBar {
        private final Paint ink=new Paint(Paint.ANTI_ALIAS_FLAG);
        private final Home home;
        private final Path needle=new Path();
        Ruler(Home h){
            super(h);home=h;setThumb(null);setProgressDrawable(null);setPadding(dp(h,7),0,dp(h,7),0);
        }
        protected synchronized void onDraw(Canvas canvas){
            float width=getWidth()-getPaddingLeft()-getPaddingRight(),y=getHeight()*.37f;
            float fraction=getProgress()/(float)getMax();ink.setTextSize(dp(home,11));
            for(int i=0;i<=70;i++){
                float x=getPaddingLeft()+width*i/70f,length=dp(home,i%10==0?16:6+i%3*2);
                ink.setColor(i<=fraction*70?PINK:0xff66666b);ink.setStrokeWidth(dp(home,1));
                canvas.drawLine(x,y-length,x,y+length,ink);
                if(i%20==10){
                    ink.setColor(MUTED);ink.setTextAlign(i==70?Paint.Align.RIGHT:Paint.Align.CENTER);
                    canvas.drawText(java.text.NumberFormat.getInstance(Words.locale()).format((i+10)/40f)+"×",x,getHeight()-dp(home,3),ink);
                }
            }
            float x=getPaddingLeft()+width*fraction;ink.setStrokeWidth(dp(home,3));ink.setColor(PINK);
            canvas.drawLine(x,0,x,2*y,ink);
            needle.reset();needle.moveTo(x-dp(home,5),0);needle.lineTo(x+dp(home,5),0);needle.lineTo(x,dp(home,7));needle.close();canvas.drawPath(needle,ink);
        }
    }
    static final class Fader extends SeekBar {
        private final Paint ink=new Paint(Paint.ANTI_ALIAS_FLAG);
        private final int gap;
        Fader(Home h,int max,int value,java.util.function.IntConsumer change){
            super(h);gap=dp(h,13);setMax(max);setProgress(value);setThumb(null);setProgressDrawable(null);
            setOnSeekBarChangeListener(new OnSeekBarChangeListener(){
                public void onStartTrackingTouch(SeekBar s){}
                public void onStopTrackingTouch(SeekBar s){}
                public void onProgressChanged(SeekBar s,int progress,boolean user){if(user)change.accept(progress);}
            });
            setOnTouchListener((v,e)->{
                int a=e.getActionMasked();
                if(a==MotionEvent.ACTION_CANCEL||a==MotionEvent.ACTION_UP)v.getParent().requestDisallowInterceptTouchEvent(false);
                else v.getParent().requestDisallowInterceptTouchEvent(true);
                if(a!=MotionEvent.ACTION_CANCEL){
                    int next=Math.max(0,Math.min(max,Math.round((1-(e.getY()-gap)/(getHeight()-2f*gap))*max)));
                    if(next!=getProgress())change.accept(next);
                }
                return true;
            });
        }
        protected synchronized void onDraw(Canvas c){
            float x=getWidth()/2f,y=gap+(getHeight()-gap*2)*(1-getProgress()/(float)Math.max(1,getMax()));
            ink.setStrokeCap(Paint.Cap.ROUND);ink.setStrokeWidth(gap*.29f);
            ink.setColor(0xff45454a);c.drawLine(x,gap,x,getHeight()-gap,ink);
            ink.setColor(PINK);c.drawLine(x,y,x,getHeight()-gap,ink);
            ink.setColor(WHITE);c.drawCircle(x,y,gap*.56f,ink);
        }
    }
}
