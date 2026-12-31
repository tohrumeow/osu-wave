package com.tohrumeow.osuwave.preview;

import android.app.*;
import android.graphics.*;
import android.view.*;
import android.widget.*;
import java.util.*;
import java.io.*;
import org.json.*;
import static com.tohrumeow.osuwave.preview.Home.*;
import static com.tohrumeow.osuwave.preview.TrackOptions.lang;
import static com.tohrumeow.osuwave.preview.Words.t;

/** Owned by the playlist page. Only the small playlist index is polled while it is visible. */
final class LinkedPlaylists {
    final PlaylistGrid page;
    final Library app;
    final Home h;
    private WaveConnect pc;
    private ConnectLink session;
    private int cursor,version;
    private boolean reading,writing;
    private final android.os.Handler ui=new android.os.Handler(android.os.Looper.getMainLooper());
    private final Runnable watch=this::poll;
    List<PlaylistGrid.DesktopList> lists;
    PlaylistGrid.DesktopList picking;
    LinkedPlaylists(PlaylistGrid page,Home h,Library app){this.page=page;this.h=h;this.app=app;}
    void stop(){ui.removeCallbacks(watch);}
    void show(){
        stop();ui.post(watch);
    }
    boolean live(){
        return session!=null&&!session.closed&&pc==app.connectedPC&&pc.live()==session&&version==pc.catalogVersion();
    }
    private void poll(){
        if(!page.isShowing())return;
        if(!app.visible){ui.postDelayed(watch,1200);return;}
        WaveConnect source=app.connectedPC;
        if(source==null||!source.playlistSync||source.live()==null){ui.postDelayed(watch,1600);return;}
        if(!live()){
            pc=source;session=source.live();version=source.catalogVersion();cursor=0;lists=null;
        }
        if(reading||writing)return;
        reading=true;
        ConnectLink client=session;
        int previous=cursor;
        new Thread(()->{
            JSONObject response=null;
            try{response=new JSONObject(new String(client.read("/playlists/"+previous,4*1024*1024),"UTF-8"));}
            catch(Exception ignored){}
            JSONObject data=response;
            ui.post(()->{
                reading=false;
                if(page.isShowing()&&live()&&session==client&&data!=null&&!writing){
                    if(data.optInt("version")!=version)pc.checkVersion();
                    else if(data.has("groups"))try{
                        JSONArray groups=data.getJSONArray("groups");
                        ArrayList<PlaylistGrid.DesktopList> next=new ArrayList<>();
                        if(groups.length()>3000)throw new IOException();
                        Map<String,PlaylistGrid.DesktopList> byTag=new HashMap<>();
                        if(lists!=null)for(PlaylistGrid.DesktopList old:lists)byTag.put(old.tag,old);
                        for(int i=0;i<groups.length();i++){
                            JSONObject g=groups.getJSONObject(i);
                            PlaylistGrid.DesktopList same=byTag.get(g.getString("tag"));
                            if(same!=null){next.add(same);continue;}
                            JSONArray ids=g.getJSONArray("ids");
                            if(ids.length()>50000)throw new IOException();
                            ArrayList<WaveConnect.Item> entries=new ArrayList<>(ids.length());
                            for(int j=0;j<ids.length();j++){
                                WaveConnect.Item song=pc.item(ids.getInt(j));
                                if(song==null)throw new IOException();
                                entries.add(song);
                            }
                            List<Maps.Track> tracks=new AbstractList<Maps.Track>(){
                                public Maps.Track get(int at){return entries.get(at).stream;}
                                public int size(){return entries.size();}
                            };
                            PlaylistGrid.DesktopList row=new PlaylistGrid.DesktopList(g.getString("name"),"playlist",tracks,entries);
                            row.remoteKey=g.getString("key");row.tag=g.getString("tag");row.art=g.optString("art","");
                            next.add(row);
                        }
                        cursor=data.getInt("cursor");lists=next;page.syncLists();
                    }catch(Exception invalid){cursor=0;}
                }
                stop();
                if(page.isShowing())ui.postDelayed(watch,data==null?2500:850);
            });
        },"playlist-watch").start();
    }
    boolean current(PlaylistGrid.DesktopList row){return live()&&lists!=null&&lists.contains(row);}
    interface Payload {void fill(JSONObject data)throws Exception;}
    void send(PlaylistGrid.DesktopList row,String op,Payload fill){
        if(writing){h.toast(t(R.string.loading));return;}
        if(!current(row)){h.toast(lang("Playlist changed. Open it again.","Плейлист изменился. Открой его снова."));show();return;}
        ConnectLink client=session;
        int base=version;
        writing=true;
        new Thread(()->{
            boolean ok=false;
            try{
                JSONObject change=new JSONObject().put("version",base).put("key",row.remoteKey).put("tag",row.tag).put("op",op);
                fill.fill(change);
                byte[] bytes=change.toString().getBytes("UTF-8");
                if(bytes.length<=524288)ok="saved".equals(client.upload("/device/playlist-edit",new ByteArrayInputStream(bytes),bytes.length));
            }catch(Exception ignored){}
            boolean saved=ok;
            ui.post(()->{
                writing=false;
                if(app.home==h&&client==session)h.toast(saved?lang("Saved on PC","Сохранено на ПК"):
                    lang("Not saved. Check the latest playlist and connection.","Не сохранено. Проверь плейлист и подключение к ПК."));
                show();
            });
        },"playlist-edit").start();
    }
    void cover(PlaylistGrid.DesktopList row,android.net.Uri uri){
        send(row,"cover",json->{
            if(uri==null){json.put("jpeg","");return;}
            BitmapFactory.Options opt=new BitmapFactory.Options();opt.inJustDecodeBounds=true;
            try(InputStream in=h.getContentResolver().openInputStream(uri)){BitmapFactory.decodeStream(in,null,opt);}
            if(opt.outWidth<1||opt.outHeight<1)throw new IOException();
            opt.inJustDecodeBounds=false;opt.inSampleSize=1;
            while(Math.max(opt.outWidth,opt.outHeight)/opt.inSampleSize>1536)opt.inSampleSize*=2;
            Bitmap source;
            try(InputStream in=h.getContentResolver().openInputStream(uri)){source=BitmapFactory.decodeStream(in,null,opt);}
            if(source==null)throw new IOException();
            Bitmap square=android.media.ThumbnailUtils.extractThumbnail(source,512,512,android.media.ThumbnailUtils.OPTIONS_RECYCLE_INPUT);
            ByteArrayOutputStream out=new ByteArrayOutputStream();
            if(!square.compress(Bitmap.CompressFormat.JPEG,88,out))throw new IOException();
            square.recycle();
            json.put("jpeg",android.util.Base64.encodeToString(out.toByteArray(),android.util.Base64.NO_WRAP));
        });
    }
    void menu(PlaylistGrid.DesktopList row){
        List<String> options=new ArrayList<>(Arrays.asList(lang("Edit tracks","Изменить треки"),PlaylistGrid.labelForRename(),t(R.string.pick_cover)));
        if(!row.art.isEmpty())options.add(t(R.string.track_covers));
        WaveUI.options(h,row.name,options,i->{
            if(i==0)edit(row);
            else if(i==1)PlaylistGrid.rename(h,row.name,value->send(row,"rename",j->j.put("to",value)));
            else if(i==2){picking=row;h.pickArtwork(-2);}
            else cover(row,null);
        },0,-1,new int[]{R.drawable.glyph_playlists,R.drawable.glyph_dots,R.drawable.glyph_palette,R.drawable.glyph_collections});
    }
    void edit(PlaylistGrid.DesktopList row){
        if(!current(row))return;
        Dialog d=new Dialog(h,android.R.style.Theme_Material_NoActionBar);
        LinearLayout box=line(h,true);box.setBackground(h.design.surface());WaveUI.insets(h,box,0,18,8);
        box.addView(WaveUI.header(h,d,row.name),-1,-2);
        EditText search=new EditText(h);search.setSingleLine(true);search.setHint(t(R.string.search));
        List<WaveConnect.Item> library=new ArrayList<>(pc.libraryItems()),filtered=new ArrayList<>();
        Set<Integer> original=new LinkedHashSet<>(),selected=new LinkedHashSet<>();
        for(WaveConnect.Item song:row.members)original.add(song.id);
        selected.addAll(original);
        ListView list=new ListView(h);list.setDivider(null);
        TextView save=h.button(t(R.string.done),null);
        BaseAdapter adapter=new BaseAdapter(){
            public int getCount(){return filtered.size();}
            public WaveConnect.Item getItem(int i){return filtered.get(i);}
            public long getItemId(int i){return getItem(i).id;}
            public View getView(int i,View old,ViewGroup parent){
                boolean on=selected.contains(getItem(i).id);
                return TrackList.row(h,old,getItem(i).stream,on?"✓":"＋",on);
            }
        };
        Runnable filter=()->{
            String q=search.getText().toString().trim().toLowerCase(Locale.ROOT);
            filtered.clear();
            for(WaveConnect.Item song:library)if(q.isEmpty()||song.label.toLowerCase(Locale.ROOT).contains(q))filtered.add(song);
            adapter.notifyDataSetChanged();
        };
        WaveUI.search(h,search);
        search.addTextChangedListener(new android.text.TextWatcher(){
            public void beforeTextChanged(CharSequence s,int start,int count,int after){}
            public void onTextChanged(CharSequence s,int start,int before,int count){}
            public void afterTextChanged(android.text.Editable s){list.removeCallbacks(filter);list.postDelayed(filter,90);}
        });
        box.addView(search,-1,dp(h,46));
        list.setAdapter(adapter);filter.run();
        Runnable count=()->{
            boolean changed=!original.equals(selected);save.setEnabled(changed);WaveUI.select(save,changed,11);
            save.setText(lang("Save on PC","Сохранить на ПК")+"  ·  "+selected.size());
        };
        list.setOnItemClickListener((a,b,i,id)->{
            int key=filtered.get(i).id;
            if(!selected.add(key))selected.remove(key);
            adapter.notifyDataSetChanged();count.run();
        });
        count.run();save.setOnClickListener(v->{
            Set<Integer> add=new LinkedHashSet<>(selected),remove=new LinkedHashSet<>(original);
            add.removeAll(original);remove.removeAll(selected);
            if(!current(row)){h.toast(lang("Playlist changed. Review it again.","Плейлист изменился. Проверь его снова."));d.dismiss();return;}
            send(row,"tracks",json->json.put("add",new JSONArray(add)).put("remove",new JSONArray(remove)));
            d.dismiss();
        });
        box.addView(list,new LinearLayout.LayoutParams(-1,0,1));box.addView(save,-1,dp(h,50));
        d.setContentView(box);d.show();
    }
}
