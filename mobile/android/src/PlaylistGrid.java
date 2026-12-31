package com.tohrumeow.osuwave.preview;

import android.app.*;
import android.content.*;
import android.graphics.drawable.GradientDrawable;
import android.view.*;
import android.widget.*;
import java.util.*;
import static com.tohrumeow.osuwave.preview.Home.*;
import static com.tohrumeow.osuwave.preview.Maps.Track;
import static com.tohrumeow.osuwave.preview.Words.t;

final class PlaylistGrid extends Dialog {
    private final Home h;
    private final Library app;
    private final GridView grid;
    private final List<Long> ids;
    private final java.util.function.LongConsumer open;
    PlaylistGrid(Home h,Library app,java.util.function.LongConsumer open,Runnable imports){
        this(h,app,open,imports,null,null);
    }
    private final boolean choosing;
    private final LinearLayout types;
    private final TextView[] kindTabs=new TextView[2];
    private boolean collections;
    private final LinkedPlaylists linked;
    private final Track adding;
    @Override protected void onStart(){super.onStart();linked.show();}
    @Override protected void onStop(){linked.stop();super.onStop();}
    void pickedPC(android.net.Uri uri){
        DesktopList row=linked.picking;linked.picking=null;
        if(row!=null)linked.cover(row,uri);
    }
    PlaylistGrid(Home h,Library app,java.util.function.LongConsumer open,Runnable imports,Track add,Runnable takeOut){
        super(h,android.R.style.Theme_Material_NoActionBar);
        choosing=add!=null;adding=add;
        linked=new LinkedPlaylists(this,h,app);
        this.h=h;this.app=app;this.open=open;
        ids=new ArrayList<>();
        root=line(h,true);root.setGravity(Gravity.TOP);
        boolean wide=h.getResources().getConfiguration().screenWidthDp>=720;
        root.setBackground(h.design.surface());WaveUI.insets(h,root,0,wide?26:18,4);
        heading=WaveUI.header(h,this,t(choosing?R.string.add_to:R.string.playlists));
        TextView headingLabel=(TextView)heading.getChildAt(1);
        headingLabel.setTextSize(wide?26:22);
        heading.getChildAt(0).setBackground(null);
        root.addView(heading,-1,-2);
        quick=line(h,false);quick.setGravity(Gravity.CENTER_VERTICAL);quick.setBaselineAligned(false);
        quick.setPadding(0,dp(h,wide?10:4),0,dp(h,wide?14:7));
        for(int i=0;i<2;i++){
            boolean remote=i==1;
            TextView link=tabs[i]=h.button(remote?label("PC","ПК"):
                h.tablet==null?label("Phone","Телефон"):label("Tablet","Планшет"),()->tab(remote));
            link.setTextSize(wide?17:15);link.setGravity(Gravity.CENTER_VERTICAL);
            link.setCompoundDrawablePadding(dp(h,wide?13:7));
            link.setPadding(dp(h,6),0,dp(h,6),0);
            LinearLayout.LayoutParams lp=new LinearLayout.LayoutParams(-2,dp(h,wide?52:46));
            lp.leftMargin=dp(h,i==0?0:wide?34:14);quick.addView(link,lp);
        }
        quick.addView(new Space(h),stretch());
        root.addView(quick,-1,-2);
        if(choosing&&!(app.connectedPC!=null&&app.connectedPC.playlistSync))quick.setVisibility(View.GONE);
        create=h.button(t(R.string.add_list).replaceFirst("^[+＋]","").trim(),()->{dismiss();h.newLocalPlaylist(add);});
        create.setTextColor(WHITE);create.setTextSize(wide?19:16);
        create.setCompoundDrawables(Graphite.playlist(h),null,null,null);
        create.setCompoundDrawablePadding(dp(h,wide?16:12));
        create.setPadding(dp(h,wide?27:18),0,dp(h,wide?21:15),0);
        create.setAutoSizeTextTypeUniformWithConfiguration(12,wide?20:16,1,android.util.TypedValue.COMPLEX_UNIT_SP);
        if(wide&&quick.getVisibility()==View.VISIBLE)quick.addView(create,dp(h,288),dp(h,57));
        else{
            LinearLayout.LayoutParams lp=new LinearLayout.LayoutParams(-1,dp(h,51));lp.bottomMargin=dp(h,12);root.addView(create,lp);
        }
        if(!choosing){
            ImageButton load=WaveUI.icon(h,R.drawable.glyph_import,26,PINK,t(R.string.import_action),()->{dismiss();imports.run();});
            load.setBackground(null);LinearLayout.LayoutParams lp=new LinearLayout.LayoutParams(dp(h,46),dp(h,48));
            lp.leftMargin=dp(h,wide?20:0);quick.addView(load,lp);
        }
        Solid.divide(h,root);
        types=line(h,false);root.addView(types,-1,-2);
        for(int i=0;i<2;i++){
            boolean group=i==1;
            TextView tab=kindTabs[i]=h.button(group?label("Collections","Коллекции"):t(R.string.playlists),()->{collections=group;tab(true);});
            types.addView(tab,stretch());
        }
        if(takeOut!=null)ProfilePage.section(h,root,h.button(t(R.string.remove_current),()->{dismiss();takeOut.run();}));
        grid=new GridView(h);grid.setVerticalScrollBarEnabled(false);
        grid.setHorizontalSpacing(dp(h,wide?22:14));grid.setVerticalSpacing(dp(h,wide?26:16));
        grid.setNumColumns(columns());grid.setStretchMode(GridView.STRETCH_COLUMN_WIDTH);
        grid.setPadding(dp(h,wide?5:1),dp(h,wide?32:18),dp(h,wide?5:1),dp(h,14));grid.setClipToPadding(true);
        grid.setAdapter(new BaseAdapter(){
            public int getCount(){return ids.size();}
            public Long getItem(int i){return ids.get(i);}
            public long getItemId(int i){return ids.get(i);}
            public View getView(int i,View old,ViewGroup parent){
                long id=ids.get(i);
                if(old!=null&&Long.valueOf(id).equals(old.getTag())&&old.getWidth()==grid.getColumnWidth())return old;
                return tile(id,Math.max(dp(h,90),grid.getColumnWidth()));
            }
        });
        root.addView(grid,new LinearLayout.LayoutParams(-1,0,1));
        empty=h.button("",()->{if(!pc||lastLive==null){dismiss();imports.run();}});
        WaveUI.unboxed(empty);empty.setSingleLine(false);empty.setTextColor(MUTED);
        empty.setGravity(Gravity.CENTER);empty.setPadding(dp(h,12),0,dp(h,12),0);
        placeholder=line(h,true);placeholder.setGravity(Gravity.CENTER);
        ImageView symbol=new ImageView(h);symbol.setImageResource(R.drawable.glyph_playlists);symbol.setColorFilter(MUTED);
        placeholder.addView(symbol,dp(h,46),dp(h,46));placeholder.addView(empty,-2,-2);
        root.addView(placeholder,new LinearLayout.LayoutParams(-1,0,1));
        root.addView(h.tabletMini(()->{dismiss();h.revealPlayer();}),-1,-2);
        syncLists();
        setContentView(root);
    }
    private int columns(){
        int width=h.getResources().getConfiguration().screenWidthDp;
        return width<650?2:Math.max(3,Math.round(width/310f));
    }
    static final class DesktopList {
        final String name,kind,key;
        String remoteKey="",tag="",art="";
        final List<Track> songs;
        final List<WaveConnect.Item> members;
        DesktopList(String name,String kind,List<Track> songs,List<WaveConnect.Item> members){
            this.name=name;this.kind=kind;this.songs=songs;this.members=members;
            key=kind+"/"+name;
        }
    }
    private final List<DesktopList> desktop=new ArrayList<>();
    private boolean pc;
    private LinearLayout root,heading,quick;
    private TextView create,empty;
    private LinearLayout placeholder;
    private final TextView[] tabs=new TextView[2];
    private DesktopList detail;
    private ListView tracks;
    private Home.Rows adapter;
    private ImageButton save,download;
    private ProgressClock clock;
    private Object lastLists,lastSnapshot,lastLive,lastGroups;
    private String label(String en,String ru){return TrackOptions.lang(en,ru);}
    private String quantity(int n){
        if("en".equals(Words.locale().getLanguage()))return n+(n==1?" track":" tracks");
        return Words.tracks(n);
    }
    private void select(long id){
        if(id<=-2){
            DesktopList target=desktop.get((int)(-2-id));
            if(!choosing){showDetail(target);return;}
            if(!linked.current(target)){h.toast(t(R.string.pc_offline));return;}
            WaveConnect.Item found=null;
            for(WaveConnect.Item song:app.connectedPC.libraryItems()){
                if(adding==song.stream||adding.file!=null&&adding.file.equals(song.stream.file)){found=song;break;}
                if(MapArt.set(adding)>0&&MapArt.set(song.stream)==MapArt.set(adding)&&
                    (MapArt.map(adding)==MapArt.map(song.stream)||app.index.recording(song.stream)==adding))found=song;
            }
            if(found==null){h.toast(label("Track not found on PC","Трек не найден на ПК"));return;}
            if(target.members.contains(found)){h.toast("✓");return;}
            int track=found.id;
            linked.send(target,"tracks",j->j.put("add",new org.json.JSONArray().put(track)).put("remove",new org.json.JSONArray()));
            dismiss();return;
        }
        dismiss();open.accept(id);
    }
    private void tab(boolean onPC){
        pc=onPC;
        for(int i=0;i<2;i++){
            boolean active=(i==1)==pc;
            Graphite.source(h,tabs[i],active,i==1);
            tabs[i].setSelected(active);
        }
        types.setVisibility(!choosing&&pc&&detail==null?View.VISIBLE:View.GONE);
        for(int i=0;i<2;i++)WaveUI.tab(h,kindTabs[i],(i==1)==collections,true);
        ids.clear();
        if(pc){
            for(int i=0;i<desktop.size();i++)if(collections=="collection".equals(desktop.get(i).kind))ids.add(-2L-i);
        }else for(long id:app.lists.keySet())if(app.phoneList(id))ids.add(id);
        boolean list=detail==null;
        create.setVisibility(list&&!pc?View.VISIBLE:View.GONE);
        empty.setText(pc?(lastLive==null&&lastSnapshot==null?t(R.string.pc_required):t(R.string.no_matches)):t(R.string.import_files));
        placeholder.setVisibility(list&&ids.isEmpty()?View.VISIBLE:View.GONE);
        grid.setVisibility(list&&!ids.isEmpty()?View.VISIBLE:View.GONE);
        grid.setAdapter(grid.getAdapter());
    }
    void syncLists(){
        WaveConnect live=app.connectedPC;
        RestorePC.Catalog snapshot=h.pcSnapshot();
        Object groups=linked.live()&&linked.lists!=null?linked.lists:live==null?null:live.playlistVersion();
        if(lastLists!=app.lists||lastLive!=live||lastSnapshot!=snapshot||lastGroups!=groups){
            lastLists=app.lists;lastLive=live;lastSnapshot=snapshot;lastGroups=groups;
            desktop.clear();
            if(live!=null)live.appendLists(desktop);
            if(linked.live()&&linked.lists!=null){
                desktop.removeIf(g->g.kind.equals("playlist"));
                desktop.addAll(linked.lists);
            }
            if(snapshot!=null&&(live==null||!live.playlistSync)){
                Set<String> names=new HashSet<>();
                for(DesktopList item:desktop)names.add(item.name);
                for(int i=0;i<snapshot.names.size();i++){
                    String name=snapshot.names.get(i);
                    if(live!=null&&live.hasPlaylists()||!names.add(name)||name.equals("osu!wave · PC")||name.equals("♥"))continue;
                    desktop.add(new DesktopList(name,name.startsWith("osu! · ")?"collection":"playlist",snapshot.lists.get(i),null));
                }
            }
            if(detail!=null){
                DesktopList match=null;
                for(DesktopList row:desktop)if(detail.remoteKey.isEmpty()?row.key.equals(detail.key):row.remoteKey.equals(detail.remoteKey)){match=row;break;}
                if(match!=detail&&(match==null||!sameMembers(match,detail))){
                    int position=tracks.getFirstVisiblePosition(),top=tracks.getChildCount()>0?tracks.getChildAt(0).getTop():0;
                    hideDetail();
                    if(match!=null){showDetail(match);tracks.setSelectionFromTop(position,top);}
                }
            }
            tab(pc);
        }
        if(adapter!=null)adapter.notifyDataSetChanged();
        transferProgress();
    }
    private boolean sameMembers(DesktopList a,DesktopList b){
        return a.members==null?a.songs==b.songs:a.members==b.members;
    }
    private void hideDetail(){
        detail=null;
        root.removeView(tracks);tracks=null;adapter=null;save=download=null;clock=null;
        heading.setVisibility(View.VISIBLE);quick.setVisibility(View.VISIBLE);
        tab(pc);
    }
    @Override public void onBackPressed(){if(detail!=null)hideDetail();else dismiss();}
    void transferProgress(){
        if(detail==null)return;
        boolean active=app.busy&&detail.key.equals(app.transferKey)&&app.transferCount>0;
        clock.setVisibility(active?View.VISIBLE:View.GONE);
        if(active)clock.setProgress(app.transferDone/(float)(100*app.transferCount));
        boolean copied=app.copied(detail.key);
        if(save.isSelected()!=copied){
            save.setSelected(copied);
            save.setImageResource(copied?R.drawable.glyph_check:R.drawable.glyph_playlists);
            save.setColorFilter(copied?PINK:WHITE);
        }
        save.setEnabled(!app.busy&&!copied);
        download.setEnabled(!app.busy);
        download.setAlpha(app.busy?.48f:1f);
    }
    private void downloadList(){
        DesktopList item=detail;
        if(item==null||app.busy)return;
        if(item.members!=null){
            WaveConnect live=app.connectedPC;
            if(live==null||!live.current(item.members)&&!linked.current(item)){h.toast(t(R.string.pc_offline));syncLists();return;}
            live.download(item.members,item.key,linked.current(item));
            return;
        }
        RestorePC.Catalog snapshot=h.pcSnapshot();
        if(snapshot==null){h.toast(t(R.string.pc_offline));return;}
        Runnable start=()->{
            if(snapshot!=h.pcSnapshot()||item!=detail||app.busy)return;
            List<RestorePC.Song> batch=new ArrayList<>();
            for(Track song:item.songs){
                RestorePC.Song ref=snapshot.find(song);
                if(ref!=null&&app.index.recording(song)==null)batch.add(ref);
            }
            if(batch.isEmpty()){h.toast("✓");return;}
            app.transferKey=item.key;app.transferCount=batch.size();app.transferDone=0;
            app.restoreSongs(snapshot.ticket,batch,app.selected);
        };
        if(app.allowedMirrors()==0)h.chooseMirrors(start);else start.run();
    }
    private void showDetail(DesktopList item){
        detail=item;
        for(View v:new View[]{heading,quick,create,placeholder,grid})v.setVisibility(View.GONE);
        LinearLayout wrap=line(h,true);
        LinearLayout back=WaveUI.header(h,this,t(R.string.playlists));
        back.getChildAt(0).setOnClickListener(v->hideDetail());
        if(linked.current(item)){
            back.addView(WaveUI.icon(h,R.drawable.glyph_playlists,21,PINK,label("Edit tracks","Изменить треки"),()->linked.edit(item)),dp(h,46),dp(h,46));
            back.addView(WaveUI.icon(h,R.drawable.glyph_dots,21,WHITE,t(R.string.edit_list),()->linked.menu(item)),dp(h,46),dp(h,46));
        }
        wrap.addView(back,-1,-2);
        LinearLayout hero=line(h,false);
        hero.setGravity(Gravity.CENTER_VERTICAL);
        hero.setPadding(0,dp(h,8),0,dp(h,18));
        int size=dp(h,Math.min(186,Math.max(108,h.getResources().getConfiguration().screenWidthDp/3)));
        FrameLayout art=cover(-2L-desktop.indexOf(item),size,item.songs);
        clock=new ProgressClock(h);art.addView(clock,-1,-1);
        if(linked.current(item))art.setOnClickListener(v->{linked.picking=item;h.pickArtwork(-2);});
        hero.addView(art,size,size);
        LinearLayout side=line(h,true);side.setPadding(dp(h,15),0,0,0);
        TextView title=text(h,item.name,19,WHITE);
        title.setTypeface(face(h,true));title.setSingleLine(false);title.setMaxLines(3);
        title.setEllipsize(android.text.TextUtils.TruncateAt.END);
        side.addView(title,-1,-2);
        TextView count=text(h,quantity(item.songs.size()),13,MUTED);
        count.setPadding(0,dp(h,5),0,dp(h,8));side.addView(count,-1,-2);
        LinearLayout actions=line(h,false);
        download=WaveUI.icon(h,R.drawable.glyph_import,22,PINK,t(R.string.pc_saveone),this::downloadList);
        save=WaveUI.icon(h,R.drawable.glyph_playlists,22,WHITE,label("Save playlist on device","Сохранить плейлист на устройстве"),
            ()->app.copyPlaylist(item.key,item.name,item.songs));
        for(ImageButton b:new ImageButton[]{download,save}){
            GradientDrawable edge=bg(h,0x0bffffff,12);edge.setStroke(dp(h,1),0x24ffffff);b.setBackground(edge);
            LinearLayout.LayoutParams lp=new LinearLayout.LayoutParams(dp(h,46),dp(h,44));
            lp.rightMargin=dp(h,8);actions.addView(b,lp);
        }
        side.addView(actions,-1,-2);hero.addView(side,stretch());wrap.addView(hero,-1,-2);
        tracks=new ListView(h);tracks.setDivider(null);
        if(linked.current(item)){
            TextView edit=h.button(label("Add or remove tracks","Добавить или убрать треки"),()->linked.edit(item));
            WaveUI.select(edit,true,11);wrap.addView(edit,-1,dp(h,46));
        }
        tracks.addHeaderView(wrap,null,false);adapter=h.new Rows(item.songs);tracks.setAdapter(adapter);
        tracks.setOnItemClickListener((v,row,i,id)->h.play(item.songs,i-1));
        root.addView(tracks,root.getChildCount()-1,new LinearLayout.LayoutParams(-1,0,1));
        transferProgress();
    }
    private static final class ProgressClock extends View {
        private final android.graphics.Paint ink=new android.graphics.Paint(android.graphics.Paint.ANTI_ALIAS_FLAG);
        private float fraction;
        ProgressClock(Home home){super(home);ink.setStrokeCap(android.graphics.Paint.Cap.ROUND);}
        void setProgress(float part){
            fraction=Math.min(1,Math.max(0,part));
            setContentDescription(Math.round(fraction*100)+"%");
            invalidate();
        }
        @Override protected void onDraw(android.graphics.Canvas c){
            float x=getWidth()*.5f,y=getHeight()*.5f,r=x*.45f;
            c.drawColor(0x88000000);ink.setStyle(android.graphics.Paint.Style.STROKE);
            ink.setStrokeWidth(r*.16f);ink.setColor(0x55ffffff);c.drawCircle(x,y,r,ink);
            ink.setColor(PINK);c.drawArc(x-r,y-r,x+r,y+r,-90,360*fraction,false,ink);
            ink.setStyle(android.graphics.Paint.Style.FILL);ink.setColor(WHITE);
            ink.setTextAlign(android.graphics.Paint.Align.CENTER);ink.setTextSize(r*.58f);
            c.drawText(Math.round(fraction*100)+"%",x,y-(ink.ascent()+ink.descent())/2,ink);
        }
    }
    private void edit(long id){
        if(!app.artwork(id).exists()){h.pickArtwork(id);return;}
        WaveUI.options(h,app.listName(id),Arrays.asList(t(R.string.pick_cover),t(R.string.track_covers)),
            i->{if(i==0)h.pickArtwork(id);else app.artwork(id,null,this::reload);},0,-1,new int[]{R.drawable.glyph_palette,R.drawable.glyph_collections});
    }
    static void rename(Home h,String title,java.util.function.Consumer<String> save){
        Dialog d=ProfilePage.notice(h,labelForRename(),title);
        LinearLayout root=d.findViewById(android.R.id.content).findViewWithTag("notice");
        EditText name=new EditText(h);name.setSingleLine();WaveUI.search(h,name);name.setText(title);name.selectAll();
        name.setCompoundDrawables(null,null,null,null);root.addView(name,-1,dp(h,48));
        ProfilePage.section(h,root,h.button(t(R.string.done),()->{
            String value=name.getText().toString().trim();if(value.isEmpty()||value.length()>54){name.setError(t(R.string.name));return;}
            d.dismiss();if(!value.equals(title))save.accept(value);
        }));
    }
    static String labelForRename(){return TrackOptions.lang("Rename playlist","Переименовать плейлист");}
    void reload(){
        int pos=grid.getFirstVisiblePosition();
        grid.setAdapter(grid.getAdapter());
        grid.setSelection(pos);
    }
    private View tile(long id,int size){
        LinearLayout card=line(h,true);card.setTag(id);
        int position=(int)(-2-id);
        boolean cloud=id<=-2;
        List<Track> songs=cloud?desktop.get(position).songs:app.previews.getOrDefault(id,Collections.emptyList());
        FrameLayout cover=cover(id,size,songs);
        card.addView(cover,size,size);
        LinearLayout info=line(h,false);boolean wide=h.tablet!=null;info.setPadding(0,dp(h,wide?10:7),0,0);
        TextView title=text(h,cloud?desktop.get(position).name:app.listName(id),wide?19:15,WHITE);title.setTypeface(face(h,true));
        TextView count=text(h,quantity(cloud?songs.size():app.lengths.getOrDefault(id,0)),wide?15:13,MUTED);
        LinearLayout text=line(h,true);text.addView(title,-1,-2);text.addView(count,-1,-2);
        info.addView(text,stretch());
        if(cloud&&!choosing&&app.connectedPC!=null&&(linked.current(desktop.get(position))||app.connectedPC.editable(desktop.get(position)))){
            DesktopList target=desktop.get(position);
            WaveConnect client=app.connectedPC;
            Runnable change=()->{if(linked.current(target))linked.menu(target);else rename(h,target.name,name->client.rename(target,name));};
            info.addView(WaveUI.icon(h,R.drawable.glyph_dots,20,WHITE,labelForRename(),change),dp(h,44),dp(h,46));
            card.setOnLongClickListener(v->{change.run();return true;});
        }
        if(!cloud&&!choosing){
            ImageButton palette=WaveUI.icon(h,R.drawable.glyph_dots,24,WHITE,t(R.string.pc_more)+" · "+app.listName(id),()->{
                ArrayList<String> actions=new ArrayList<>(Arrays.asList(t(R.string.pick_cover),labelForRename()));
                if(id>0&&id==app.selected)actions.add(t(R.string.delete_action));
                WaveUI.choices(h,app.listName(id),actions,i->{
                    if(i==0)edit(id);
                    else if(i==1)rename(h,app.listName(id),value->app.renamePlaylist(id,value));
                    else WaveUI.choices(h,app.listName(id)+" · "+t(R.string.music_stays),
                        Arrays.asList(t(R.string.delete_action),t(R.string.cancel)),n->{
                            if(n==0&&id==app.selected&&app.phoneList(id)){dismiss();app.deleteList();}
                        });
                });
            });
            palette.setBackground(null);
            info.addView(palette,dp(h,42),dp(h,46));
            card.setOnLongClickListener(v->{rename(h,app.listName(id),value->app.renamePlaylist(id,value));return true;});
        }
        card.addView(info,-1,-2);card.setOnClickListener(v->select(id));
        return card;
    }
    private FrameLayout cover(long id,int size,List<Track> songs){
        boolean cloud=id<=-2;
        FrameLayout cover=new FrameLayout(h);
        GradientDrawable surface=bg(h,0xff29262f,WaveUI.RADIUS);
        cover.setBackground(surface);cover.setClipToOutline(true);
        String remoteArt=cloud?desktop.get((int)(-2-id)).art:"";
        boolean custom=!remoteArt.isEmpty()||!cloud&&app.artwork(id).isFile();
        int cells=custom||songs.size()<2?1:4;
        for(int i=0;i<cells;i++){
            FrameLayout box=new FrameLayout(h);
            ImageView empty=new ImageView(h);
            empty.setImageResource(R.drawable.glyph_playlists);empty.setColorFilter(0x66ffffff);
            box.addView(empty,new FrameLayout.LayoutParams(dp(h,24),dp(h,24),Gravity.CENTER));
            ImageView art=new ImageView(h);art.setScaleType(ImageView.ScaleType.CENTER_CROP);
            box.addView(art,-1,-1);
            if(!remoteArt.isEmpty()&&app.connectedPC!=null)MapArt.playlist(art,app.connectedPC.live(),remoteArt);
            else if(custom)MapArt.custom(art,app.artwork(id));
            else if(!songs.isEmpty()){
                Track ref=songs.get(i%songs.size()),match=app.playable(ref);
                MapArt.bind(art,match==null?ref:match);
            }
            int side=cells==1?size:(size+1)/2;
            FrameLayout.LayoutParams lp=new FrameLayout.LayoutParams(side,side);
            lp.leftMargin=(i%2)*side;lp.topMargin=(i/2)*side;
            cover.addView(box,lp);
        }
        return cover;
    }
}
