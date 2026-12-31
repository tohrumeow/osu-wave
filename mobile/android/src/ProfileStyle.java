package com.tohrumeow.osuwave.preview;

import android.app.*;
import android.content.Context;
import android.graphics.*;
import android.view.*;
import android.widget.*;
import java.util.Arrays;
import java.io.*;
import java.net.*;
import org.json.JSONObject;
import static com.tohrumeow.osuwave.preview.Home.*;
import static com.tohrumeow.osuwave.preview.TrackOptions.lang;

final class ProfileStyle {
    static final String[] frames=("classic orbit prism crown aurora pulse eclipse vinyl halo petal comet frost "+
        "neko sakura seraph volt headset lunar snowfall candy laurel ace diamond orbitals valentine abyss imp sprite bamboo pixel").split(" ");
    private static final String[] glows="off rose ice gold mint iris ember pearl".split(" ");
    private static final int[] colors={WHITE,0xffff8aba,0xff94d6ff,0xffffd47d,0xff84f3d0,0xffc2a1ff,0xffff956d,0xfffff5ed};
    private static final String[] motions="still shimmer fade spin spectrum".split(" ");
    static Bitmap icon(Context c,String key){
        if(!key.matches("[a-z0-9-]+"))return null;
        try(InputStream in=c.getAssets().open("profile-icons/"+key+".png")){return BitmapFactory.decodeStream(in);}
        catch(IOException missing){return null;}
    }
    private static int index(String[] keys,String key){return Math.max(0,Arrays.asList(keys).indexOf(key));}
    static void apply(ImageView art,TextView user,String frame,String glow){
        int n=index(glows,glow);
        user.setTextColor(colors[n]);user.setShadowLayer(n==0?0:dp(user.getContext(),5),0,0,(colors[n]&0xffffff)|0x88000000);
        art.setImageBitmap(icon(art.getContext(),frames[index(frames,frame)]));
    }
    private static JSONObject request(String token,int id,String options)throws Exception{
        URL url=new URL("https://osu-wave-connect.vercel.app/api/support?appearance="+id+options);
        HttpURLConnection c=(HttpURLConnection)url.openConnection();
        return exchange(c,token,!options.isEmpty());
    }
    static final class Rejected extends IOException{
        final int code;
        Rejected(int status){code=status;}
    }
    static JSONObject exchange(HttpURLConnection c,String token,boolean write)throws Exception{
        c.setInstanceFollowRedirects(false);c.setConnectTimeout(5000);c.setReadTimeout(10000);
        c.setUseCaches(false);
        try{
            c.setRequestProperty("Authorization","Bearer "+token);
            if(write){
                c.setRequestMethod("PUT");c.setDoOutput(true);c.setFixedLengthStreamingMode(2);
                c.setRequestProperty("Content-Type","application/json");
                try(OutputStream out=c.getOutputStream()){out.write(new byte[]{123,125});}
            }
            int status=c.getResponseCode();
            if(status!=200)throw new Rejected(status);
            return new JSONObject(Maps.text(c::getInputStream,131072));
        }finally{c.disconnect();}
    }
    private static boolean confirmed(JSONObject value,String[] s){
        return value.optBoolean("supporter")&&s[0].equals(value.optString("frame"))&&
            s[1].equals(value.optString("glow"))&&s[2].equals(value.optString("motion","still"));
    }
    interface Save{void apply(String[] values,java.util.function.Consumer<String> done);}
    static void load(Home h,Library app,TextView name,TextView badge,ImageView frame){
        load(h,app,name,badge,frame,()->{});
    }
    static void load(Home h,Library app,TextView name,TextView badge,ImageView frame,Runnable show){
        JSONObject user=app.login.profile();
        if(user==null)return;
        int id=user.optInt("id");
        new Thread(()->{
            String token=app.login.cloud();
            if(token.isEmpty()||id<=0)return;
            try{
                JSONObject style=request(token,id,"");
                if(style==null||!style.optBoolean("supporter"))return;
                h.runOnUiThread(()->{
                    if(!name.isAttachedToWindow()||!token.equals(app.login.cloud()))return;
                    apply(frame,name,style.optString("frame"),style.optString("glow"));
                    show.run();
                    if(badge!=null){badge.setText("♥  osu!wave Supporter   ⚙");badge.setTextColor(PINK);}
                    ((View)name.getParent()).setOnClickListener(v->editor(h,style,(s,done)->{
                        String options="&frame="+s[0]+"&glow="+s[1]+"&motion="+s[2];
                        new Thread(()->{
                            int code=0;
                            try{
                                if(!token.equals(app.login.cloud()))throw new Rejected(401);
                                try{
                                    if(confirmed(request(token,id,options),s))code=200;
                                }catch(Rejected denied){
                                    if(denied.code<500)throw denied;
                                    code=denied.code;
                                }catch(IOException|org.json.JSONException missingReply){ /* Verify a potentially committed write. */ }
                                if(code!=200&&token.equals(app.login.cloud())){
                                    JSONObject current=request(token,id,"");
                                    if(confirmed(current,s))code=200;
                                    else if(!current.optBoolean("supporter"))code=403;
                                    else if(code==0)code=409;
                                }
                            }catch(Rejected e){code=e.code;}catch(Exception unavailable){}
                            int status=code;
                            h.runOnUiThread(()->{
                                if(h.isDestroyed())return;
                                JSONObject current=app.login.profile();
                                if(!name.isAttachedToWindow()||current==null||current.optInt("id")!=id||!token.equals(app.login.cloud())){
                                    done.accept(null);return;
                                }
                                if(status==200){
                                    try{style.put("frame",s[0]).put("glow",s[1]).put("motion",s[2]);}catch(Exception ignored){}
                                    apply(frame,name,s[0],s[1]);done.accept(null);
                                }else if(status==403||status==401){
                                    frame.setImageDrawable(null);name.setTextColor(WHITE);name.setShadowLayer(0,0,0,0);
                                    ((View)name.getParent()).setOnClickListener(null);
                                    if(badge!=null)badge.setText(Words.t(R.string.wave_profile));
                                    for(String key:new String[]{"profileGear","profileSupporter"}){
                                        View view=frame.getRootView().findViewWithTag(key);if(view!=null)view.setVisibility(View.GONE);
                                    }
                                    done.accept(null);
                                }else done.accept(status==429?lang("Try again in a minute","Повторите через минуту"):
                                    status==409?lang("Account still has the previous style","В аккаунте осталось прежнее оформление"):
                                    lang("Could not confirm changes","Не удалось подтвердить сохранение")+(status>0?" · HTTP "+status:""));
                            });
                        },"profile-apply").start();
                    }));
                });
            }catch(Exception offline){ /* Keep account actions available offline. */ }
        },"profile-style").start();
    }
    static Dialog editor(Home h,JSONObject style,Save save){
        Dialog d=new Dialog(h,android.R.style.Theme_Material_NoActionBar);
        LinearLayout root=line(h,true);root.setBackground(h.design.surface());
        WaveUI.insets(h,root,h.getResources().getDisplayMetrics().widthPixels,16);
        root.addView(WaveUI.header(h,d,lang("Profile style","Оформление профиля")),-1,-2);
        root.setGravity(Gravity.TOP);
        int[] selected={index(frames,style.optString("frame")),index(glows,style.optString("glow")),index(motions,style.optString("motion"))};
        JSONObject owner=((Library)h.getApplication()).login.profile();
        LinearLayout preview=line(h,false);preview.setPadding(0,dp(h,4),0,dp(h,10));
        FrameLayout art=new FrameLayout(h);ImageView avatar=ProfilePage.portrait(h),ring=new ImageView(h);
        MapArt.avatar(avatar,owner);
        art.addView(avatar,new FrameLayout.LayoutParams(dp(h,54),dp(h,54),Gravity.CENTER));art.addView(ring,-1,-1);
        preview.addView(art,dp(h,74),dp(h,74));
        LinearLayout labels=labels(h,owner==null?"osu!wave":owner.optString("username"),"");
        TextView name=(TextView)labels.getChildAt(0),frameName=(TextView)labels.getChildAt(1);
        name.setTextSize(20);preview.addView(labels,stretch());root.addView(preview,-1,-2);
        String[] shades=lang("Default Rose Ice Gold Mint Iris Ember Pearl","Обычный Роза Лёд Золото Мята Ирис Огонь Жемчуг").split(" ");
        String[] effects=lang("Still Shimmer Fade Spin Spectrum","Статика Блеск Пульс Вращение Спектр").split(" ");
        TextView motion=h.button("",null);motion.setTag("styleMotion");
        motion.setOnClickListener(v->GraphiteMenu.show(h,v,lang("Desktop effect","Эффект на ПК"),Arrays.asList(effects),i->{
            selected[2]=i;motion.setText(lang("Desktop effect","Эффект на ПК")+"  ·  "+effects[i]+"  ⌄");
        },0,selected[2],null));
        TextView subtitle=text(h,lang("Nickname color","Цвет ника"),14,MUTED);root.addView(subtitle,-1,-2);
        LinearLayout palette=line(h,false);palette.setGravity(Gravity.START|Gravity.CENTER_VERTICAL);
        Runnable refresh=()->{
            apply(ring,name,frames[selected[0]],glows[selected[1]]);
            frameName.setText(frames[selected[0]]+"  ·  "+shades[selected[1]]);
            motion.setText(lang("Desktop effect","Эффект на ПК")+"  ·  "+effects[selected[2]]+"  ⌄");
            for(int i=0;i<palette.getChildCount();i++){
                TextView b=(TextView)palette.getChildAt(i);
                b.setSelected(i==selected[1]);b.setText(i==selected[1]?"✓":"");
            }
        };
        for(int i=0;i<colors.length;i++){
            int n=i;
            TextView dot=text(h,"",17,0xff131316);dot.setGravity(Gravity.CENTER);dot.setTag("glow-"+glows[n]);
            dot.setContentDescription(shades[n]);dot.setTextColor(i==0?WHITE:0xff131316);
            android.graphics.drawable.GradientDrawable fill=bg(h,i==0?PANEL:colors[i],16);fill.setStroke(dp(h,1),0x6affffff);
            dot.setBackground(new android.graphics.drawable.InsetDrawable(fill,dp(h,5)));
            dot.setOnClickListener(v->{selected[1]=n;refresh.run();});
            palette.addView(dot,dp(h,42),dp(h,42));
        }
        HorizontalScrollView swatches=new HorizontalScrollView(h);swatches.setHorizontalScrollBarEnabled(false);
        swatches.addView(palette);root.addView(swatches,-1,dp(h,54));root.addView(motion,-1,dp(h,46));
        TextView title=text(h,lang("Avatar frame","Рамка аватара"),15,WHITE);root.addView(title,-1,dp(h,42));
        GridView grid=new GridView(h);grid.setNumColumns(GridView.AUTO_FIT);grid.setColumnWidth(dp(h,78));
        grid.setTag("styleGrid");grid.setVerticalSpacing(dp(h,6));grid.setHorizontalSpacing(dp(h,6));
        grid.setAdapter(new BaseAdapter(){
            public int getCount(){return frames.length;}
            public String getItem(int i){return frames[i];}
            public long getItemId(int i){return i;}
            public View getView(int i,View recycled,ViewGroup parent){
                ImageView v=recycled instanceof ImageView?(ImageView)recycled:new ImageView(h);
                v.setLayoutParams(new AbsListView.LayoutParams(-1,dp(h,78)));
                v.setContentDescription(frames[i]);v.setPadding(dp(h,5),dp(h,5),dp(h,5),dp(h,5));
                if(!frames[i].equals(v.getTag())){v.setTag(frames[i]);v.setImageBitmap(icon(h,frames[i]));}
                v.setBackground(WaveUI.choice(h,i==selected[0],11));v.setSelected(i==selected[0]);
                return v;
            }
        });
        grid.setOnItemClickListener((a,b,i,id)->{selected[0]=i;grid.invalidateViews();refresh.run();});
        root.addView(grid,new LinearLayout.LayoutParams(-1,0,1));
        TextView error=text(h,"",13,PINK);error.setGravity(Gravity.CENTER);error.setVisibility(View.GONE);error.setSingleLine(false);
        root.addView(error,-1,-2);
        TextView done=h.button(lang("Apply","Применить"),null);WaveUI.select(done,true,11);done.setTag("applyStyle");
        done.setOnClickListener(v->{
            String[] values={frames[selected[0]],glows[selected[1]],motions[selected[2]]};
            error.setVisibility(View.GONE);done.setEnabled(false);grid.setEnabled(false);motion.setEnabled(false);
            for(int i=0;i<palette.getChildCount();i++)palette.getChildAt(i).setEnabled(false);
            done.setText(lang("Saving…","Сохранение…"));
            save.apply(values,message->{
                if(!d.isShowing())return;
                if(message==null){d.dismiss();return;}
                error.setText(message);error.setVisibility(View.VISIBLE);
                done.setText(lang("Retry","Повторить"));done.setEnabled(true);grid.setEnabled(true);motion.setEnabled(true);
                for(int i=0;i<palette.getChildCount();i++)palette.getChildAt(i).setEnabled(true);
            });
        });
        LinearLayout.LayoutParams end=new LinearLayout.LayoutParams(-1,dp(h,49));end.topMargin=dp(h,8);root.addView(done,end);
        refresh.run();
        d.setContentView(root);d.show();ProfilePage.side(h,d);return d;
    }
}
