package com.tohrumeow.osuwave.preview;

import android.content.Context;
import android.content.res.ColorStateList;
import android.graphics.*;
import android.graphics.drawable.*;
import android.view.View;
import android.widget.*;
import static com.tohrumeow.osuwave.preview.Home.*;

/** Native-pixel grain, shared by every surface. No per-frame allocations. */
final class Graphite extends Drawable {
    private static Bitmap grainTile;
    private static BitmapShader grain;
    private static Bitmap bitmap(Context c){
        if(grainTile==null)grainTile=BitmapFactory.decodeResource(c.getResources(),R.drawable.desktop_grain);
        return grainTile;
    }
    private static BitmapShader texture(Context c){
        if(grain==null)grain=new BitmapShader(bitmap(c),Shader.TileMode.REPEAT,Shader.TileMode.REPEAT);
        return grain;
    }
    static Drawable paper(Context c,Drawable base){
        BitmapDrawable paper=new BitmapDrawable(c.getResources(),bitmap(c));
        paper.setTileModeXY(Shader.TileMode.REPEAT,Shader.TileMode.REPEAT);
        paper.setAlpha(11);
        return new LayerDrawable(new Drawable[]{base,paper});
    }
    private static boolean main(View view){
        if(!(view.getContext() instanceof Home))return false;
        Home h=(Home)view.getContext();
        if(view.getRootView()!=h.getWindow().getDecorView())return false;
        if(h.tablet==null)return true;
        for(android.view.ViewParent parent=view.getParent();parent!=null;parent=parent.getParent())if(parent==h.tablet)return true;
        return false;
    }
    static void protect(View view,Drawable current,boolean selected,boolean icon){
        Runnable check=()->{
            if(view.getBackground()!=current||!main(view))return;
            if(icon)view.setBackground(null);
            else WaveUI.rounded(view,new RippleDrawable(ColorStateList.valueOf(0x24ffffff),legacy(view.getContext(),selected),null));
        };
        if(view.isAttachedToWindow())check.run();
        else view.addOnAttachStateChangeListener(new View.OnAttachStateChangeListener(){
            public void onViewAttachedToWindow(View v){v.removeOnAttachStateChangeListener(this);check.run();}
            public void onViewDetachedFromWindow(View v){}
        });
    }
    static Drawable legacy(Context c,boolean on){
        GradientDrawable g=bg(c,on?0x31ff81ab:0x15ffffff,11);
        g.setStroke(dp(c,1),on?0x88ff8bb4:0x16ffffff);return g;
    }
    private final Paint fill=new Paint(3),edge=new Paint(3),noise=new Paint(3);
    private final RectF rect=new RectF();
    private final float radius;
    private final boolean checked,background;
    private final int inset;
    Graphite(Context c,boolean active,int corner,int gap){
        radius=dp(c,corner);checked=active;inset=dp(c,gap);background=corner==0;
        noise.setShader(texture(c));noise.setAlpha(background?11:15);
        edge.setStyle(Paint.Style.STROKE);edge.setStrokeWidth(Math.max(1,c.getResources().getDisplayMetrics().density*.68f));
    }
    static Drawable paper(Context c){return new Graphite(c,false,0,0);}
    static Drawable key(Context c,boolean active,int gap){
        return new RippleDrawable(ColorStateList.valueOf(0x28ffffff),new Graphite(c,active,9,gap),null);
    }
    static void action(View v,boolean selected){v.setBackground(key(v.getContext(),selected,2));}
    static void tool(View v){
        int space=dp(v.getContext(),4);
        v.setBackground(new InsetDrawable(key(v.getContext(),false,0),space));
    }
    @Override protected void onBoundsChange(Rect b){
        float margin=background?0:inset+edge.getStrokeWidth()/2;
        rect.set(b);rect.inset(margin,margin);
        if(rect.isEmpty())return;
        if(background){fill.setColor(0xff101012);return;}
        float x=rect.left,y=rect.top,w=rect.width(),h=rect.height();
        fill.setShader(new LinearGradient(x,y,x+.08f*h,y+h,
            new int[]{0xff39393e,0xff29292e,0xff1e1e23,0xff18181c},new float[]{0,.25f,.68f,1},Shader.TileMode.CLAMP));
        edge.setShader(new LinearGradient(x,y,x+.13f*h,y+h,
            new int[]{checked?0xffffa7be:0x9fffffff,checked?0xbbff8dac:0x26ffffff,checked?0x88fa759e:0x11ffffff},
            new float[]{0,.24f,1},Shader.TileMode.CLAMP));
    }
    public void draw(Canvas c){
        if(rect.isEmpty())return;
        c.drawRoundRect(rect,radius,radius,fill);
        c.drawRoundRect(rect,radius,radius,noise);
        if(!background)c.drawRoundRect(rect,radius,radius,edge);
    }
    public void getOutline(Outline o){
        Rect b=getBounds();o.setRoundRect(b.left+inset,b.top+inset,b.right-inset,b.bottom-inset,radius);
    }
    public int getOpacity(){return PixelFormat.TRANSLUCENT;}
    public void setAlpha(int a){fill.setAlpha(a);edge.setAlpha(a);noise.setAlpha(a*(background?11:15)/255);invalidateSelf();}
    public void setColorFilter(ColorFilter f){fill.setColorFilter(f);invalidateSelf();}

    static Drawable playlist(Home h){
        Drawable d=new Drawable(){
            final Paint p=new Paint(3);
            public void draw(Canvas c){
                c.save();Rect b=getBounds();c.translate(b.left,b.top);c.scale(b.width()/34f,b.height()/34f);
                p.setStrokeWidth(2.7f);p.setStrokeCap(Paint.Cap.ROUND);p.setColor(WHITE);
                for(int i=0;i<3;i++)c.drawLine(1,7+i*8,24-i*4,7+i*8,p);
                p.setColor(0xffff9bb0);c.drawLine(22,26,32,26,p);c.drawLine(27,21,27,31,p);c.restore();
            }
            public int getOpacity(){return PixelFormat.TRANSLUCENT;}
            public void setAlpha(int a){p.setAlpha(a);}
            public void setColorFilter(ColorFilter f){p.setColorFilter(f);}
        };
        int size=dp(h,h.tablet==null?25:33);d.setBounds(0,0,size,size);return d;
    }
    static void source(Home h,TextView v,boolean active,boolean pc){
        v.setSelected(active);v.setTextColor(active?WHITE:MUTED);
        v.setCompoundDrawables(WaveUI.glyph(h,pc?R.drawable.glyph_pc:R.drawable.glyph_phone,22,active?PINK:MUTED),null,null,null);
        WaveUI.unboxed(v);
        GradientDrawable bar=bg(h,PINK,2);
        LayerDrawable underline=new LayerDrawable(new Drawable[]{bar});
        underline.setLayerSize(0,-1,dp(h,3));
        underline.setLayerInset(0,v.getCompoundPaddingLeft(),0,v.getPaddingRight(),0);
        underline.setLayerGravity(0,android.view.Gravity.BOTTOM|android.view.Gravity.FILL_HORIZONTAL);
        v.setForeground(active?underline:null);
    }
}
