package com.tohrumeow.osuwave.preview;

import android.app.Dialog;
import android.widget.*;
import java.io.*;
import java.net.*;
import java.util.concurrent.*;
import org.json.*;
import static com.tohrumeow.osuwave.preview.TrackOptions.lang;

// A lookup is requested explicitly. Never send local paths, account IDs or audio.
final class LyricsLookup {
    static final int LIMIT=320*1024;
    private static String key(String value){
        return java.text.Normalizer.normalize(value,java.text.Normalizer.Form.NFKC).trim().replaceAll("\\s+"," ").toLowerCase(java.util.Locale.ROOT);
    }
    static String match(JSONArray results,String artist,String title){
        String plain=null;
        for(int i=0;i<results.length();i++){
            JSONObject row=results.optJSONObject(i);
            if(row==null||!key(row.optString("artistName","")).equals(key(artist))||
               !key(row.optString("trackName","")).equals(key(title)))continue;
            String value=clean(row.optString("syncedLyrics",""));
            if(value!=null)return value;
            if(plain==null)plain=clean(row.optString("plainLyrics",""));
        }
        return plain;
    }
    private static String clean(String value){
        value=value.trim();
        return value.isEmpty()||value.equals("null")||value.length()>50000?null:value;
    }
    static String simplified(String title){
        return title.replaceFirst("(?i)\\s*[\\[(（](?:tv size|short ver\\.?|cut ver\\.?|game ver\\.?|(?:[^()\\[\\]（）]{1,100}\\s+)?edit)[\\])）]\\s*$","").trim();
    }
    private static String url(String value)throws Exception{return URLEncoder.encode(value,"UTF-8").replace("+","%20");}
    private static String read(String address,long deadline){
        HttpURLConnection conn=null;
        try{
            int left=(int)(deadline-android.os.SystemClock.elapsedRealtime());
            if(left<250||Thread.currentThread().isInterrupted())return null;
            conn=(HttpURLConnection)new URL(address).openConnection();
            conn.setConnectTimeout(Math.min(left,2500));conn.setReadTimeout(Math.min(left,3200));conn.setUseCaches(false);
            conn.setInstanceFollowRedirects(false);
            conn.setRequestProperty("User-Agent","osu!wave/3.0 (Android)");
            if(conn.getResponseCode()!=200||conn.getContentLengthLong()>LIMIT)return null;
            try(InputStream in=conn.getInputStream();ByteArrayOutputStream data=new ByteArrayOutputStream()){
                byte[] buf=new byte[8192];int count;
                while((count=in.read(buf))!=-1){
                    if(Thread.currentThread().isInterrupted()||data.size()+count>LIMIT||android.os.SystemClock.elapsedRealtime()>deadline)return null;
                    data.write(buf,0,count);
                }
                return data.toString("UTF-8");
            }
        }catch(Exception unavailable){return null;}finally{if(conn!=null)conn.disconnect();}
    }
    static String find(String artist,String title)throws Exception{return find(artist,title,true);}
    private static String find(String artist,String title,boolean backup)throws Exception{
        if(artist.trim().isEmpty()||title.trim().isEmpty()||artist.length()>256||title.length()>256)return null;
        long deadline=android.os.SystemClock.elapsedRealtime()+14500;
        java.util.Set<String> names=new java.util.LinkedHashSet<>(java.util.Arrays.asList(title,simplified(title)));
        String plain=null;
        for(String name:names){
            if(name.isEmpty()||Thread.currentThread().isInterrupted())break;
            try{
                String data=read("https://lrclib.net/api/search?artist_name="+url(artist)+"&track_name="+url(name),deadline);
                if(data==null)continue;
                String value=match(new JSONArray(data),artist,name);
                if(value!=null&&!LyricsPage.parse(value).isEmpty())return value;
                if(plain==null)plain=value;
            }catch(JSONException badReply){}
        }
        if(plain!=null||!backup)return plain;
        for(String name:names)try{
            if(name.isEmpty()||Thread.currentThread().isInterrupted())break;
            String data=read("https://api.lyrics.ovh/v1/"+url(artist)+"/"+url(name),deadline);
            if(data!=null){
                String value=clean(new JSONObject(data).optString("lyrics",""));
                if(value!=null)return value;
            }
        }catch(JSONException badReply){}
        return null;
    }
    static void attach(Home h,Dialog sheet,LinearLayout body,EditText lyrics,String artist,String title,ExecutorService worker,Runnable matched){
        Future<?>[] task={null};
        TextView search=h.button(lang("Find lyrics · LRCLIB","Найти текст · LRCLIB"),()->{});
        search.setOnClickListener(v->{
            if(lyrics.length()!=0||!search.isEnabled())return;
            search.setEnabled(false);search.setText(lang("Searching…","Ищем…"));
            task[0]=worker.submit(()->{
                String value=null;
                try{value=find(artist,title,h.getSharedPreferences("lyricsView",0).getBoolean("backup",true));}catch(Exception unavailable){}
                final String result=value;
                h.runOnUiThread(()->{
                    if(!sheet.isShowing())return;
                    if(!lyrics.isShown()&&result!=null&&lyrics.length()==0){lyrics.setText(result);matched.run();search.setText(lang("Find lyrics","Найти текст"));search.setEnabled(true);}
                    if(lyrics.length()==0){search.setText(lang("No match · Retry","Не найдено · Повторить"));search.setEnabled(true);}
                });
            });
        });
        search.addOnAttachStateChangeListener(new android.view.View.OnAttachStateChangeListener(){
            public void onViewAttachedToWindow(android.view.View v){}
            public void onViewDetachedFromWindow(android.view.View v){if(task[0]!=null)task[0].cancel(true);}
        });
        search.setPadding(Home.dp(h,25),0,Home.dp(h,25),0);
        body.setGravity(android.view.Gravity.CENTER);
        body.addView(search,-2,Home.dp(h,52));
    }
}
