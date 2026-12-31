package com.tohrumeow.osuwave.preview;

import android.content.SharedPreferences;
import android.os.Handler;
import android.os.Looper;
import android.widget.*;
import static com.tohrumeow.osuwave.preview.Home.*;

// Per-file preferences. Room clocks and remote streams own their own transport.
final class TrackOptions {
    private final Player player;
    private final Handler clock=new Handler(Looper.getMainLooper());
    private final SharedPreferences settings;
    private String key;
    private int start,end;
    private RoomHits localHits;
    private int hitMap=-1;
    private void stopHits(){
        if(localHits!=null){localHits.stop();localHits=null;}
    }
    private void syncHits(){
        if(hitMap<0||!local()||!player.ready||!player.playing){stopHits();return;}
        if(localHits==null)localHits=new RoomHits((Library)player.getApplication());
        localHits.follow(key,hitMap,player.speed);
        localHits.resume();
    }
    private void chooseHits(int id){
        if(!local())return;
        hitMap=id;
        if(id<0)settings.edit().remove("hits/"+key).apply();
        else settings.edit().putInt("hits/"+key,id).apply();
        syncHits();
    }
    private boolean scoped,basePitch;
    private float baseSpeed;
    private boolean local(){return key!=null&&player.guest==null&&!player.inRoom()&&player.track!=null&&key.equals(player.track.file);}
    TrackOptions(Player p){player=p;settings=p.getSharedPreferences("trackOptions",0);}
    void detach(){
        stopHits();hitMap=-1;
        clock.removeCallbacks(check);
        if(scoped){player.speed=baseSpeed;player.preserve=basePitch;}
        scoped=false;key=null;start=end=0;
    }
    void select(){
        if(player.track==null||player.track.remote||player.track.mirrorHash!=null||player.inRoom()||player.guest!=null)return;
        key=player.track.file;
        if(key==null)return;
        hitMap=settings.getInt("hits/"+key,-1);
        baseSpeed=player.speed;basePitch=player.preserve;
        if(settings.contains("rate/"+key)){
            float speed=settings.getFloat("rate/"+key,1);
            if(speed>=.25f&&speed<=2){
                scoped=true;player.speed=speed;player.preserve=settings.getBoolean("pitch/"+key,true);
            }
        }
        start=settings.getInt("a/"+key,0);end=settings.getInt("b/"+key,0);
    }
    void prepared(){
        if(!local()||start<0||end-start<1000||end>player.duration()){start=end=0;return;}
        player.loopSeek(start);
    }
    void manualSeek(int ms){
        if(local()&&(ms<start||ms>=end)){start=end=0;clock.removeCallbacks(check);}
    }
    private final Runnable check=this::boundary;
    private void boundary(){
        if(!local()||!player.playing||!player.ready||end<=0)return;
        if(end-player.position()<=12)player.loopSeek(start);
        else schedule();
    }
    void schedule(){
        if(hitMap>=0||localHits!=null)syncHits();
        clock.removeCallbacks(check);
        if(local()&&end>0&&player.playing&&player.ready)
            clock.postDelayed(check,Math.max(32,Math.round((end-player.position())/Math.max(.25f,player.speed))));
    }
    boolean repeatAtEnd(){
        if(!local()||end==0)return false;
        player.loopSeek(start);
        return true;
    }
    void remember(){
        if(!local())return;
        scoped=true;
        settings.edit().putFloat("rate/"+key,player.speed).putBoolean("pitch/"+key,player.preserve).apply();
    }
    void updateSavedRate(){
        if(scoped&&local()&&(settings.getFloat("rate/"+key,1)!=player.speed||settings.getBoolean("pitch/"+key,true)!=player.preserve))remember();
    }
    void clearRate(){
        if(!local())return;
        settings.edit().remove("rate/"+key).remove("pitch/"+key).apply();
        boolean restore=scoped;scoped=false;
        if(restore)player.rate(baseSpeed,basePitch);
    }
    boolean saveLoop(int a,int b){
        if(!local()||a<0||b-a<1000||b>player.duration())return false;
        start=a;end=b;
        settings.edit().putInt("a/"+key,a).putInt("b/"+key,b).apply();
        player.loopSeek(start);return true;
    }
    int loopStart(){return start;}
    int loopEnd(){return end;}
    void clearLoop(){
        if(!local())return;
        start=end=0;clock.removeCallbacks(check);
        settings.edit().remove("a/"+key).remove("b/"+key).apply();
    }
    static String lang(String en,String ru){return "ru".equals(Words.locale().getLanguage())?ru:en;}
    void panel(Home h,LinearLayout body,LinearLayout loop,LinearLayout hits,Runnable sync,android.app.Dialog sheet){
        if(!local())return;
        String file=key;
        TextView info=text(h,"",13,MUTED);loop.addView(info,-1,dp(h,34));
        int[] a={start};
        Runnable refresh=()->info.setText((settings.contains("rate/"+file)?lang("Saved","Сохранено")+"  "+settings.getFloat("rate/"+file,1)+"×    ":"")+
            "A  "+stamp(a[0])+"     B  "+(end>0?stamp(end):"—"));
        refresh.run();
        java.util.function.Consumer<Runnable> action=task->{
            if(!local()||!file.equals(key)){sheet.dismiss();return;}
            task.run();refresh.run();
        };
        Solid.divide(h,body);
        Switch save=Solid.toggle(h,lang("Remember for this track","Запомнить для трека"));
        save.setTag("rememberRate");save.setChecked(settings.contains("rate/"+file));
        save.setOnCheckedChangeListener((v,on)->action.accept(()->{if(on)remember();else{clearRate();sync.run();}}));
        body.addView(save,-1,-2);
        LinearLayout marks=line(h,false);
        for(String tag:new String[]{"A","B","× A–B"}){
            TextView control=h.button(tag,()->action.accept(()->{
                if(tag.equals("A"))a[0]=player.position();
                else if(tag.equals("B")){
                    if(!saveLoop(a[0],player.position()))h.toast(lang("Set B at least one second after A","Поставь B хотя бы на секунду позже A"));
                }else{clearLoop();a[0]=0;}
            }));
            control.setTag("loop"+tag);
            if(marks.getChildCount()>0)marks.addView(new Space(h),dp(h,8),1);
            marks.addView(control,new LinearLayout.LayoutParams(0,dp(h,46),1));
        }
        loop.addView(marks,-1,-2);
        // Keep the room's chart and the track's local preference independent.
        TextView hit=h.button(lang("Hitsounds","Хитсаунды")+"  …",()->{});
        hit.setEnabled(false);hit.setTag("localHits");
        hits.addView(hit,-1,dp(h,48));
        java.util.Set<Integer> ids=new java.util.LinkedHashSet<>();
        ids.add(MapArt.map(player.track));
        charts:for(java.util.Set<Integer> set:player.track.ids.values())
            for(int id:set){ids.add(id);if(ids.size()>=256)break charts;}
        ids.add(0);
        if(hitMap>=0)ids.add(hitMap);
        RoomHits.available((Library)player.getApplication(),file,ids,maps->{
            if(!sheet.isShowing()||!local()||!file.equals(key))return;
            if(maps.isEmpty()){
                hit.setText(lang("Hitsounds · import the original map","Хитсаунды · нужен оригинал карты"));
                return;
            }
            String label=lang("Hitsounds","Хитсаунды"),off=lang("Off","Выкл.");
            String[] names=new String[maps.size()+1];names[0]=off;
            for(int i=0;i<maps.size();i++)names[i+1]=maps.get(i)==0?lang("Local","Локальная"):"#"+maps.get(i);
            Runnable show=()->hit.setText(label+"  ·  "+names[maps.indexOf(hitMap)+1]);
            show.run();hit.setEnabled(true);
            hit.setOnClickListener(v->action.accept(()->{
                if(maps.size()==1){chooseHits(hitMap==maps.get(0)?-1:maps.get(0));show.run();return;}
                new WaveDialog.Builder(h)
                    .setTitle(label).setSingleChoiceItems(names,maps.indexOf(hitMap)+1,(dialog,which)->{
                        dialog.dismiss();
                        if(sheet.isShowing())action.accept(()->{chooseHits(which==0?-1:maps.get(which-1));show.run();});
                    }).show();
            }));
        });
    }
}
