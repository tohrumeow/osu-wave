package com.tohrumeow.osuwave.preview;

import android.app.Dialog;
import android.view.*;
import android.widget.*;
import android.graphics.*;
import java.util.*;
import static com.tohrumeow.osuwave.preview.Home.*;
import static com.tohrumeow.osuwave.preview.TrackOptions.lang;
import static com.tohrumeow.osuwave.preview.Words.t;

/** Shared shapes and line icons for controls on dark surfaces. */
final class Solid {
    static final int PINK=0xffff8ab1, INK=0xff23131a, TILE=0xff232326;
    static void state(TextView view,boolean on){
        view.setSelected(on);
        int color=on?PINK:WHITE;
        view.setTextColor(color);
        for(android.graphics.drawable.Drawable icon:view.getCompoundDrawables())if(icon!=null)icon.setTint(color);
        WaveUI.rounded(view,new android.graphics.drawable.RippleDrawable(android.content.res.ColorStateList.valueOf(0x24ffffff),
            WaveUI.choice(view.getContext(),on,WaveUI.RADIUS),null));
        Graphite.protect(view,view.getBackground(),on,false);
    }
    static void reset(ImageButton button){
        Graphite.tool(button);
    }
    static void preset(Home h,TextView button,int type,boolean on){
        state(button,on);
        int inset=dp(h,12);
        button.setGravity(Gravity.START|Gravity.CENTER_VERTICAL);
        button.setPadding(inset,0,dp(h,4),0);
        button.setCompoundDrawables(null,null,null,null);
        // Keep both the glyph and caption on the left, with a separate selection mark.
        android.graphics.drawable.LayerDrawable glyphs=new android.graphics.drawable.LayerDrawable(on
            ?new android.graphics.drawable.Drawable[]{icon(h,type,22,PINK),WaveUI.glyph(h,R.drawable.glyph_check,14,PINK)}
            :new android.graphics.drawable.Drawable[]{icon(h,type,22,WHITE)});
        glyphs.setLayerGravity(0,Gravity.TOP|Gravity.START);
        glyphs.setLayerSize(0,dp(h,22),dp(h,22));
        if(on){glyphs.setLayerGravity(1,Gravity.TOP|Gravity.END);glyphs.setLayerSize(1,dp(h,14),dp(h,14));}
        button.setForeground(glyphs);
        button.setForegroundGravity(Gravity.FILL);
        int edge=dp(h,11);
        glyphs.setLayerInset(0,edge,edge,0,0);
        if(on)glyphs.setLayerInset(1,0,edge,edge,0);
        button.setGravity(Gravity.START|Gravity.BOTTOM);
        button.setPadding(inset,0,0,dp(h,12));
    }
    static void divide(Home h,LinearLayout box){
        View rule=new View(h);rule.setBackgroundColor(0x18ffffff);box.addView(rule,-1,Math.max(1,dp(h,1)));
    }
    static Switch toggle(Home h,String title){
        Switch sw=new Switch(h);
        sw.setText(title);sw.setTextSize(15);sw.setTypeface(face(h,true));sw.setTextColor(WHITE);
        sw.setSwitchMinWidth(dp(h,44));sw.setMinHeight(dp(h,62));sw.setSwitchPadding(dp(h,8));
        sw.setShowText(false);sw.setSplitTrack(false);
        android.graphics.drawable.StateListDrawable thumbs=new android.graphics.drawable.StateListDrawable();
        android.graphics.drawable.StateListDrawable rails=new android.graphics.drawable.StateListDrawable();
        for(boolean on:new boolean[]{true,false}){
            int[] states=on?new int[]{android.R.attr.state_checked}:new int[]{};
            // The thumb occupies the full height so native optical insets cannot shrink the rail.
            thumbs.addState(states,new android.graphics.drawable.Drawable(){
                final Paint ink=new Paint(Paint.ANTI_ALIAS_FLAG);
                public int getIntrinsicWidth(){return dp(h,22);}
                public int getIntrinsicHeight(){return dp(h,26);}
                public void draw(Canvas canvas){
                    Rect b=getBounds();ink.setColor(on?INK:WHITE);
                    float x=b.exactCenterX()+dp(h,on?-2:2),y=b.exactCenterY(),d=dp(h,10);
                    canvas.drawRoundRect(x-d,y-d,x+d,y+d,dp(h,6),dp(h,6),ink);
                }
                public void setAlpha(int a){ink.setAlpha(a);}
                public void setColorFilter(ColorFilter f){ink.setColorFilter(f);}
                public int getOpacity(){return PixelFormat.TRANSLUCENT;}
            });
            android.graphics.drawable.GradientDrawable rail=bg(h,on?PINK:0xff505056,9);
            rail.setSize(dp(h,44),dp(h,26));rails.addState(states,rail);
        }
        sw.setThumbDrawable(thumbs);sw.setTrackDrawable(rails);sw.setTrackTintList(null);sw.setThumbTintList(null);
        return sw;
    }
    static android.graphics.drawable.Drawable icon(Home home,int type,int size,int color){
        android.graphics.drawable.Drawable shape=new android.graphics.drawable.Drawable(){
            final Paint p=new Paint(Paint.ANTI_ALIAS_FLAG);
            final Path path=new Path();
            int ink=color;
            @Override public void setTint(int value){ink=value;invalidateSelf();}
            public void draw(Canvas canvas){
                Rect b=getBounds();int mark=canvas.save();canvas.translate(b.left,b.top);canvas.scale(b.width()/24f,b.height()/24f);
                p.setStyle(Paint.Style.STROKE);p.setColor(ink);p.setStrokeWidth(1.95f);p.setStrokeCap(Paint.Cap.ROUND);p.setStrokeJoin(Paint.Join.ROUND);
                path.reset();
                if(type==0){
                    canvas.drawArc(3,3,21,21,180,305,false,p);
                    path.moveTo(3,4);path.lineTo(3,11);path.lineTo(9,11);canvas.drawPath(path,p);
                    canvas.drawLine(12,7,12,12,p);canvas.drawLine(12,12,9,15,p);
                }else if(type==1){
                    p.setStyle(Paint.Style.FILL);
                    for(int i=1;i<20;i+=11){path.moveTo(i,4);path.lineTo(i+10,12);path.lineTo(i,20);path.close();}
                    canvas.drawPath(path,p);
                }else if(type==2){
                    canvas.drawArc(6,9,18,21,180,180,false,p);canvas.drawLine(2,16,22,16,p);canvas.drawLine(6,20,18,20,p);
                    for(int i=0;i<5;i++){canvas.rotate((i-2)*36,12,15);canvas.drawLine(12,4,12,6,p);canvas.rotate((2-i)*36,12,15);}
                }else if(type==3){
                    path.moveTo(14,3);path.cubicTo(2,1,-1,18,10,21);path.cubicTo(15,22,20,19,21,14);
                    path.cubicTo(14,17,9,8,14,3);canvas.drawPath(path,p);
                    canvas.drawLine(19,3,19,9,p);canvas.drawLine(16,6,22,6,p);
                }else if(type==4){
                    path.moveTo(2,9);path.lineTo(6,9);path.lineTo(11,5);path.lineTo(11,19);path.lineTo(6,15);path.lineTo(2,15);path.close();canvas.drawPath(path,p);
                    canvas.drawArc(8,6,18,18,-50,100,false,p);canvas.drawArc(5,2,22,22,-45,90,false,p);
                }else if(type==5){
                    path.moveTo(9,13);path.lineTo(15,7);path.cubicTo(18,4,21,8,18,11);path.lineTo(10,19);
                    path.cubicTo(5,24,-1,17,4,12);path.lineTo(13,3);path.cubicTo(20,-3,27,6,21,12);path.lineTo(12,21);
                    canvas.drawPath(path,p);
                }else if(type==7){
                    canvas.drawRect(3,3,9,9,p);canvas.drawRect(15,3,21,9,p);canvas.drawRect(3,15,9,21,p);
                    canvas.drawLine(15,15,15,19,p);canvas.drawLine(19,15,21,15,p);canvas.drawLine(19,19,19,21,p);
                }else{
                    canvas.drawCircle(12,12,8,p);canvas.drawCircle(12,12,2,p);
                    for(int i=0;i<4;i++){canvas.drawLine(12,1,12,5,p);canvas.rotate(90,12,12);}
                }
                canvas.restoreToCount(mark);
            }
            public void setAlpha(int a){p.setAlpha(a);}
            public void setColorFilter(ColorFilter f){p.setColorFilter(f);}
            public int getOpacity(){return PixelFormat.TRANSLUCENT;}
            public int getIntrinsicWidth(){return dp(home,size);}
            public int getIntrinsicHeight(){return dp(home,size);}
        };
        shape.setBounds(0,0,dp(home,size),dp(home,size));return shape;
    }
}
