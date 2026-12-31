package com.tohrumeow.osuwave.preview;

import android.app.Dialog;
import android.view.*;
import android.widget.*;
import android.graphics.*;
import java.util.*;
import static com.tohrumeow.osuwave.preview.Home.*;
import static com.tohrumeow.osuwave.preview.TrackOptions.lang;
import static com.tohrumeow.osuwave.preview.Words.t;

final class PlaylistEditor extends Dialog {
    private android.net.Uri artwork;
    private final ImageView cover;
    private final Home h;
    void image(android.net.Uri uri){
        artwork=uri;
        android.util.Size size=new android.util.Size(dp(h,120),dp(h,120));
        new Thread(()->{
            try{
                Bitmap bitmap;
                try(java.io.InputStream input=h.getContentResolver().openInputStream(uri)){
                    BitmapFactory.Options opts=new BitmapFactory.Options();opts.inJustDecodeBounds=true;
                    BitmapFactory.decodeStream(input,null,opts);
                    opts.inJustDecodeBounds=false;opts.inSampleSize=1;
                    while(Math.max(opts.outWidth,opts.outHeight)/opts.inSampleSize>size.getWidth()*2)opts.inSampleSize*=2;
                    try(java.io.InputStream thumb=h.getContentResolver().openInputStream(uri)){
                        bitmap=BitmapFactory.decodeStream(thumb,null,opts);
                    }
                }
                h.runOnUiThread(()->{if(isShowing()&&uri.equals(artwork))cover.setImageBitmap(bitmap);});
            }catch(Exception e){h.runOnUiThread(()->{if(isShowing())h.toast(t(R.string.load_error));});}
        },"playlist-art").start();
    }
    PlaylistEditor(Home home,Library app,Maps.Track initial,Runnable reset){
        super(home,android.R.style.Theme_Material_NoActionBar);h=home;
        LinearLayout box=line(h,true);box.setBackground(h.design.surface());WaveUI.insets(h,box,0,18,8);
        box.setTag("playlistEditor");box.addView(WaveUI.header(h,this,t(R.string.new_list)),-1,-2);
        LinearLayout hero=line(h,false);
        cover=new ImageView(h);cover.setImageResource(R.drawable.glyph_playlists);cover.setScaleType(ImageView.ScaleType.CENTER_CROP);
        WaveUI.rounded(cover,WaveUI.choice(h,false,12));cover.setContentDescription(t(R.string.pick_cover));
        hero.addView(cover,dp(h,92),dp(h,92));hero.addView(new Space(h),dp(h,12),1);
        LinearLayout fields=line(h,true);EditText name=new EditText(h);name.setTag("playlistName");
        name.setSingleLine();name.setHint(t(R.string.name));name.setFilters(new android.text.InputFilter[]{new android.text.InputFilter.LengthFilter(54)});
        WaveUI.search(h,name);name.setCompoundDrawables(null,null,null,null);fields.addView(name,-1,dp(h,46));
        TextView pick=h.button(t(R.string.pick_cover),()->h.pickArtwork(-1));pick.setPadding(dp(h,10),0,dp(h,10),0);pick.setTextColor(PINK);
        fields.addView(pick,-1,dp(h,44));cover.setOnClickListener(v->pick.performClick());
        hero.addView(fields,stretch());box.addView(hero,-1,-2);
        EditText search=new EditText(h);search.setSingleLine();search.setHint(t(R.string.search));
        WaveUI.search(h,search);search.setMinHeight(dp(h,44));ProfilePage.section(h,box,search);
        LinkedHashSet<Maps.Track> selected=new LinkedHashSet<>();
        if(initial!=null)selected.add(initial);
        ArrayList<Maps.Track> songs=new ArrayList<>();
        ListView list=new ListView(h);list.setDivider(null);
        TextView save=h.button("",null);save.setTag("playlistSave");WaveUI.select(save,true,12);
        Runnable update=()->{
            save.setText(lang("Create playlist","Создать плейлист")+"  ·  "+selected.size());
            if(artwork==null){
                if(selected.isEmpty())cover.setImageResource(R.drawable.glyph_playlists);
                else MapArt.bind(cover,selected.iterator().next());
            }
        };
        BaseAdapter adapter=new BaseAdapter(){
            public int getCount(){return songs.size();}
            public Maps.Track getItem(int i){return songs.get(i);}
            public long getItemId(int i){return i;}
            public View getView(int i,View old,ViewGroup parent){
                boolean on=selected.contains(getItem(i));return TrackList.row(h,old,getItem(i),on?"✓":"＋",on);
            }
        };
        Runnable filter=()->{
            String q=search.getText().toString().toLowerCase(Locale.ROOT).trim();songs.clear();
            for(Maps.Track song:app.tracks.values())if(!song.remote&&song.file!=null&&
                (q.isEmpty()||song.title.toLowerCase(Locale.ROOT).contains(q)||song.artist.toLowerCase(Locale.ROOT).contains(q)))songs.add(song);
            adapter.notifyDataSetChanged();
        };
        search.addTextChangedListener(new android.text.TextWatcher(){
            public void beforeTextChanged(CharSequence s,int start,int count,int after){}
            public void onTextChanged(CharSequence s,int start,int before,int count){}
            public void afterTextChanged(android.text.Editable s){list.removeCallbacks(filter);list.postDelayed(filter,100);}
        });
        list.setAdapter(adapter);filter.run();update.run();
        list.setOnItemClickListener((a,b,i,id)->{
            if(!selected.add(songs.get(i)))selected.remove(songs.get(i));
            adapter.notifyDataSetChanged();update.run();
        });
        box.addView(list,new LinearLayout.LayoutParams(-1,0,1));box.addView(save,-1,dp(h,50));
        save.setOnClickListener(v->{
            String value=name.getText().toString().trim();
            if(value.isEmpty()){name.setError(t(R.string.name));name.requestFocus();return;}
            if(app.busy){h.toast(t(R.string.loading));return;}
            dismiss();reset.run();app.createPlaylist(value,new ArrayList<>(selected),artwork);
        });
        setContentView(box);getWindow().setSoftInputMode(WindowManager.LayoutParams.SOFT_INPUT_ADJUST_RESIZE|WindowManager.LayoutParams.SOFT_INPUT_STATE_HIDDEN);
    }
}
