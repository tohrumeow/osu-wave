package com.tohrumeow.osuwave.preview;

import android.app.Dialog;
import android.view.*;
import android.widget.*;
import android.graphics.*;
import java.util.*;
import org.json.*;
import static com.tohrumeow.osuwave.preview.Home.*;
import static com.tohrumeow.osuwave.preview.TrackOptions.lang;
import static com.tohrumeow.osuwave.preview.Words.t;

final class ProfilePage {
    static ImageView portrait(Home h){
        ImageView avatar=new ImageView(h){
            final Path mask=new Path();
            @Override protected void onSizeChanged(int w,int height,int ow,int oh){
                super.onSizeChanged(w,height,ow,oh);
                mask.reset();mask.addCircle(w/2f,height/2f,Math.min(w,height)/2f,Path.Direction.CW);
            }
            @Override protected void onDraw(Canvas canvas){
                if(canvas.isHardwareAccelerated()){super.onDraw(canvas);return;}
                int before=canvas.save();canvas.clipPath(mask);super.onDraw(canvas);canvas.restoreToCount(before);
            }
        };
        WaveUI.rounded(avatar,bg(h,PANEL,32));return avatar;
    }
    static void side(Home h,Dialog page){
        Season.overlay(h,page);
        if(h.tablet==null)return;
        Window window=page.getWindow();
        window.setGravity(Gravity.END|Gravity.TOP);
        window.setDimAmount(.08f);
        window.setLayout(Math.round(h.getWindow().getDecorView().getWidth()*.48f),-1);
        page.setCanceledOnTouchOutside(true);
    }
    static Dialog notice(Home h,String title,String message){
        Dialog d=new Dialog(h,android.R.style.Theme_Material_NoActionBar);
        LinearLayout box=line(h,true);box.setTag("notice");box.setBackground(h.design.surface());
        WaveUI.insets(h,box,0,18,16);box.addView(WaveUI.header(h,d,title),-1,-2);
        TextView info=text(h,message,16,MUTED);info.setSingleLine(false);
        info.setPadding(0,dp(h,20),0,dp(h,20));box.addView(info,-1,-2);
        d.setContentView(box);d.show();return d;
    }
    private static void awards(Home h,LinearLayout row,int bits,boolean showLocked){
        row.removeAllViews();
        String[] icons={"on-repeat","wysi","new-year-2027"};
        String[] labels={lang("100 full plays without seeking","100 полных прослушиваний без перемотки"),
            lang("727 plays","727 прослушиваний"),lang("15 minutes from Dec 30 to Jan 1 UTC","15 минут с 30 декабря по 1 января UTC")};
        for(int i=0;i<icons.length;i++){
            boolean earned=(bits&(1<<i))!=0;
            if(!earned&&!showLocked)continue;
            ImageView image=new ImageView(h);
            String hint=labels[i];image.setContentDescription(hint);image.setTooltipText(hint);image.setOnClickListener(v->h.toast(hint));
            image.setImageBitmap(ProfileStyle.icon(h,icons[i]));image.setAlpha(earned?1f:.3f);
            int size=dp(h,showLocked?40:23);
            row.addView(image,size+dp(h,5),size);
        }
    }
    static Dialog open(Home h,String username,int id,java.util.function.IntConsumer action){
        Library app=(Library)h.getApplication();
        Dialog d=new Dialog(h,android.R.style.Theme_Material_NoActionBar);
        FrameLayout surface=new FrameLayout(h);surface.setBackground(h.design.surface());
        WaveUI.insets(h,surface,0,0,10);
        ScrollView scroll=new ScrollView(h);
        scroll.setVerticalScrollbarPosition(View.SCROLLBAR_POSITION_RIGHT);
        scroll.setScrollBarStyle(View.SCROLLBARS_OUTSIDE_OVERLAY);
        scroll.setScrollBarSize(dp(h,3));
        surface.addView(scroll,-1,-1);
        LinearLayout body=line(h,true);
        body.setPadding(dp(h,18),0,dp(h,18),dp(h,16));
        scroll.addView(body);body.setTag("waveProfile");
        body.addView(WaveUI.header(h,d,t(R.string.wave_profile)),-1,-2);
        FrameLayout card=new FrameLayout(h);WaveUI.rounded(card,bg(h,PANEL,11));
        ImageView banner=new ImageView(h);banner.setScaleType(ImageView.ScaleType.CENTER_CROP);banner.setContentDescription(lang("osu! cover","Обложка osu!"));
        card.addView(banner,-1,1);
        LinearLayout hero=line(h,false);hero.setGravity(Gravity.CENTER_VERTICAL);
        int pad=dp(h,10);hero.setPadding(pad,pad,pad,pad);
        hero.setBackground(new android.graphics.drawable.GradientDrawable(
            android.graphics.drawable.GradientDrawable.Orientation.TL_BR,new int[]{0xc22b222e,0xb823232b,0xe0121218}));
        card.addView(hero,-1,-2);
        hero.addOnLayoutChangeListener((v,l,t,r,b,ol,ot,or,ob)->{
            ViewGroup.LayoutParams lp=banner.getLayoutParams();
            if(b>t&&lp.height!=b-t){lp.height=b-t;banner.setLayoutParams(lp);}
        });
        FrameLayout art=new FrameLayout(h);
        ImageView avatar=portrait(h),frame=new ImageView(h);
        MapArt.avatar(avatar,app.login.profile());
        art.addView(avatar,new FrameLayout.LayoutParams(dp(h,54),dp(h,54),Gravity.CENTER));art.addView(frame,-1,-1);
        hero.addView(art,dp(h,72),dp(h,72));
        LinearLayout labels=line(h,true);labels.setPadding(dp(h,8),0,0,0);
        TextView name=text(h,username,21,WHITE);name.setTag("profileName");frame.setTag("profileFrame");name.setHorizontallyScrolling(false);name.setTypeface(face(h,true));
        TextView status=text(h,"osu!  ·  #"+id,12,MUTED);
        LinearLayout identity=line(h,false);
        identity.addView(name,new LinearLayout.LayoutParams(-2,-2,1));
        ImageView supporter=new ImageView(h);supporter.setTag("profileSupporter");
        supporter.setImageResource(R.drawable.glyph_liked);supporter.setColorFilter(WHITE);
        supporter.setContentDescription("osu!wave Supporter");supporter.setVisibility(View.GONE);
        supporter.setBackground(bg(h,PINK,8));supporter.setPadding(0,dp(h,2),0,dp(h,2));
        LinearLayout.LayoutParams heart=new LinearLayout.LayoutParams(dp(h,29),dp(h,15));
        heart.setMarginStart(dp(h,5));identity.addView(supporter,heart);
        name.setAutoSizeTextTypeUniformWithConfiguration(13,21,1,android.util.TypedValue.COMPLEX_UNIT_SP);
        LinearLayout earned=line(h,false);earned.setPadding(0,dp(h,2),0,dp(h,3));
        labels.addView(identity,-2,-2);labels.addView(earned,-1,-2);labels.addView(status,-1,-2);
        hero.addView(labels,stretch());
        LinearLayout actions=line(h,false);
        ImageButton gear=WaveUI.icon(h,R.drawable.glyph_gear,17,WHITE,lang("Profile style","Оформление профиля"),identity::performClick);
        gear.setTag("profileGear");gear.setVisibility(View.GONE);
        ImageButton refresh=WaveUI.icon(h,R.drawable.glyph_refresh,17,WHITE,t(R.string.wave_profile),()->{d.dismiss();open(h,username,id,action);});
        ImageButton visit=WaveUI.icon(h,R.drawable.glyph_globe,17,WHITE,t(R.string.visit),()->action.accept(0));
        for(ImageButton b:new ImageButton[]{gear,refresh,visit}){
            Graphite.tool(b);
            actions.addView(b,dp(h,37),dp(h,42));
        }
        if(h.getResources().getConfiguration().screenWidthDp*(h.tablet==null?1:.48f)<445){
            labels.removeView(status);
            LinearLayout bottom=line(h,false);bottom.addView(status,stretch());bottom.addView(actions,-2,-2);
            status.setHorizontallyScrolling(false);status.setSingleLine(false);status.setMaxLines(2);
            labels.addView(bottom,-1,-2);
        }else hero.addView(actions,-2,-2);
        body.addView(card,-1,-2);
        LinearLayout lists=line(h,false);
        ProfileMusic music=new ProfileMusic(h,app);
        TextView[] counts=new TextView[2];
        for(int i=0;i<2;i++){
            boolean played=i==1;
            LinearLayout link=line(h,false);link.setGravity(Gravity.CENTER_VERTICAL);
            TextView label=text(h,played?lang("Most played","Часто играемые"):lang("osu! favorites","Избранное osu!"),13,WHITE);
            label.setCompoundDrawables(WaveUI.glyph(h,played?R.drawable.glyph_bars:R.drawable.glyph_heart,17,PINK),null,null,null);
            label.setCompoundDrawablePadding(dp(h,5));label.setTypeface(face(h,true));
            label.setAutoSizeTextTypeUniformWithConfiguration(10,14,1,android.util.TypedValue.COMPLEX_UNIT_SP);
            link.addView(label,stretch());counts[i]=text(h,"",12,MUTED);
            counts[i].setPadding(0,0,pad,0);link.addView(counts[i]);
            link.setOnClickListener(v->music.load(id,played,0));lists.addView(link,new LinearLayout.LayoutParams(0,dp(h,52),1));
        }
        body.addView(lists,-1,-2);Solid.divide(h,body);
        LinearLayout disclosure=line(h,false);
        TextView achievements=text(h,lang("Achievements & sync","Достижения и синхронизация"),14,WHITE);
        achievements.setTypeface(face(h,true));disclosure.addView(achievements,stretch());
        ImageView arrow=new ImageView(h);arrow.setImageResource(R.drawable.glyph_right);arrow.setColorFilter(PINK);disclosure.addView(arrow,dp(h,19),dp(h,19));
        body.addView(disclosure,-1,dp(h,46));
        LinearLayout badges=line(h,false);body.addView(badges,-1,dp(h,52));badges.setVisibility(View.GONE);
        disclosure.setOnClickListener(v->{boolean expand=badges.getVisibility()!=View.VISIBLE;badges.setVisibility(expand?View.VISIBLE:View.GONE);arrow.setRotation(expand?90:0);});
        Solid.divide(h,body);
        if(app.player!=null)app.player.recap.tick(app.player.ready&&app.player.playing,app.player.speed);
        android.content.SharedPreferences stats=app.getSharedPreferences("recap-"+id,0);
        TextView source=text(h,lang("On this device","На этом устройстве"),12,MUTED);
        section(h,body,source);
        LinearLayout totals=line(h,false);String[] headers={lang("Time","Время"),lang("Plays","Прослушивания"),lang("Tracks","Треки")};
        TextView[] numbers=new TextView[3];
        for(int i=0;i<3;i++){
            LinearLayout col=labels(h,"…",headers[i]);numbers[i]=(TextView)col.getChildAt(0);
            numbers[i].setTextSize(19);totals.addView(col,stretch());
        }
        section(h,body,totals);
        JSONObject[] summary={null};
        TextView wrapped=h.button("osu!wave Wrapped",()->Recap.show(h,app,summary[0]));WaveUI.select(wrapped,true,11);
        wrapped.setCompoundDrawables(WaveUI.glyph(h,R.drawable.glyph_bars,23,PINK),null,WaveUI.glyph(h,R.drawable.glyph_chevron,16,PINK),null);
        wrapped.setCompoundDrawablePadding(pad);wrapped.setGravity(Gravity.CENTER_VERTICAL|Gravity.START);
        wrapped.setPadding(pad,0,pad,0);section(h,body,wrapped);
        LinearLayout history=line(h,false);history.addView(text(h,lang("Recently played","Недавние"),17,WHITE),stretch());
        TextView all=h.button(lang("History","История")+"   ›",null);all.setPadding(pad,0,pad,0);
        all.setPadding(dp(h,12),0,dp(h,12),0);all.setTextColor(PINK);history.addView(all);section(h,body,history);
        LinearLayout rows=line(h,true);body.addView(rows,-1,-2);
        LinearLayout ranked=line(h,true);body.addView(ranked,-1,-2);
        TextView exit=h.button(t(R.string.sign_out),()->{d.dismiss();action.accept(2);});exit.setTextColor(MUTED);section(h,body,exit);
        d.setContentView(surface);d.show();side(h,d);
        AccountSummary.banner(h,d,id,banner,counts);
        ProfileStyle.load(h,app,name,null,frame,()->{
            gear.setVisibility(View.VISIBLE);
            supporter.setVisibility(View.VISIBLE);
        });
        WaveConnect pc=app.connectedPC;
        boolean signed=AccountSummary.same(app,id);
        if(signed)source.setText(lang("Syncing profile…","Обновляем профиль…"));
        ConnectLink link=pc==null?null:pc.live();
        new Thread(()->{
            JSONObject remote=null;
            if(link!=null&&link.local&&link.peer==null&&PairedPC.read(h)!=null)try{
                remote=new JSONObject(new String(link.read("/profile/"+id,65536),"UTF-8"));
            }catch(Exception ignored){}
            JSONObject device=remote;
            JSONObject cloud=signed?AccountSummary.fetch(app,id):null;
            long ms=0;Set<String> unique=new HashSet<>();
            for(Map.Entry<String,?> e:stats.getAll().entrySet()){
                String k=e.getKey();
                if(k.startsWith("ms/")&&e.getValue() instanceof Long)ms+=(Long)e.getValue();
                if(k.length()>5&&k.charAt(4)=='/'&&Character.isDigit(k.charAt(0)))unique.add(k.substring(5));
            }
            long minutes=ms/60000;
            ArrayList<Maps.Track> tracks=new ArrayList<>();ArrayList<String> times=new ArrayList<>();
            java.text.DateFormat clock=android.text.format.DateFormat.getTimeFormat(h);
            Map<String,Maps.Track> library=app.tracks;
            try{
                org.json.JSONArray items=new org.json.JSONArray(stats.getString("recent","[]"));
                for(int i=items.length()-1;i>=0;i--){
                    org.json.JSONArray entry=items.getJSONArray(i);Maps.Track song=library.get(entry.getString(0));
                    if(song!=null){tracks.add(song);times.add(clock.format(new Date(entry.getLong(1))));}
                }
            }catch(org.json.JSONException ignored){}
            h.runOnUiThread(()->{
                if(!d.isShowing()||h.isDestroyed()||signed&&!AccountSummary.same(app,id))return;
                boolean paired=signed&&device!=null&&pc!=null&&app.connectedPC==pc&&pc.live()==link;
                if(signed)AccountSummary.align(stats,paired?device:null,cloud);
                summary[0]=cloud;
                int bits=(stats.getBoolean("replay",false)?1:0)|(stats.getInt("lifetime",0)>=727?2:0)|(stats.getLong("winter",0)>=900000?4:0);
                if(paired){
                    source.setText(lang("Listening on PC","На компьютере")+"  ·  osu!wave Connect");
                    long updated=device.optLong("updated");
                    if(updated>0){
                        Date sync=new Date(updated);
                        status.setText(lang("Synced ","Обновлено ")+android.text.format.DateFormat.getDateFormat(h).format(sync)+" · "+clock.format(sync));
                        status.setAutoSizeTextTypeUniformWithConfiguration(9,12,1,android.util.TypedValue.COMPLEX_UNIT_SP);
                    }
                    bits|=device.optInt("badges");
                    counts[0].setText(device.optString("favorites",""));counts[1].setText(device.optString("played",""));
                    long mins=device.optLong("seconds")/60;
                    numbers[0].setText(String.format(Locale.getDefault(),"%d:%02d",mins/60,mins%60));
                    numbers[1].setText(""+device.optInt("plays"));numbers[2].setText(""+device.optInt("tracks"));
                    JSONArray recent=device.optJSONArray("recent");
                    if(recent!=null&&pc!=null&&device.optInt("version")==pc.catalogVersion()){
                        tracks.clear();times.clear();
                        for(int i=0;i<Math.min(recent.length(),1000);i++){
                            JSONArray row=recent.optJSONArray(i);if(row==null)continue;
                            WaveConnect.Item item=pc.item(row.optInt(0));if(item==null)continue;
                            Maps.Track local=app.index.recording(item.stream);
                            tracks.add(local==null?item.stream:local);if(times.size()<4)times.add(clock.format(new Date(row.optLong(1))));
                        }
                    }
                    String image=device.optString("banner","");
                    if(image.startsWith("https://assets.ppy.sh/user-profile-covers/"))MapArt.banner(banner,image);
                }else if(cloud!=null){
                    source.setText(lang("Account","Аккаунт")+"  ·  osu!wave Connect");
                    String cachedBanner=stats.getString("pcBanner","");
                    if(banner.getTag()==null&&cachedBanner.startsWith("https://assets.ppy.sh/user-profile-covers/"))MapArt.banner(banner,cachedBanner);
                    if(cloud.has("favorites"))counts[0].setText(cloud.optString("favorites",""));
                    if(cloud.has("played"))counts[1].setText(cloud.optString("played",""));
                    long updated=cloud.optLong("updated");
                    if(updated>0){
                        Date sync=new Date(updated);
                        status.setText(lang("Synced ","Обновлено ")+android.text.format.DateFormat.getDateFormat(h).format(sync)+" · "+clock.format(sync));
                        status.setAutoSizeTextTypeUniformWithConfiguration(9,12,1,android.util.TypedValue.COMPLEX_UNIT_SP);
                    }
                    long mins=cloud.optLong("seconds")/60;
                    numbers[0].setText(String.format(Locale.getDefault(),"%d:%02d",mins/60,mins%60));
                    numbers[1].setText(""+cloud.optInt("plays"));numbers[2].setText(""+cloud.optInt("tracks"));
                }else{
                source.setText(lang("On this device","На этом устройстве")+(signed?lang(" · no account data"," · нет данных аккаунта"):""));
                numbers[0].setText(String.format(Locale.getDefault(),"%d:%02d",minutes/60,minutes%60));
                numbers[1].setText(""+stats.getInt("lifetime",0));numbers[2].setText(""+unique.size());
                }
                if(cloud!=null){
                    bits|=cloud.optInt("badges");
                    AccountSummary.top(h,d,ranked,cloud.optJSONArray("top"));
                    JSONObject years=cloud.optJSONObject("wrapped");
                    if(years!=null&&years.has("2026"))wrapped.setText("osu!wave Wrapped 2026");
                }
                awards(h,earned,bits,false);awards(h,badges,bits,true);
                if(!paired&&signed)((TextView)history.getChildAt(0)).setText(lang("Recent on device","Недавние на устройстве"));
                all.setVisibility(tracks.size()>4?View.VISIBLE:View.GONE);
                java.util.function.IntConsumer play=n->{d.dismiss();h.play(tracks,n);};
                all.setOnClickListener(v->TrackList.show(h,all.getText().toString(),tracks,-1,play));
                for(int i=0;i<Math.min(4,tracks.size());i++){
                    int n=i;View row=TrackList.row(h,null,tracks.get(i),times.get(i),false);
                    row.setOnClickListener(v->play.accept(n));rows.addView(row,-1,-2);
                }
                if(tracks.isEmpty())rows.addView(text(h,lang("No recent plays yet","Здесь появятся прослушанные треки"),14,MUTED),-1,dp(h,54));
            });
        },"profile-stats").start();
        return d;
    }
    static void section(Home h,LinearLayout body,View child){
        LinearLayout.LayoutParams lp=new LinearLayout.LayoutParams(-1,-2);
        lp.topMargin=dp(h,14);body.addView(child,lp);
    }
}
