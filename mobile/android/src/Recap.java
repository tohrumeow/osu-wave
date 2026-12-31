package com.tohrumeow.osuwave.preview;

import android.app.Dialog;
import android.content.SharedPreferences;
import android.graphics.drawable.GradientDrawable;
import android.os.SystemClock;
import android.widget.*;
import java.time.*;
import static com.tohrumeow.osuwave.preview.Home.*;
import static com.tohrumeow.osuwave.preview.TrackOptions.lang;

// On-device listening only. Old start counts do not prove a play or a full listen.
final class Recap {
    private static final long FIRST=Instant.parse("2026-12-30T00:00:00Z").toEpochMilli();
    private static final long LAST=Instant.parse("2027-01-02T00:00:00Z").toEpochMilli();
    private final Library app;
    private SharedPreferences data;
    private Maps.Track song;
    private long started,heard,media;
    private int duration,owner;
    private boolean counted,jumped;
    private float speed;
    Recap(Library library){app=library;}
    private static int owner(Library app){
        org.json.JSONObject user=app.login.profile();
        return user==null?0:user.optInt("id");
    }
    void start(Maps.Track track,int length){
        if(track==null||track.remote||track.mirrorHash!=null||track.file==null||length<1000)return;
        owner=owner(app);
        data=app.getSharedPreferences("recap-"+owner,0);
        song=track;duration=length;heard=media=started=0;counted=jumped=false;
    }
    void tick(boolean playing,float rate){
        if(song==null)return;
        if(owner!=owner(app)){song=null;started=0;return;}
        long now=SystemClock.elapsedRealtime();
        if(started!=0&&started<now){
            long delta=Math.min(now-started,Math.round(duration/Math.max(.25f,speed)));
            heard+=delta;media+=Math.round(delta*speed);
            long wall=System.currentTimeMillis();
            boolean credit=!counted&&heard>=Math.min(30000,duration/2);
            add(data,song,wall-delta,wall,credit);
            counted|=credit;
        }
        speed=rate;started=playing?now:0;
    }
    void seek(){jumped=true;}
    void finish(boolean natural){
        tick(false,1);
        if(song!=null&&natural&&!jumped&&counted&&media>=duration*.97){
            String key="full/"+song.file;
            int n=Math.min(100,data.getInt(key,0)+1);
            data.edit().putInt(key,n).putBoolean("replay",n>=100||data.getBoolean("replay",false)).apply();
        }
        song=null;data=null;
    }
    static void add(SharedPreferences p,Maps.Track track,long from,long until,boolean play){
        if(from>=until)return;
        SharedPreferences.Editor e=p.edit();
        int year=Instant.ofEpochMilli(until-1).atZone(ZoneOffset.UTC).getYear();
        long jan=LocalDate.of(year,1,1).atStartOfDay(ZoneOffset.UTC).toInstant().toEpochMilli();
        if(from<jan)e.putLong("ms/"+(year-1),p.getLong("ms/"+(year-1),0)+jan-from);
        e.putLong("ms/"+year,p.getLong("ms/"+year,0)+until-Math.max(jan,from));
        long overlap=Math.min(LAST,until)-Math.max(FIRST,from);
        if(overlap>0)e.putLong("winter",Math.min(900000,p.getLong("winter",0)+overlap));
        if(play){
            // Store only references. Older counters remain valid after upgrading.
            try{
                org.json.JSONArray recent=new org.json.JSONArray(p.getString("recent","[]"));
                if(recent.length()>=100)recent.remove(0);
                recent.put(new org.json.JSONArray().put(track.file).put(until));
                e.putString("recent",recent.toString());
            }catch(org.json.JSONException badHistory){e.remove("recent");}
            String k=year+"/"+track.file;
            int n=p.getInt(k,0)+1;
            e.putInt(k,n).putInt("plays/"+year,p.getInt("plays/"+year,0)+1).putInt("lifetime",p.getInt("lifetime",0)+1);
            if(n>p.getInt("peak/"+year,0)){
                e.putInt("peak/"+year,n).putString("file/"+year,track.file).putString("title/"+year,track.title).putString("artist/"+year,track.artist);
            }
        }
        e.apply();
    }
    static Dialog show(Home h,Library app){return show(h,app,null);}
    static Dialog show(Home h,Library app,org.json.JSONObject account){
        org.json.JSONObject years=account==null?null:account.optJSONObject("wrapped");
        Player p=app.player;
        if(p!=null)p.recap.tick(p.playing&&p.ready,p.speed);
        SharedPreferences data=app.getSharedPreferences("recap-"+owner(app),0);
        Dialog dialog=new Dialog(h,android.R.style.Theme_Material_NoActionBar);
        LinearLayout root=line(h,true);root.setBackground(h.design.surface());
        WaveUI.insets(h,root,h.getResources().getDisplayMetrics().widthPixels,0);
        LinearLayout header=WaveUI.header(h,dialog,"osu!wave Wrapped");
        header.setPadding(dp(h,16),0,dp(h,16),0);
        root.addView(header,-1,-2);
        ScrollView scroll=new ScrollView(h);root.addView(scroll,-1,-1);
        LinearLayout content=line(h,true);scroll.addView(content);
        int d=dp(h,16);content.setPadding(d,d,d,d);
        int now=Math.max(2026,Year.now(ZoneOffset.UTC).getValue());
        boolean split=h.getResources().getConfiguration().screenWidthDp>=760;
        LinearLayout wrap=line(h,!split),side=line(h,true);
        wrap.setGravity(android.view.Gravity.TOP);side.setGravity(android.view.Gravity.TOP);
        content.addView(wrap,-1,-2);
        Switch skin=Solid.toggle(h,"");skin.setTag("posterSkin");
        skin.setText("Blossom   /   Cut     ");skin.setTextColor(WHITE);
        skin.setChecked(data.getBoolean("cut",false));side.addView(skin,-1,d*3);
        org.json.JSONObject part=years==null?null:years.optJSONObject("2026");
        org.json.JSONArray top=part==null?null:part.optJSONArray("top");
        Maps.Track first=part==null?app.tracks.get(data.getString("file/2026","")):null;
        if(top==null)top=new org.json.JSONArray();
        if(part==null&&data.contains("title/2026"))try{
            top.put(new org.json.JSONObject().put("title",data.getString("title/2026","")).put("artist",data.getString("artist/2026","")).put("plays",data.getInt("peak/2026",0)));
        }catch(org.json.JSONException ignored){}
        long ms=part==null?data.getLong("ms/2026",0):part.optLong("seconds")*1000;
        int plays=part==null?data.getInt("plays/2026",0):part.optInt("plays");
        YearPoster poster=new YearPoster(h,top,ms,plays,first,skin.isChecked());
        int usable=Math.max(300,h.getResources().getConfiguration().screenHeightDp-110);
        int width=split?Math.min(dp(h,usable)*4/5,dp(h,h.getResources().getConfiguration().screenWidthDp)/2): -1;
        wrap.addView(poster,width,-2);
        if(split)side.setPadding(d*2,0,d,0);
        wrap.addView(side,split?new LinearLayout.LayoutParams(0,-2,1):new LinearLayout.LayoutParams(-1,-2));
        TextView download=h.button(lang("Download PNG","Скачать PNG"),()->poster.export(h::savePoster));
        download.setTag("poster-download");download.setCompoundDrawablePadding(dp(h,8));
        download.setCompoundDrawables(WaveUI.glyph(h,R.drawable.glyph_import,18,PINK),null,null,null);
        side.addView(download,-1,dp(h,48));
        dialog.setOnDismissListener(v->poster.close());
        skin.setOnCheckedChangeListener((v,cut)->{data.edit().putBoolean("cut",cut).apply();poster.skin(cut);});
        if(top.length()>0)AccountSummary.top(h,dialog,side,top);
        if(now>2026)for(int year=now;year>2026;year--){
            org.json.JSONObject other=years==null?null:years.optJSONObject(""+year);
            long seconds=other==null?data.getLong("ms/"+year,0)/1000:other.optLong("seconds");
            if(seconds>0){
                addText(h,side,year+"  ·  "+seconds/60+lang(" min"," мин"),18);
                if(other!=null&&other.optJSONArray("top")!=null)AccountSummary.top(h,dialog,side,other.optJSONArray("top"));
            }
        }
        TextView local=text(h,account!=null?"osu!wave Connect":lang("On this device  ·  Local tracks","На этом устройстве  ·  Локальные треки"),14,WHITE);
        local.setPadding(0,d,0,d/2);side.addView(local,-1,-2);
        LinearLayout row=line(h,false);side.addView(row,-1,-2);
        String[] names={"WYSI","×100","2027"};
        boolean[] earned={data.getInt("lifetime",0)>=727,data.getBoolean("replay",false),data.getLong("winter",0)>=900000};
        if(account!=null){int bits=account.optInt("badges");earned[0]|=(bits&2)!=0;earned[1]|=(bits&1)!=0;earned[2]|=(bits&4)!=0;}
        String[] hints={lang("727 plays","727 прослушиваний"),lang("100 full plays of one track without seeking","100 полных прослушиваний трека без перемотки"),lang("15 minutes, Dec 30 – Jan 1 UTC","15 минут с 30 декабря по 1 января UTC")};
        for(int i=0;i<3;i++){
            if(!earned[i]&&i!=2)continue;
            TextView mark=text(h,names[i],14,earned[i]?PINK:0xffacaab4);
            if(earned[i]||i==2){
                String file=new String[]{"wysi","on-repeat","new-year-2027"}[i];
                android.graphics.Bitmap image=ProfileStyle.icon(h,file);
                if(image!=null){
                    android.graphics.drawable.BitmapDrawable badge=new android.graphics.drawable.BitmapDrawable(h.getResources(),image);
                    badge.setBounds(0,0,d*2,d*2);badge.setAlpha(earned[i]?255:135);
                    mark.setCompoundDrawables(badge,null,null,null);mark.setCompoundDrawablePadding(dp(h,6));mark.setContentDescription(names[i]);
                }
            }
            String hint=hints[i];
            Graphite.action(mark,false);mark.setGravity(android.view.Gravity.CENTER_VERTICAL);mark.setPadding(d,d/2,d/2,d/2);mark.setTooltipText(hint);mark.setOnClickListener(v->h.toast(hint));
            row.addView(mark,stretch());
        }
        dialog.setContentView(root);dialog.show();return dialog;
    }
    private static void addText(Home h,LinearLayout parent,String value,int size){
        TextView t=text(h,value,size,WHITE);t.setSingleLine(false);t.setMaxLines(3);
        t.setTypeface(t.getTypeface(),size==43?android.graphics.Typeface.BOLD_ITALIC:android.graphics.Typeface.BOLD);parent.addView(t,-1,-2);
    }
}
