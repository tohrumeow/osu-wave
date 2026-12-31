package com.tohrumeow.osuwave.preview;

import android.widget.*;
import android.view.*;
import android.app.Dialog;
import java.net.*;
import java.util.regex.*;
import java.util.*;
import org.json.*;
import static com.tohrumeow.osuwave.preview.Home.*;
import static com.tohrumeow.osuwave.preview.TrackOptions.lang;

final class AccountSummary {
    private static final String API="https://osu-wave-connect.vercel.app/api/progress?profile=";
    static JSONObject fetch(Library app,int id){
        String token=app.login.cloud();
        if(id<=0||token.isEmpty())return null;
        try{
            JSONObject data=ProfileStyle.exchange((HttpURLConnection)new URL(API+id).openConnection(),token,false);
            if(data.optBoolean("available")&&token.equals(app.login.cloud()))return data;
        }catch(Exception unavailable){}
        return null;
    }
    // A linked desktop can group different maps of the same recording. Reuse
    // its view only while both counters still identify the same snapshot.
    static void align(android.content.SharedPreferences prefs,JSONObject pc,JSONObject cloud){
        if(pc!=null&&pc.has("tracks")&&pc.has("plays")&&pc.has("seconds")){
            prefs.edit().putInt("pcCount",pc.optInt("tracks")).putLong("pcPlays",pc.optLong("plays"))
                .putLong("pcSeconds",Math.round(pc.optDouble("seconds"))).putInt("pcFav",pc.optInt("favorites",-1))
                .putInt("pcPlayed",pc.optInt("played",-1)).putLong("pcUpdated",pc.optLong("updated"))
                .putString("pcBanner",pc.optString("banner","")).apply();
        }
        if(cloud==null)return;
        try{
            if(prefs.getLong("pcPlays",-1)==cloud.optLong("plays")&&prefs.getLong("pcSeconds",-1)==Math.round(cloud.optDouble("seconds")))
                cloud.put("tracks",prefs.getInt("pcCount",cloud.optInt("tracks")));
            if(prefs.getLong("pcUpdated",0)>cloud.optLong("updated")){
                if(prefs.getInt("pcFav",-1)>=0)cloud.put("favorites",prefs.getInt("pcFav",0));
                if(prefs.getInt("pcPlayed",-1)>=0)cloud.put("played",prefs.getInt("pcPlayed",0));
                cloud.put("updated",prefs.getLong("pcUpdated",0));
            }
        }catch(JSONException ignored){}
    }
    static boolean same(Library app,int id){
        JSONObject owner=app.login.profile();return owner!=null&&owner.optInt("id")==id;
    }
    // Read the same public osu! user field as src/profile.cjs. No Connect ticket is sent to osu!.
    static JSONObject publicInfo(String html,int id){
        Matcher data=Pattern.compile("data-initial-data=\"([^\"]+)\"").matcher(html);
        while(data.find())try{
            JSONObject user=new JSONObject(data.group(1).replace("&quot;","\"").replace("&#039;","'").replace("&apos;","'")
                .replace("&gt;",">").replace("&lt;","<").replace("&amp;","&")).optJSONObject("user");
            if(user!=null&&user.optInt("id")==id)return user;
        }catch(JSONException bad){}
        return null;
    }
    static void banner(Home h,Dialog page,int id,ImageView banner,TextView[] counts){
        Library app=(Library)h.getApplication();
        if(!same(app,id)||app.login.cloud().isEmpty())return;
        new Thread(()->{
            try{
                JSONObject info=publicInfo(new String(MapArt.get("https://osu.ppy.sh/users/"+id,2<<20),"UTF-8"),id);
                if(info==null)return;
                String cover=info.optString("cover_url","");
                int fav=info.optInt("favourite_beatmapset_count",-1);
                h.runOnUiThread(()->{
                    if(!page.isShowing()||!same(app,id))return;
                    if(cover.startsWith("https://assets.ppy.sh/")&&banner.getTag()==null)MapArt.banner(banner,cover);
                    if(fav>=0&&counts[0].length()==0)counts[0].setText(""+fav);
                });
            }catch(Exception offline){}
        },"osu-profile-banner").start();
    }
    static Maps.Track song(JSONObject row){
        if(row==null||row.optString("title").isEmpty())return null;
        Maps.Track track=new Maps.Track(row.optString("title"),row.optString("artist"),null);
        if(row.optInt("set")>0)track.add(row.optInt("set"),row.optInt("map"));
        return track;
    }
    static void top(Home h,Dialog page,LinearLayout content,JSONArray top){
        if(top==null||top.length()==0)return;
        Library app=(Library)h.getApplication();
        ArrayList<Maps.Track> tracks=new ArrayList<>();ArrayList<String> counts=new ArrayList<>();
        for(int i=0;i<Math.min(20,top.length());i++){
            JSONObject row=top.optJSONObject(i);Maps.Track song=song(row);
            if(song==null)continue;
            Maps.Track available=app.playable(song);
            tracks.add(available==null?song:available);counts.add("× "+row.optInt("plays"));
        }
        if(tracks.isEmpty())return;
        String label=lang("Top tracks","Топ треков");
        java.util.function.IntConsumer play=n->{
            Maps.Track item=tracks.get(n),actual=app.playable(item);
            if(actual!=null){page.dismiss();h.play(Collections.singletonList(actual),0);}
            else if(MapArt.set(item)>0)ProfileMusic.site(h,MapArt.set(item));
            else h.toast(lang("Connect your PC to play","Для прослушивания подключите ПК"));
        };
        LinearLayout row=line(h,false);row.addView(text(h,label,17,WHITE),stretch());
        if(tracks.size()>4){
            TextView all=h.button(lang("All","Все")+"   ›",()->TrackList.show(h,label,tracks,-1,play));
            WaveUI.unboxed(all);all.setTextColor(PINK);row.addView(all);
        }
        ProfilePage.section(h,content,row);
        for(int i=0;i<Math.min(4,tracks.size());i++){
            int n=i;View view=TrackList.row(h,null,tracks.get(i),counts.get(i),false);
            view.setOnClickListener(v->play.accept(n));content.addView(view,-1,-2);
        }
    }
}
