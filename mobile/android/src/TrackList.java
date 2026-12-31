package com.tohrumeow.osuwave.preview;

import android.app.Dialog;
import android.view.*;
import android.widget.*;
import android.graphics.*;
import java.util.*;
import static com.tohrumeow.osuwave.preview.Home.*;
import static com.tohrumeow.osuwave.preview.TrackOptions.lang;
import static com.tohrumeow.osuwave.preview.Words.t;

/** A single recycled row for queues, history and the playlist picker. */
final class TrackList {
    static View row(Home h,View old,Maps.Track song,String label,boolean active){
        LinearLayout row=(LinearLayout)old;
        if(row==null){
            row=line(h,false);row.setPadding(0,dp(h,6),0,dp(h,6));
            ImageView image=new ImageView(h);image.setScaleType(ImageView.ScaleType.CENTER_CROP);
            WaveUI.rounded(image,bg(h,PANEL,8));row.addView(image,dp(h,49),dp(h,49));
            LinearLayout words=labels(h,"","");words.setPadding(dp(h,12),0,dp(h,8),0);
            row.addView(words,stretch());
            TextView mark=text(h,"",14,PINK);mark.setGravity(Gravity.CENTER);
            mark.setMinWidth(dp(h,44));row.addView(mark,-2,dp(h,44));
        }
        MapArt.bind((ImageView)row.getChildAt(0),song);
        LinearLayout words=(LinearLayout)row.getChildAt(1);
        TextView name=(TextView)words.getChildAt(0);
        name.setText(song.title);name.setTextColor(active?PINK:WHITE);
        ((TextView)words.getChildAt(1)).setText(song.artist);
        TextView mark=(TextView)row.getChildAt(2);
        mark.setTextSize(label.length()==1?22:13);mark.setText(label);
        mark.setTextColor(active?PINK:MUTED);
        return row;
    }
    static void show(Home h,String title,List<Maps.Track> tracks,int current,java.util.function.IntConsumer play){
        Dialog d=new Dialog(h,android.R.style.Theme_Material_NoActionBar);
        LinearLayout box=line(h,true);box.setBackground(h.design.surface());WaveUI.insets(h,box,0,18,8);
        box.addView(WaveUI.header(h,d,title),-1,-2);
        ListView list=new ListView(h);WaveUI.separate(list);
        list.setAdapter(new BaseAdapter(){
            public int getCount(){return tracks.size();}
            public Maps.Track getItem(int i){return tracks.get(i);}
            public long getItemId(int i){return i;}
            public View getView(int i,View old,ViewGroup p){return row(h,old,getItem(i),i==current?"♫":"",i==current);}
        });
        list.setOnItemClickListener((parent,v,i,id)->{d.dismiss();play.accept(i);});
        list.setSelection(Math.max(0,current-1));box.addView(list,-1,-1);
        d.setContentView(box);d.show();
    }
}
