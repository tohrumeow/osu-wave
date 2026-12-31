package com.tohrumeow.osuwave.preview;

import android.app.*;
import android.content.Intent;
import android.media.MediaPlayer;
import android.net.Uri;
import java.net.*;
import java.util.*;
import java.io.IOException;
import org.json.*;
import static com.tohrumeow.osuwave.preview.Words.t;

// Same public lists as the desktop profile. No osu! cookies or credentials.
final class ProfileMusic {
    private final Home home;
    private final Library app;
    private MediaPlayer sample;
    ProfileMusic(Home home,Library app){this.home=home;this.app=app;}

    static void site(Home home,int id){
        try{
            home.startActivity(new Intent(Intent.ACTION_VIEW,Uri.parse("https://osu.ppy.sh/beatmapsets"+(id>0?"/"+id:""))));
        }catch(Exception e){home.toast(t(R.string.pc_failed));}
    }
    void open(int user){
        WaveUI.choices(home,t(R.string.pc_profile),Arrays.asList(t(R.string.favorites),t(R.string.pc_played)),i->load(user,i==1,0));
    }
    void load(int user,boolean played,int offset){
        String title=t(played?R.string.pc_played:R.string.favorites);
        Dialog loading=ProfilePage.notice(home,title,"…");
        new Thread(()->{
            LinkedHashMap<Integer,Maps.Track> tracks=new LinkedHashMap<>();
            int count=-1;
            try{
                URL url=new URL("https://osu.ppy.sh/users/"+user+"/beatmapsets/"+(played?"most_played":"favourite")+"?limit=50&offset="+offset);
                HttpURLConnection c=(HttpURLConnection)url.openConnection();
                c.setInstanceFollowRedirects(false);
                c.setRequestProperty("Accept","application/json");
                c.setRequestProperty("User-Agent","osu!wave/2.1 (https://github.com/tohrumeow/osu-wave)");
                c.setConnectTimeout(7000);c.setReadTimeout(12000);
                try{
                    if(c.getResponseCode()!=200)throw new IOException();
                    JSONArray list=new JSONArray(Maps.text(c::getInputStream,4<<20));
                    for(int i=0;i<list.length();i++){
                        JSONObject row=list.optJSONObject(i);
                        if(played&&row!=null)row=row.optJSONObject("beatmapset");
                        if(row==null||row.optInt("id")<1||row.optString("title").isEmpty())continue;
                        Maps.Track song=new Maps.Track(row.optString("title"),row.optString("artist"),null);
                        song.add(row.optInt("id"),0);tracks.put(row.optInt("id"),song);
                    }
                    count=list.length();
                }finally{c.disconnect();}
            }catch(Exception ignored){}
            int n=count;
            home.runOnUiThread(()->{
                if(!loading.isShowing()||home.isDestroyed()||home.isFinishing())return;
                loading.dismiss();
                if(tracks.isEmpty()){
                    WaveUI.choices(home,title+" · "+t(n==0?R.string.empty_list:R.string.pc_failed),
                        Arrays.asList(t(R.string.pc_discover),t(R.string.done)),i->{if(i==0)site(home,0);});
                    return;
                }
                List<Integer> ids=new ArrayList<>(tracks.keySet());
                List<Maps.Track> rows=new ArrayList<>(tracks.values());
                Dialog page=new Dialog(home,android.R.style.Theme_Material_NoActionBar);
                android.widget.LinearLayout box=Home.line(home,true);box.setBackground(home.design.surface());WaveUI.insets(home,box,0,18,8);
                box.addView(WaveUI.header(home,page,title),-1,-2);
                android.widget.ListView list=new android.widget.ListView(home);list.setDivider(null);
                if(n==50&&offset<950)list.addFooterView(home.button(t(R.string.pc_more),()->load(user,played,offset+50)),null,false);
                list.setAdapter(new android.widget.BaseAdapter(){
                    public int getCount(){return rows.size();}
                    public Maps.Track getItem(int i){return rows.get(i);}
                    public long getItemId(int i){return ids.get(i);}
                    public android.view.View getView(int i,android.view.View old,android.view.ViewGroup parent){
                        return TrackList.row(home,old,getItem(i),"›",false);
                    }
                });
                list.setOnItemClickListener((v,item,i,key)->{
                    Maps.Track row=rows.get(i),song=app.index.recording(row);
                    if(song==null)choose(ids.get(i),row.title+" · "+row.artist);
                    else{page.dismiss();home.play(Collections.singletonList(song),0);}
                });
                box.addView(list,-1,-1);page.setContentView(box);page.show();
            });
        }).start();
    }
    private void release(){
        if(sample!=null){sample.release();sample=null;}
    }
    private void choose(int id,String name){
        Dialog dialog=ProfilePage.notice(home,name,t(R.string.pc_how));
        dialog.setOnDismissListener(d->release());
        android.widget.LinearLayout box=dialog.findViewById(android.R.id.content).findViewWithTag("notice");
        box.addView(home.button(t(R.string.pc_getmap),()->site(home,id)));
        android.widget.TextView button=home.button(t(R.string.pc_sample),null);
        box.addView(button);
        button.setOnClickListener(v->{
            if(sample!=null){release();button.setText(t(R.string.pc_sample));return;}
            if(app.player!=null)app.player.pause();
            sample=new MediaPlayer();
            button.setText("■");
            sample.setOnPreparedListener(p->{if(sample==p)p.start();});
            sample.setOnCompletionListener(p->{release();button.setText(t(R.string.pc_sample));});
            sample.setOnErrorListener((p,a,b)->{release();button.setText(t(R.string.pc_sample));home.toast(t(R.string.pc_failed));return true;});
            try{
                sample.setDataSource("https://b.ppy.sh/preview/"+id+".mp3");
                sample.prepareAsync();
            }catch(Exception e){release();button.setText(t(R.string.pc_sample));home.toast(t(R.string.pc_failed));}
        });
    }
}
