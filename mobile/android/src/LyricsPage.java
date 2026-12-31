package com.tohrumeow.osuwave.preview;

import android.app.Dialog;
import android.view.*;
import android.widget.*;
import android.graphics.*;
import java.util.*;
import static com.tohrumeow.osuwave.preview.Home.*;
import static com.tohrumeow.osuwave.preview.TrackOptions.lang;
import static com.tohrumeow.osuwave.preview.Words.t;

final class LyricsPage {
    private static final java.util.regex.Pattern TIME=java.util.regex.Pattern.compile("\\[(\\d{1,3}):(\\d{2})(?:[.:](\\d{1,3}))?\\]");
    private static final java.util.regex.Pattern WORD=java.util.regex.Pattern.compile("<(\\d{1,3}):(\\d{2})(?:[.:](\\d{1,3}))?>");
    private static int ms(java.util.regex.Matcher m){
        return (Integer.parseInt(m.group(1))*60+Integer.parseInt(m.group(2)))*1000+
            Integer.parseInt(((m.group(3)==null?"":m.group(3))+"000").substring(0,3));
    }
    static final class Line {
        final int time;
        final String text;
        final ArrayList<Integer> starts=new ArrayList<>(),offsets=new ArrayList<>();
        Line(int start,String raw){
            time=start;
            java.util.regex.Matcher words=WORD.matcher(raw);StringBuilder plain=new StringBuilder();int last=0;
            while(words.find()){
                plain.append(raw,last,words.start());starts.add(ms(words));offsets.add(plain.length());last=words.end();
            }
            text=plain.append(raw.substring(last)).toString();
        }
        int end(int pos,int until){
            if(!starts.isEmpty()){
                for(int i=0;i<starts.size();i++)if(starts.get(i)>pos)return offsets.get(i);
                return text.length();
            }
            // Only interpolate if the source supplies line timing alone.
            int count=text.codePointCount(0,text.length());
            int chars=Math.max(0,Math.min(count,(int)Math.ceil(count*(pos-time)/(double)Math.max(1,until-time))));
            return text.offsetByCodePoints(0,chars);
        }
    }
    static ArrayList<Line> parse(String value){
        ArrayList<Line> rows=new ArrayList<>();
        for(String raw:value.split("\\r?\\n")){
            java.util.regex.Matcher m=TIME.matcher(raw);String clean=m.replaceAll("").trim();m.reset();
            while(m.find()&&rows.size()<5000)rows.add(new Line(ms(m),clean.isEmpty()?"♪":clean));
        }
        rows.sort(Comparator.comparingInt(l->l.time));return rows;
    }
    static Dialog open(Home h,Player p,java.util.concurrent.ExecutorService worker){
        boolean wide=h.tablet!=null;
        if(wide&&h.tablet.lyricsPanel!=null&&h.tablet.lyricsPanel.isShowing()){
            h.tablet.lyricsPanel.dismiss();return null;
        }
        Maps.Track song=p.track;Dialog d=new Dialog(h,android.R.style.Theme_Material_NoActionBar);
        LinearLayout box=line(h,true);box.setBackground(h.design.surface());WaveUI.insets(h,box,0,18,8);
        LinearLayout bar=WaveUI.header(h,d,t(R.string.wave_lyrics));box.addView(bar,-1,-2);
        LinearLayout head=line(h,false);ImageView art=new ImageView(h);
        WaveUI.rounded(art,bg(h,PANEL,10));art.setScaleType(ImageView.ScaleType.CENTER_CROP);MapArt.bind(art,song);
        head.addView(art,dp(h,58),dp(h,58));head.addView(new Space(h),dp(h,12),1);
        head.addView(labels(h,song.title,song.artist),stretch());box.addView(head,-1,dp(h,82));
        android.content.SharedPreferences prefs=h.getSharedPreferences("localLyrics",0);
        EditText edit=new EditText(h);edit.setTextColor(WHITE);edit.setGravity(Gravity.TOP);edit.setTextSize(17);
        edit.setHint(t(R.string.wave_paste));edit.setFilters(new android.text.InputFilter[]{new android.text.InputFilter.LengthFilter(50000)});
        android.content.SharedPreferences style=h.getSharedPreferences("lyricsView",0);
        edit.setText(prefs.getString(song.file,""));
        LinearLayout tools=line(h,false);box.addView(tools,-1,dp(h,52));
        ScrollView settings=new ScrollView(h);settings.setVerticalScrollBarEnabled(false);
        LinearLayout choices=line(h,true);settings.addView(choices);
        settings.setVisibility(View.GONE);box.addView(settings,new LinearLayout.LayoutParams(-1,0,1));
        LinearLayout search=line(h,true);box.addView(search,new LinearLayout.LayoutParams(-1,0,1));
        ListView list=new ListView(h);list.setDivider(null);list.setVerticalScrollBarEnabled(false);
        list.setVerticalFadingEdgeEnabled(true);list.setFadingEdgeLength(dp(h,44));list.setClipToPadding(false);
        list.setTag("karaoke");
        for(View v:new View[]{edit,list})box.addView(v,new LinearLayout.LayoutParams(-1,0,1));
        LinearLayout controls=line(h,false);box.addView(controls,-1,dp(h,66));controls.setVisibility(View.GONE);
        ImageButton play=WaveUI.icon(h,R.drawable.glyph_play,24,WHITE,t(R.string.play),p::toggle);
        controls.addView(WaveUI.icon(h,R.drawable.glyph_back,24,WHITE,t(R.string.back),()->p.move(-1)),new LinearLayout.LayoutParams(0,-1,1));
        controls.addView(play,new LinearLayout.LayoutParams(0,-1,1));
        controls.addView(WaveUI.icon(h,R.drawable.glyph_right,24,WHITE,t(R.string.next),()->p.move(1)),new LinearLayout.LayoutParams(0,-1,1));
        TextView mode=h.button("",null);mode.setPadding(dp(h,14),0,dp(h,14),0);bar.addView(mode);
        class Lines extends BaseAdapter implements Runnable {
            ArrayList<Line> data;int current=-1,colored=-1;boolean timed,editing;
            int display=style.getInt("display",1),offset=style.getInt("offset/"+song.file,0),version=0;
            final String[] modes={lang("Lines","Строки"),lang("Karaoke","Караоке"),lang("Focus","Фокус"),lang("Read","Весь текст")};
            final String[] versions={lang("Original","Оригинал"),lang("Romaji","Ромадзи"),lang("English","Английский"),lang("Russian","Русский")};
            final TextView select=h.button("",null),delay=text(h,"",13,MUTED),gear=h.button("Aa",null);
            String key(){return version==0?song.file:song.file+"/"+version;}
            boolean stamping;int stampIndex;
            final ArrayList<Integer> stamps=new ArrayList<>();
            int highlight,scale;android.graphics.Typeface font;
            void apply(){
                int size=dp(h,58*style.getInt("art",100)/100);
                art.getLayoutParams().width=art.getLayoutParams().height=size;
                WaveUI.rounded(art,bg(h,PANEL,style.getInt("round",10)));art.requestLayout();
                font=style.getInt("font",0)==0?face(h,true):Typeface.create(new String[]{"sans-serif","sans-serif","serif","monospace"}[style.getInt("font",0)],Typeface.BOLD);
                highlight=style.getInt("color",PINK);scale=style.getInt("scale",100);
                select.setText(modes[display]+"  ▾");delay.setGravity(Gravity.CENTER);
                delay.setText(String.format(Words.locale(),"%+.1f "+lang("s","с"),offset*.001));
                if(wide)h.tablet.lyricsMeter(style.getBoolean("hide",false));
                current=colored=-1;notifyDataSetChanged();
            }
            void shift(int by){
                offset=Math.max(-30000,Math.min(30000,offset+by));style.edit().putInt("offset/"+song.file,offset).apply();apply();
            }
            void tool(TextView v,int width){
                v.setMinHeight(0);v.setTextSize(13);v.setPadding(0,0,0,0);
                LinearLayout.LayoutParams lp=new LinearLayout.LayoutParams(dp(h,width),dp(h,42),width==0?1:0);
                lp.setMargins(dp(h,2),0,dp(h,2),0);tools.addView(v,lp);
            }
            void setup(){
                select.setOnClickListener(v->GraphiteMenu.show(h,v,t(R.string.wave_lyrics),Arrays.asList(modes),n->{
                    display=n;style.edit().putInt("display",n).apply();apply();
                },0,display,null));
                gear.setOnClickListener(v->options(settings.getVisibility()!=View.VISIBLE));
                tool(select,0);tool(h.button("−0.1",()->shift(-100)),44);
                tools.addView(delay,dp(h,57),-1);tool(h.button("+0.1",()->shift(100)),44);tool(gear,44);
                gear.setTag("lyrics-settings");apply();
            }
            void item(String label,Runnable task){
                TextView v=h.button(label,task);v.setTextSize(14);
                LinearLayout.LayoutParams lp=new LinearLayout.LayoutParams(-1,-2);lp.topMargin=dp(h,7);choices.addView(v,lp);
            }
            void pick(String label,String[] labels,int chosen,java.util.function.IntConsumer done){
                item(label+"    ·    "+labels[chosen]+"  ▾",()->WaveUI.choices(h,label,Arrays.asList(labels),n->{done.accept(n);apply();options(true);}));
            }
            void toggle(String name,String key,boolean def){
                Switch v=Solid.toggle(h,name);v.setChecked(style.getBoolean(key,def));v.setTextColor(WHITE);
                v.setOnCheckedChangeListener((b,on)->{style.edit().putBoolean(key,on).apply();apply();});
                choices.addView(v,-1,dp(h,52));
            }
            void options(boolean visible){
                if(stamping)finish();
                if(!visible){settings.setVisibility(View.GONE);show(editing);return;}
                list.removeCallbacks(this);list.setVisibility(View.GONE);edit.setVisibility(View.GONE);
                controls.setVisibility(View.GONE);search.setVisibility(View.GONE);settings.setVisibility(View.VISIBLE);
                choices.removeAllViews();mode.setText(t(R.string.done));
                pick(lang("Text","Версия текста"),versions,version,n->{
                    prefs.edit().putString(key(),edit.getText().toString()).apply();version=n;edit.setText(prefs.getString(key(),""));editing=edit.length()==0;
                });
                if(version!=0)toggle(lang("Show original","Вместе с оригиналом"),"pair",false);
                pick(lang("Font","Шрифт"),new String[]{"Manrope","System","Serif","Mono"},style.getInt("font",0),n->style.edit().putInt("font",n).apply());
                pick(lang("Text size","Размер текста"),new String[]{"80%","85%","90%","95%","100%","105%","110%","115%","120%","125%"},(scale-80)/5,n->style.edit().putInt("scale",80+5*n).apply());
                int[] tones={PINK,0xffffffff,0xff88dfcc,0xff91bcff,0xffffcd86,0xffcea3ff};
                pick(lang("Highlight","Подсветка"),new String[]{"Rose","White","Mint","Sky","Gold","Iris"},style.getInt("tone",0),n->style.edit().putInt("tone",n).putInt("color",tones[n]).apply());
                pick(lang("Cover","Обложка"),new String[]{"▣","▢","◯"},style.getInt("shape",1),n->style.edit().putInt("shape",n).putInt("round",new int[]{0,10,30}[n]).apply());
                pick(lang("Preview size","Размер превью"),new String[]{"70%","75%","80%","85%","90%","95%","100%"},(style.getInt("art",100)-70)/5,n->style.edit().putInt("art",70+5*n).apply());
                if(wide)toggle(lang("Hide waveform","Скрыть визуализатор"),"hide",false);
                toggle(lang("Automatic search","Искать автоматически"),"auto",true);
                toggle(lang("Fallback to Lyrics.ovh","Дополнительно искать в Lyrics.ovh"),"backup",true);
                item(lang("Import LRC or TXT","Загрузить LRC или TXT"),()->{editing=true;options(false);h.importLyrics(edit);});
                if(edit.length()>0){
                    item(lang("Tap to time lines","Разметить строки"),()->{
                        editing=false;options(false);if(data.isEmpty())return;
                        stamping=true;stampIndex=0;stamps.clear();mode.setText(t(R.string.done));current=0;colored=0;
                        controls.setVisibility(View.VISIBLE);list.setSelection(0);notifyDataSetChanged();
                        h.toast(lang("Tap each line as it starts","Нажимай на каждую строку в начале фразы"));
                    });
                    item(lang("Clear timing","Сбросить метки"),()->{edit.setText(WORD.matcher(TIME.matcher(edit.getText()).replaceAll("")).replaceAll(""));editing=true;options(false);});
                    item(lang("Remove text","Убрать текст"),()->{edit.setText("");editing=false;options(false);});
                }
                item(lang("Reset style","Сбросить оформление"),()->{
                    android.content.SharedPreferences.Editor restore=style.edit();
                    for(String k:new String[]{"font","scale","art","shape","round","hide","tone","color","display"})restore.remove(k);
                    restore.apply();display=1;apply();options(true);
                });
            }
            void finish(){
                stamping=false;
                if(stamps.size()==data.size()){
                    StringBuilder lrc=new StringBuilder();
                    for(int i=0;i<stamps.size();i++){
                        int ms=stamps.get(i);
                        lrc.append(String.format(Locale.ROOT,"[%02d:%02d.%03d]",ms/60000,ms/1000%60,ms%1000)).append(data.get(i).text).append('\n');
                    }
                    if(lrc.length()<=50000)edit.setText(lrc);
                }
                show(false);
            }
            void tap(int i){
                if(!stamping){
                    if(wide&&timed&&p.guest==null)p.seek(Math.max(0,data.get(i).time+offset));
                    else controls.setVisibility(controls.getVisibility()==View.VISIBLE?View.GONE:View.VISIBLE);
                    return;
                }
                if(i!=stampIndex||p.track!=song)return;
                int ms=Math.max(0,p.position()-offset);
                if(!stamps.isEmpty()&&ms<=stamps.get(stamps.size()-1))return;
                stamps.add(ms);current=++stampIndex;
                if(current==data.size()){finish();return;}
                list.smoothScrollToPositionFromTop(current,0,180);notifyDataSetChanged();
            }
            ArrayList<Line> original;
            public int getCount(){return data==null?0:data.size();}
            public Object getItem(int i){return data.get(i);}
            public long getItemId(int i){return i;}
            public View getView(int i,View old,ViewGroup parent){
                TextView view=old==null?text(h,"",24,WHITE):(TextView)old;
                view.setSingleLine(false);view.setEllipsize(null);view.setIncludeFontPadding(true);view.setTypeface(font);view.setTextSize((wide?26:24)*scale*.01f);
                view.setAlpha(display==2&&timed&&current>=0&&i!=current?.36f:1f);
                view.setPadding(dp(h,4),dp(h,10),dp(h,4),dp(h,10));view.setTextColor(stamping&&i==current?highlight:!timed||display==3?WHITE:i==current?(display==1?WHITE:highlight):0xff94949d);
                String value=data.get(i).text;
                if(original!=null&&i<original.size())value+="\n"+original.get(i).text;
                if(display==1&&current==i&&colored>0){
                    android.text.SpannableString span=new android.text.SpannableString(value);
                    span.setSpan(new android.text.style.ForegroundColorSpan(highlight),0,Math.min(value.length(),colored),0);view.setText(span);
                }else view.setText(value);
                return view;
            }
            void show(boolean input){
                editing=input;list.removeCallbacks(this);boolean waiting=!input&&edit.length()==0;
                list.setVisibility(input||waiting?View.GONE:View.VISIBLE);
                edit.setVisibility(input?View.VISIBLE:View.GONE);search.setVisibility(waiting?View.VISIBLE:View.GONE);
                mode.setText(input?t(R.string.done):lang("Edit","Изменить"));
                if(input)return;
                String value=edit.getText().toString();data=parse(value);timed=!data.isEmpty();current=colored=-1;
                if(!timed)for(String line:value.split("\\r?\\n"))data.add(new Line(-1,line));
                original=null;
                if(version!=0&&style.getBoolean("pair",false)){
                    String alt=prefs.getString(song.file,"");original=parse(alt);
                    if(original.isEmpty())for(String row:alt.split("\\r?\\n"))original.add(new Line(-1,row));
                }
                list.setAdapter(this);list.post(this);
            }
            public void run(){
                if(!d.isShowing()||editing)return;
                if(p.track!=song){
                    d.dismiss();if(p.track!=null&&p.track.file!=null&&!h.isDestroyed())open(h,p,worker);return;
                }
                if((wide||list.hasWindowFocus())&&!stamping){
                    play.setImageResource(p.playing?R.drawable.glyph_pause:R.drawable.glyph_play);
                    if(timed&&display!=3){
                        int pos=p.position()-offset,lo=0,hi=data.size();
                        while(lo<hi){int mid=(lo+hi)/2;if(data.get(mid).time<=pos)lo=mid+1;else hi=mid;}
                        int index=lo-1,next=lo<data.size()?data.get(lo).time:p.duration();
                        int chars=index<0?0:data.get(index).end(pos,next);
                        if(index!=current){
                            current=index;colored=chars;notifyDataSetChanged();
                            if(index>=0)list.smoothScrollToPositionFromTop(index,0,280);
                        }else if(chars!=colored){
                            colored=chars;View child=list.getChildAt(index-list.getFirstVisiblePosition());
                            if(child!=null)getView(index,child,list);
                        }
                    }
                }
                list.postDelayed(this,timed&&!stamping&&display!=3&&p.playing&&(wide||list.hasWindowFocus())?85:450);
            }
        }
        Lines lines=new Lines();
        lines.setup();
        mode.setOnClickListener(v->{
            if(lines.stamping)lines.finish();
            else if(settings.getVisibility()==View.VISIBLE)lines.options(false);
            else lines.show(!lines.editing);
        });
        list.addOnLayoutChangeListener((v,x,y,r,b,ox,oy,or,ob)->{
            if(b-y!=ob-oy){int pad=lines.timed?(b-y)*36/100:0;v.setPadding(0,pad,0,pad);}
        });
        list.setOnItemClickListener((parent,v,i,id)->lines.tap(i));
        list.setOnItemLongClickListener((parent,v,i,id)->{if(lines.timed&&p.guest==null)p.seek(Math.max(0,lines.data.get(i).time+lines.offset));return true;});
        LyricsLookup.attach(h,d,search,edit,song.artist,song.title,worker,()->lines.show(false));
        d.setContentView(box);d.setOnDismissListener(v->{
            list.removeCallbacks(lines);prefs.edit().putString(lines.key(),edit.getText().toString()).apply();
            if(h.lyricsTarget==edit)h.lyricsTarget=null;
            if(wide&&h.tablet.lyricsPanel==d){h.tablet.lyricsPanel=null;h.tablet.lyricsWidth(0);h.tablet.lyricsMeter(false);}
        });
        if(wide){
            Window w=d.getWindow();w.setGravity(Gravity.TOP|Gravity.RIGHT);w.setDimAmount(0);
            w.addFlags(WindowManager.LayoutParams.FLAG_NOT_TOUCH_MODAL);d.setCanceledOnTouchOutside(false);
            int width=Math.round(h.getWindow().getDecorView().getWidth()*.48f);
            w.setLayout(width,-1);h.tablet.lyricsPanel=d;h.tablet.lyricsWidth(width);
        }
        d.show();lines.show(false);
        if(edit.length()==0&&style.getBoolean("auto",true)&&search.getChildCount()>0)search.getChildAt(0).performClick();
        return d;
    }
}
