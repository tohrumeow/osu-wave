package com.tohrumeow.osuwave.preview;

import android.app.Dialog;
import android.graphics.*;
import android.graphics.drawable.*;
import android.view.*;
import android.widget.*;
import java.util.List;
import static com.tohrumeow.osuwave.preview.Home.*;
import static com.tohrumeow.osuwave.preview.Words.t;

final class WaveUI {
    static final int RADIUS=11, SURFACE=0xff101012;
    static void rounded(View view,Drawable surface){
        view.setBackground(surface);
        view.setOutlineProvider(ViewOutlineProvider.BACKGROUND);
        view.setClipToOutline(true);
    }
    static Drawable panel(android.content.Context c,int radius){
        GradientDrawable g=bg(c,0x7919191d,RADIUS);
        g.setStroke(dp(c,1),0x19ffffff);return g;
    }
    static Drawable choice(android.content.Context c,boolean on,int radius){
        return new Graphite(c,on,9,2);
    }
    static void unboxed(TextView control){
        control.setClipToOutline(false);
        control.setBackground(new android.graphics.drawable.RippleDrawable(
            android.content.res.ColorStateList.valueOf(0x20ffffff),null,bg(control.getContext(),WHITE,RADIUS)));
    }
    static void separate(ListView list){
        int inset=dp(list.getContext(),10);
        list.setDivider(new android.graphics.drawable.InsetDrawable(
            new android.graphics.drawable.ColorDrawable(0x24ffffff),inset,0,inset,0));
        list.setDividerHeight(Math.max(1,Math.round(list.getResources().getDisplayMetrics().density*.55f)));
    }
    static void select(TextView button,boolean active,int radius){
        Solid.state(button,active);
    }
    // A deterministic record sleeve for tracks without a local image. No network lookups.
    private static final int[] JACKETS={R.drawable.jacket0,R.drawable.jacket1,R.drawable.jacket2,R.drawable.jacket3,R.drawable.jacket4,
        R.drawable.jacket5,R.drawable.jacket6,R.drawable.jacket7,R.drawable.jacket8,R.drawable.jacket9};
    static int jacket(String name){
        int n=0;
        if(name!=null)for(int i=0;i<name.length();i++)n=(n*31+name.charAt(i))%10;
        return JACKETS[n];
    }
    // Some tablet taskbars report transient zero insets while still covering the controls.
    static void edge(Window window){
        window.addFlags(WindowManager.LayoutParams.FLAG_DRAWS_SYSTEM_BAR_BACKGROUNDS);
        if(android.os.Build.VERSION.SDK_INT>=29){
            window.setStatusBarContrastEnforced(false);
            window.setNavigationBarContrastEnforced(false);
        }
        window.setStatusBarColor(Color.TRANSPARENT);window.setNavigationBarColor(Color.TRANSPARENT);
        window.getDecorView().setSystemUiVisibility(View.SYSTEM_UI_FLAG_LAYOUT_STABLE|View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN|View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION);
    }
    static int bottom(Home h,WindowInsets i){
        return Math.max(i.getSystemWindowInsetBottom(),i.getStableInsetBottom());
    }
    static void insets(Home h,View v,int max,int gap){insets(h,v,max,gap,8);}
    static void insets(Home h,View v,int max,int gap,int top){
        int side=dp(h,gap);
        v.setPadding(side,dp(h,Math.min(top,12)),side,dp(h,16));
        v.setOnApplyWindowInsetsListener((view,i)->{
            int inset=dp(h,gap);
            view.setPadding(inset+i.getSystemWindowInsetLeft(),Math.max(dp(h,top),dp(h,4)+i.getSystemWindowInsetTop()),
                inset+i.getSystemWindowInsetRight(),Math.max(dp(h,12),bottom(h,i)));return i;
        });
    }
    static Drawable glyph(Home h,int id,int size,int color){
        Drawable d=h.getDrawable(id).mutate();
        d.setTint(color);d.setBounds(0,0,dp(h,size),dp(h,size));return d;
    }
    static ImageButton icon(Home h,int id,int size,int ink,String label,Runnable task){
        ImageButton b=new ImageButton(h){
            @Override protected void onSizeChanged(int w,int height,int oldW,int oldH){
                int x=Math.max(0,(w-dp(h,size))/2),y=Math.max(0,(height-dp(h,size))/2);
                setPadding(x,y,x,y);super.onSizeChanged(w,height,oldW,oldH);
            }
        };
        Graphite.tool(b);Graphite.protect(b,b.getBackground(),false,true);b.setScaleType(ImageView.ScaleType.FIT_CENTER);
        b.setImageResource(id);b.setColorFilter(ink);b.setContentDescription(label);
        b.setOnClickListener(v->GraphiteMenu.click(v,task));return b;
    }
    static TextView brand(Home h){return brand(h,false);}
    static TextView brand(Home h,boolean fit){
        TextView logo=fit?styleText(new HeaderBrand(h),h,"osu!wave",24,WHITE):text(h,"osu!wave",24,WHITE);
        logo.setTypeface(face(h,true));logo.setLetterSpacing(-1.1f/24);
        Drawable disc=h.getDrawable(R.drawable.wave_logo);disc.setBounds(0,0,dp(h,32),dp(h,32));
        logo.setCompoundDrawables(disc,null,null,null);logo.setCompoundDrawablePadding(dp(h,8));
        return logo;
    }
    // Fit before the first layout pass. Insets and split-screen resize the
    // weighted slot, so use its actual measured width rather than screen width.
    private static final class HeaderBrand extends TextView {
        private int lastWidth;
        HeaderBrand(Home home){super(home);}
        @Override protected void onMeasure(int spec,int heightSpec){
            int width=MeasureSpec.getSize(spec);
            if(width>0&&width!=lastWidth&&MeasureSpec.getMode(spec)==MeasureSpec.EXACTLY){
                lastWidth=width;
                android.content.Context h=getContext();
                int size=dp(h,width>=dp(h,150)?39:width>=dp(h,115)?34:27);
                Drawable logo=getCompoundDrawables()[0];
                logo.setBounds(0,0,size,size);
                setCompoundDrawables(logo,null,null,null);
                setCompoundDrawablePadding(dp(h,4));
                int room=width-getCompoundPaddingLeft()-getCompoundPaddingRight()-dp(h,2);
                android.text.TextPaint paint=new android.text.TextPaint(getPaint());
                int lo=dp(h,12),hi=dp(h,28);
                while(lo<hi){
                    int mid=(lo+hi+1)/2;
                    paint.setTextSize(mid);
                    if(paint.measureText("osu!wave")<=room)lo=mid;else hi=mid-1;
                }
                setTextSize(android.util.TypedValue.COMPLEX_UNIT_PX,lo);
            }
            super.onMeasure(spec,heightSpec);
        }
    }
    // The transparent margins belong to the CSS shadows, outside the visible deck.
    static boolean showDisc(Home h){return h.getSharedPreferences("wave",0).getBoolean("showRecord",false);}
    static int deckWidth(Home h,int side){return h.design.desktop()?side*467/320:side*348/246;}
    static FrameLayout.LayoutParams plateSize(Home h,int side){
        return new FrameLayout.LayoutParams(side*96/100,side*96/100,Gravity.CENTER);
    }
    static boolean originalCover(Home h){
        return h.getSharedPreferences("wave",0).getBoolean("originalCover",false);
    }
    // Size the actual outline to the image, without letterbox bars.
    static final class PlayerCover extends ImageView {
        private final boolean fixedJacket;
        PlayerCover(Home h){this(h,false);}
        PlayerCover(Home h,boolean fixedJacket){super(h);this.fixedJacket=fixedJacket;}
        // Shadows may overflow the deck. A center-cropped bitmap must never do so.
        @Override protected void onDraw(Canvas canvas){
            int save=canvas.save();
            canvas.clipRect(0,0,getWidth(),getHeight());
            super.onDraw(canvas);
            canvas.restoreToCount(save);
        }
        void fit(boolean original,int side){
            setScaleType(original?ScaleType.FIT_CENTER:ScaleType.CENTER_CROP);
            int size=original?ViewGroup.LayoutParams.WRAP_CONTENT:side;
            setLayoutParams(new FrameLayout.LayoutParams(size,size,Gravity.CENTER));
        }
        @Override protected void onMeasure(int w,int h){
            Drawable art=getDrawable();
            if(getScaleType()!=ScaleType.FIT_CENTER||art==null||art.getIntrinsicWidth()<1||art.getIntrinsicHeight()<1){
                super.onMeasure(w,h);return;
            }
            int width=art.getIntrinsicWidth(),height=art.getIntrinsicHeight();
            float k=Math.min(MeasureSpec.getSize(w)/(float)width,MeasureSpec.getSize(h)/(float)height);
            setMeasuredDimension(Math.max(1,Math.round(width*k)),Math.max(1,Math.round(height*k)));
        }
    }
    static void styleDeck(Home h,FrameLayout deck,ImageView cover,int side){
        boolean pc=h.design.desktop();
        ImageView plate=(ImageView)deck.getChildAt(0);
        boolean original=cover instanceof PlayerCover&&!((PlayerCover)cover).fixedJacket&&originalCover(h);
        if(cover instanceof PlayerCover)((PlayerCover)cover).fit(original,side);
        plate.setLayoutParams(plateSize(h,side));
        deck.addOnLayoutChangeListener(new View.OnLayoutChangeListener(){
            public void onLayoutChange(View view,int x,int y,int r,int b,int px,int py,int pr,int pb){
                deck.removeOnLayoutChangeListener(this);
                positionDisc(h,deck,cover,original,false);
            }
        });
        if(cover instanceof PlayerCover)cover.setOnClickListener(v->{
            if(original)return;
            h.getSharedPreferences("wave",0).edit().putBoolean("showRecord",!showDisc(h)).apply();
            positionDisc(h,deck,cover,false,true);
        });
        int style=h.design.variant(),radius=style==2?22:pc||h.design.vinyl()?3:5;
        cover.setBackground(bg(h,PANEL,radius));
        Drawable gloss=original?null:h.getDrawable(pc?R.drawable.pc_gloss:R.drawable.jacket_gloss);
        if(!original&&style==1){
            GradientDrawable stroke=bg(h,0,radius);stroke.setStroke(dp(h,2),PINK);
            gloss=new android.graphics.drawable.LayerDrawable(new android.graphics.drawable.Drawable[]{gloss,stroke});
        }
        cover.setForeground(gloss);cover.setElevation(dp(h,style==2?10:0));
    }
    private static void positionDisc(Home h,FrameLayout deck,ImageView cover,boolean original,boolean animate){
        View plate=deck.getChildAt(0);
        boolean open=!original&&showDisc(h);
        float offset=open?(deck.getWidth()-cover.getWidth())/2f:0;
        plate.animate().cancel();cover.animate().cancel();
        cover.setContentDescription(TrackOptions.lang("Show or hide record","Показать или скрыть пластинку"));
        if(!animate){
            cover.setTranslationX(-offset);plate.setTranslationX(offset);plate.setVisibility(open?View.VISIBLE:View.GONE);
            return;
        }
        plate.setVisibility(View.VISIBLE);
        cover.animate().translationX(-offset).setDuration(320).start();
        plate.animate().translationX(offset).setDuration(320).withEndAction(()->{
            if(!showDisc(h))plate.setVisibility(View.GONE);
        }).start();
    }
    static FrameLayout deck(Home h,ImageView cover,int side){
        FrameLayout deck=new FrameLayout(h);deck.setClipChildren(false);
        ImageView plate=new Season.Disc(h);
        plate.setScaleType(ImageView.ScaleType.FIT_XY);
        deck.addView(plate);
        cover.setScaleType(ImageView.ScaleType.CENTER_CROP);
        cover.setClipToOutline(true);
        deck.addView(cover,new FrameLayout.LayoutParams(side,side,Gravity.CENTER));
        styleDeck(h,deck,cover,side);
        deck.addOnLayoutChangeListener((v,x,y,end,b,ox,oy,oe,ob)->{
            if(end-x!=oe-ox||b-y!=ob-oy)positionDisc(h,deck,cover,cover instanceof PlayerCover&&!((PlayerCover)cover).fixedJacket&&originalCover(h),false);
        });
        return deck;
    }
    static void tab(Home h,TextView v,boolean active,boolean full){
        v.setTextColor(active?PINK:h.design.muted());v.setSelected(active);
        GradientDrawable bar=bg(h,active?PINK:0x15ffffff,0);
        int width=full||!active?-1:Math.round(android.text.Layout.getDesiredWidth(v.getText(),v.getPaint()));
        android.graphics.drawable.LayerDrawable layer=new LayerDrawable(new Drawable[]{bar});
        layer.setLayerSize(0,width,dp(h,active?2:1));
        layer.setLayerGravity(0,Gravity.BOTTOM|(full||!active?Gravity.FILL_HORIZONTAL:v.getGravity()&Gravity.HORIZONTAL_GRAVITY_MASK));
        v.setClipToOutline(false);v.setBackground(layer);
    }
    static LinearLayout field(Home h,EditText search,Runnable filter){
        search(h,search);LinearLayout box=line(h,false);
        box.setBackground(search.getBackground());search.setBackground(null);
        box.addView(search,new LinearLayout.LayoutParams(0,-1,1));
        box.addView(icon(h,R.drawable.glyph_sliders,18,h.design.muted(),t(R.string.search),filter),dp(h,45),-1);
        LinearLayout.LayoutParams lp=new LinearLayout.LayoutParams(-1,dp(h,45));
        lp.setMargins(0,dp(h,15),0,dp(h,9));box.setLayoutParams(lp);
        return box;
    }
    static LinearLayout header(Home h,Dialog d,String title){
        // All full-page dialogs extend their surface under the system bars.
        // Insets belong to the content, including the entire rounded hit target.
        edge(d.getWindow());
        LinearLayout row=line(h,false);
        row.setMinimumHeight(dp(h,54));
        row.setGravity(Gravity.CENTER_VERTICAL);
        ImageButton back=icon(h,R.drawable.glyph_back,23,WHITE,t(R.string.back),d::dismiss);
        row.addView(back,dp(h,48),dp(h,48));
        TextView heading=text(h,title,19,WHITE);heading.setTypeface(face(h,true));heading.setLetterSpacing(-.7f/19);
        heading.setPadding(dp(h,8),0,0,0);heading.setSingleLine(false);row.addView(heading,stretch());
        return row;
    }
    static void search(Home h,EditText search){
        GradientDrawable g=bg(h,0x661a191f,RADIUS);
        g.setStroke(dp(h,1),0x15ffffff);search.setBackground(g);
        search.setPadding(dp(h,12),0,dp(h,12),0);search.setTextSize(14);
        search.setTypeface(face(h,false));search.setTextColor(WHITE);search.setHintTextColor(h.design.muted());
        search.setCompoundDrawables(glyph(h,R.drawable.glyph_search,19,h.design.muted()),null,null,null);
        search.setCompoundDrawablePadding(dp(h,12));
    }
    static void styleRow(Home h,TextView row,int icon,boolean primary){
        row.setCompoundDrawables(icon==R.drawable.scan_badge?Solid.icon(h,7,20,WHITE):glyph(h,icon,20,WHITE),null,glyph(h,R.drawable.glyph_right,16,MUTED),null);
        row.setCompoundDrawablePadding(dp(h,14));
        row.setPadding(dp(h,16),dp(h,10),dp(h,14),dp(h,10));
        row.setMinHeight(dp(h,60));row.setTextSize(15);row.setTextColor(WHITE);
        row.setGravity(Gravity.CENTER_VERTICAL);row.setSingleLine(false);
        select(row,primary,15);
    }
    static void choices(Home h,String title,List<String> items,java.util.function.IntConsumer onSelect){
        choices(h,title,items,onSelect,0);
    }
    static void choices(Home h,String title,List<String> items,java.util.function.IntConsumer onSelect,int keepOpenBefore){
        options(h,title,items,onSelect,keepOpenBefore,-1,null);
    }
    static void options(Home h,String title,List<String> items,java.util.function.IntConsumer onSelect,int keepOpenBefore,int selected,int[] icons){
        GraphiteMenu.show(h,null,title,items,onSelect,keepOpenBefore,selected,icons);
    }
    static void account(Home h,String username,int id,java.util.function.IntConsumer onSelect){
        ProfilePage.open(h,username,id,onSelect);
    }
    static Dialog hub(Home h,String username,int id,List<String> options,List<Runnable> actions){
        return menu(h,username,id,options,actions,false);
    }
    private static Dialog menu(Home h,String username,int id,List<String> options,List<Runnable> actions,boolean account){
        Dialog d=new Dialog(h,android.R.style.Theme_Material_NoActionBar);
        ScrollView scroll=new ScrollView(h);scroll.setBackground(h.design.surface());
        scroll.setVerticalScrollBarEnabled(false);scroll.setFillViewport(!account);
        scroll.setOnApplyWindowInsetsListener((v,i)->{
            int side=dp(h,h.tablet==null?16:24);
            v.setPadding(side+i.getSystemWindowInsetLeft(),i.getSystemWindowInsetTop(),
                side+i.getSystemWindowInsetRight(),bottom(h,i));
            return i;
        });
        LinearLayout body=line(h,true);body.setGravity(Gravity.TOP);scroll.addView(body);
        body.addView(header(h,d,account?t(R.string.wave_profile):"osu!wave Connect"),-1,-2);
        boolean split=!account&&h.getResources().getConfiguration().screenWidthDp>=760;
        LinearLayout shell=line(h,!split),left=line(h,true),right=line(h,true);
        shell.setGravity(Gravity.CENTER_VERTICAL);left.setGravity(Gravity.TOP);right.setGravity(Gravity.TOP);
        body.addView(shell,new LinearLayout.LayoutParams(-1,-2,split?1:0));
        LinearLayout.LayoutParams lead=split?new LinearLayout.LayoutParams(0,-2,.94f):new LinearLayout.LayoutParams(-1,-2);
        lead.rightMargin=split?dp(h,36):0;
        shell.addView(left,lead);shell.addView(right,split?new LinearLayout.LayoutParams(0,-2,1.06f):new LinearLayout.LayoutParams(-1,-2));
        if(!account){
            View diagram=new View(h){
                final Paint p=new Paint(3);
                Bitmap desktop,mobile;
                final Path mask=new Path();
                final RectF rect=new RectF();
                Bitmap preview(String name,int scale){
                    try(java.io.InputStream in=h.getAssets().open(name)){
                        BitmapFactory.Options opts=new BitmapFactory.Options();opts.inSampleSize=scale;
                        return BitmapFactory.decodeStream(in,null,opts);
                    }catch(java.io.IOException e){return null;}
                }
                @Override protected void onAttachedToWindow(){
                    super.onAttachedToWindow();
                    if(desktop!=null)return;
                    new Thread(()->{
                        Bitmap a=preview("connect-pc.png",2),b=preview("connect-mobile.png",4);
                        post(()->{if(isAttachedToWindow()){desktop=a;mobile=b;invalidate();}});
                    },"connect-preview").start();
                }
                void screen(Canvas c,Bitmap image,float x,float y,float w,float height,float r){
                    p.setColor(0xff77767d);c.drawRoundRect(x-2,y-2,x+w+2,y+height+2,r+2,r+2,p);
                    rect.set(x,y,x+w,y+height);p.setColor(0xff17171a);c.drawRoundRect(rect,r,r,p);
                    if(image==null)return;
                    mask.rewind();mask.addRoundRect(rect,r,r,Path.Direction.CW);
                    c.save();c.clipPath(mask);c.drawBitmap(image,null,rect,p);c.restore();
                }
                protected void onDraw(Canvas c){
                    float s=Math.min(getWidth()/344f,getHeight()/182f);
                    c.save();c.translate((getWidth()-s*344)/2,0);c.scale(s,s);
                    p.setColor(0xff75747a);c.drawRect(115,145,133,157,p);c.drawRoundRect(87,156,161,160,2,2,p);
                    screen(c,desktop,23,13,202,132,6);
                    screen(c,mobile,267,30,60,130,7);
                    p.setColor(0xde242429);c.drawRoundRect(210,81,282,111,15,15,p);
                    p.setColor(0x55ffffff);p.setStyle(Paint.Style.STROKE);p.setStrokeWidth(.8f);
                    c.drawRoundRect(210,81,282,111,15,15,p);p.setStyle(Paint.Style.FILL);
                    for(int i=0;i<13;i++){
                        float y=2+7*(float)Math.abs(Math.sin(i*1.35));
                        p.setColor(i%3==0?0xffb7b7bf:0xfff9f9ff);
                        c.drawRoundRect(218+i*4.5f,96-y,220+i*4.5f,96+y,1,1,p);
                    }
                    c.restore();
                }
            };
            left.addView(diagram,-1,dp(h,split?238:111));
        }
        if(id>0){
            LinearLayout profile=line(h,false);profile.setPadding(0,dp(h,6),0,dp(h,7));
            ImageView avatar=new ImageView(h);
            MapArt.avatar(avatar,((Library)h.getApplication()).login.profile());
            if(!account)avatar.setOnClickListener(v->{d.dismiss();h.account();});
            profile.addView(avatar,dp(h,46),dp(h,46));
            LinearLayout name=labels(h,username,"osu!  ·  #"+id);name.setPadding(dp(h,14),0,0,0);
            ((TextView)name.getChildAt(0)).setTextSize(19);profile.addView(name,stretch());left.addView(profile,-1,-2);
        }
        if(!account&&options.contains(t(R.string.pc_qr))){
            TextView guide=text(h,t(R.string.connect_hint),13,MUTED);guide.setSingleLine(false);
            guide.setLineSpacing(dp(h,3),1);guide.setPadding(0,dp(h,12),0,dp(h,6));left.addView(guide,-1,-2);
        }
        for(int i=0;i<options.size();i++){
            String name=options.get(i);Runnable tap=actions.get(i);
            boolean cloud=name.equals(t(R.string.cloud_music));
            int icon=cloud||name.equals(t(R.string.pc_restore))?R.drawable.wave_cloud:
                name.equals(t(R.string.visit))?R.drawable.wave_user:
                name.equals(t(R.string.sign_out))?R.drawable.wave_back_arrow:
                name.equals(t(R.string.pc_discover))?R.drawable.wave_discover:
                name.equals(t(R.string.pc_profile))?R.drawable.wave_tracks:
                name.equals(t(R.string.sign_in))?R.drawable.wave_user:
                name.equals(t(R.string.pc_forget))?R.drawable.wave_more:
                name.equals(t(R.string.pc_qr))?R.drawable.scan_badge:R.drawable.wave_computer;
            TextView row=h.button(name,()->{d.dismiss();tap.run();});
            styleRow(h,row,icon,i==0);
            row.setMinHeight(dp(h,48));
            row.setPadding(dp(h,13),dp(h,4),dp(h,12),dp(h,4));
            row.setTextSize(14);
            row.setSingleLine(false);
            LinearLayout.LayoutParams lp=new LinearLayout.LayoutParams(-1,-2);
            if(!account){
                if(h.tablet!=null)row.setTextSize(16);
                if(split)row.setMinHeight(dp(h,58));
            }
            lp.topMargin=dp(h,split?9:4);right.addView(row,lp);
        }
        if(!account){
            if(!split)body.addView(new Space(h),new LinearLayout.LayoutParams(-1,0,1));
            TextView note=text(h,t(R.string.cloud_terms),h.tablet==null?12:14,MUTED);note.setSingleLine(false);
            note.setLineSpacing(dp(h,1),1);note.setPadding(0,dp(h,10),0,dp(h,6));body.addView(note,-1,-2);
        }
        if(!account&&h.tablet!=null)body.addView(h.tabletMini(d::dismiss),-1,-2);
        d.setContentView(scroll);d.show();return d;
    }
}
