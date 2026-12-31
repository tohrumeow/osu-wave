package com.tohrumeow.osuwave.preview;

import android.app.Dialog;
import android.content.Context;
import android.content.SharedPreferences;
import android.graphics.*;
import android.view.*;
import android.widget.*;
import java.io.*;
import java.util.*;
import org.json.*;
import static com.tohrumeow.osuwave.preview.Home.*;
import static com.tohrumeow.osuwave.preview.TrackOptions.lang;

final class SeekArt {
    private static final String[] tiles={"pippi","headphones","whitecat","pekora","frog","luna"};
    private final Rect rect=new Rect();
    private final Paint image=new Paint(Paint.FILTER_BITMAP_FLAG);
    private final SharedPreferences prefs;
    private String current;
    private Bitmap art;
    SeekArt(Context c){prefs=c.getSharedPreferences("wave",0);}
    static Bitmap decode(Context c,String name,boolean small){
        if(name==null||!name.matches("[a-z0-9-]{1,48}")||"line".equals(name))return null;
        int tile=Arrays.asList(tiles).indexOf(name);
        String path=tile>=0?"seek-stickers.png":"markers/"+(small?"thumb/":"")+name+".png";
        try(InputStream in=c.getAssets().open(path)){
            BitmapFactory.Options options=new BitmapFactory.Options();
            if(tile<0&&!small||tile>=0&&small)options.inSampleSize=2;
            Bitmap result=BitmapFactory.decodeStream(in,null,options);
            if(result==null||tile<0)return result;
            int w=result.getWidth()/3,h=result.getHeight()/2;
            return Bitmap.createBitmap(result,(tile%3)*w,(tile/3)*h,w,h);
        }catch(IOException ex){return null;}
    }
    boolean draw(View v,Canvas c,float fraction){
        String name=prefs.getString("seekMarker","line");
        if(!name.equals(current)){current=name;art=decode(v.getContext(),name,false);}
        if(art==null)return false;
        int side=Math.min(Math.min(c.getHeight(),v.getHeight()),Math.min(v.getWidth(),dp(v.getContext(),52)));
        int x=Math.max(0,Math.min(v.getWidth()-side,Math.round(v.getWidth()*fraction-side/2f)));
        int y=(v.getHeight()-side)/2;
        rect.set(x,y,x+side,y+side);
        c.drawBitmap(art,null,rect,image);return true;
    }
    static String read(Context c,String asset)throws IOException{
        try(InputStream in=c.getAssets().open(asset);ByteArrayOutputStream out=new ByteArrayOutputStream()){
            byte[] buf=new byte[4096];int read;
            while((read=in.read(buf))!=-1)out.write(buf,0,read);
            return out.toString("UTF-8");
        }
    }
    static Dialog show(Home h){
        Dialog d=new Dialog(h,android.R.style.Theme_Material_NoActionBar);
        SharedPreferences pref=h.getSharedPreferences("wave",0);
        ArrayList<String[]> rows=new ArrayList<>();
        int w=h.getResources().getDisplayMetrics().widthPixels;
        int count=Math.max(3,Math.min(12,(w-dp(h,40))/dp(h,60)));
        try{
            JSONArray list=new JSONArray(read(h,"markers.json"));
            int slot=0;
            for(int i=0;i<list.length();i++){
                JSONArray items=list.getJSONObject(i).getJSONArray("items");
                for(int j=0;j<items.length();j++){
                    if(slot==0)rows.add(new String[count*2]);
                    String[] row=rows.get(rows.size()-1);
                    JSONObject item=items.getJSONObject(j);
                    row[slot*2]=item.getString("id");row[slot*2+1]=item.getString("label");
                    slot=(slot+1)%count;
                }
            }
        }catch(Exception e){h.toast(lang("Markers unavailable","Маркеры недоступны"));return d;}
        LinearLayout body=line(h,true);body.setBackground(h.design.surface());
        WaveUI.insets(h,body,Math.max(1,w),16);
        body.addView(WaveUI.header(h,d,lang("Seek marker","Маркер перемотки")),-1,-2);
        ListView grid=new ListView(h);grid.setTag("markerGrid");
        grid.setDivider(null);
        grid.setAdapter(new BaseAdapter(){
            private final android.util.LruCache<String,Bitmap> thumbs=new android.util.LruCache<String,Bitmap>(512*1024){
                protected int sizeOf(String key,Bitmap bmp){return bmp.getAllocationByteCount();}
            };
            public int getCount(){return rows.size();}
            public Object getItem(int i){return rows.get(i);}
            public long getItemId(int i){return i;}
            public View getView(int i,View reusable,ViewGroup parent){
                String[] row=rows.get(i);
                LinearLayout bar=reusable==null?line(h,false):(LinearLayout)reusable;
                for(int k=0;k<count;k++){
                    String id=row[k*2],label=row[k*2+1];
                    ImageView b=(ImageView)bar.getChildAt(k);
                    if(b==null){
                        b=new ImageView(h);
                        b.setScaleType(ImageView.ScaleType.FIT_CENTER);
                        LinearLayout.LayoutParams slot=new LinearLayout.LayoutParams(0,dp(h,56),1);
                        slot.setMargins(3,3,3,3);bar.addView(b,slot);
                    }
                    b.setVisibility(id==null?View.INVISIBLE:View.VISIBLE);
                    if(id==null){b.setImageDrawable(null);continue;}
                    int pad=dp(h,5);
                    b.setPadding(pad,pad,pad,pad);
                    if(id.equals("line")){
                        b.setImageBitmap(null);
                        android.graphics.drawable.GradientDrawable line=bg(h,PINK,1);
                        line.setSize(dp(h,2),dp(h,42));b.setImageDrawable(line);
                    }else{
                        Bitmap thumb=thumbs.get(id);
                        if(thumb==null){thumb=decode(h,id,true);if(thumb!=null)thumbs.put(id,thumb);}
                        b.setImageBitmap(thumb);
                    }
                    b.setContentDescription(label);b.setTooltipText(label);b.setTag(id);
                    b.setBackground(bg(h,id.equals(pref.getString("seekMarker","line"))?0x39ff8cb4:0x12ffffff,10));
                    b.setOnClickListener(v->{
                        pref.edit().putString("seekMarker",id).apply();
                        h.sleeve.markerChanged();if(h.tablet!=null)h.tablet.markerChanged();
                        d.dismiss();
                    });
                }
                return bar;
            }
        });
        body.addView(grid,new LinearLayout.LayoutParams(-1,0,1));
        d.setContentView(body);d.show();return d;
    }
}
