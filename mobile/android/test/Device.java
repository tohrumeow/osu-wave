package com.tohrumeow.osuwave.preview;

import android.app.*;
import android.content.*;
import android.os.*;
import java.util.function.BooleanSupplier;
import java.io.*;
import java.nio.*;
import java.util.zip.*;

// Compiled into the disposable instrumentation APK only.
public final class Device extends Instrumentation {
    private final String[] titles = {"Snow", "Midnight Loop", "星の海", "Northern Lights", "Cold Rain", "Afterglow", "Spring"};
    private final String[] artists = {"Wave", "Luma", "Aoi", "Signal", "Iris", "July", "Wave"};
    private void expandOverlay(Library app){
        runOnMainSync(()->{
            if(app.player.overlay.findViewWithTag("next")==null)
                app.player.overlay.findViewWithTag("grip").performClick();
            if(app.player.overlay.findViewWithTag("next")==null)throw new AssertionError("Overlay did not expand");
        });
    }
    private void captureSettings(Dialog dialog,String name)throws IOException{
        captureWindow(dialog.getWindow(),name);
    }
    private void captureWindow(android.view.Window window,String name)throws IOException{captureBoth(window,null,name);}
    private void captureBoth(android.view.Window window,Dialog panel,String name)throws IOException{
        waitForIdleSync();
        SystemClock.sleep(500);
        android.graphics.Bitmap[] image=new android.graphics.Bitmap[1];
        runOnMainSync(()->{
            android.view.View v=window.getDecorView();
            image[0]=android.graphics.Bitmap.createBitmap(v.getWidth(),v.getHeight(),android.graphics.Bitmap.Config.ARGB_8888);
            android.graphics.Canvas c=new android.graphics.Canvas(image[0]);
            v.draw(c);
            if(panel!=null){
                android.view.View side=panel.getWindow().getDecorView();
                c.translate(v.getWidth()-side.getWidth(),0);side.draw(c);
            }
        });
        try(FileOutputStream file=new FileOutputStream(new File(getTargetContext().getExternalFilesDir(null),name+".jpg"))){
            image[0].compress(android.graphics.Bitmap.CompressFormat.JPEG,96,file);
        }finally{image[0].recycle();}
    }
    private int waveHash(Player player){
        android.view.View v=player.overlay.findViewWithTag("island-wave");
        android.graphics.Bitmap b=android.graphics.Bitmap.createBitmap(v.getWidth(),v.getHeight(),android.graphics.Bitmap.Config.ARGB_8888);
        v.draw(new android.graphics.Canvas(b));
        int[] pixels=new int[b.getWidth()*b.getHeight()];
        b.getPixels(pixels,0,b.getWidth(),0,0,b.getWidth(),b.getHeight());
        b.recycle();return java.util.Arrays.hashCode(pixels);
    }
    private void capture(String name) throws IOException {
        if(!name.startsWith("visualizer")&&!name.equals("v3-winter")&&!name.equals("v3-mix"))waitForIdleSync();
        SystemClock.sleep(850);
        android.graphics.Bitmap image = getUiAutomation().takeScreenshot();
        File file = new File(getTargetContext().getExternalFilesDir(null),name+".jpg");
        try (FileOutputStream stream = new FileOutputStream(file)) {
            if (!image.compress(android.graphics.Bitmap.CompressFormat.JPEG,96,stream)) throw new IOException(name);
        } finally { image.recycle(); }
    }

    private void checkVisuals(Library app,SharedPreferences prefs)throws Exception{
        Home h=app.home;
        Spectrum.Analyzer meter=new Spectrum.Analyzer();
        float quiet=0,loud=0;
        int low=0,high=0;
        for(int pass=0;pass<3;pass++){
            for(int i=0;i<4096;i++)meter.add(Math.sin(2*Math.PI*i*(pass==2?120:6)/1024)*(pass==0?.003:.75));
            float[] bins=meter.analyze(44100);
            int k=0;
            for(int j=1;j<bins.length;j++)if(bins[j]>bins[k])k=j;
            if(pass==0)quiet=bins[k];else if(pass==1){loud=bins[k];low=k;}else high=k;
        }
        if(!(Spectrum.smooth(0,0,1,32)<Spectrum.smooth(95,0,1,32)
                &&Spectrum.smooth(0,1,0,32)>Spectrum.smooth(95,1,0,32)))
            throw new AssertionError("Bass response should be more gradual");
        if(loud<quiet*2||high<=low+35)throw new AssertionError("Amplitude or frequency mismatch");
        runOnMainSync(()->{
            android.view.View v=h.getWindow().getDecorView();
            v.findViewWithTag("filter-2").performClick();
        });
        until("downloaded",()->h.getWindow().getDecorView().findViewWithTag("filter-2").isSelected()&&h.firstPlayable()!=null);
        runOnMainSync(h::playFirst);
        until("playback",()->app.player!=null&&app.player.ready&&app.player.position()>100);
        capture("downloaded");
        runOnMainSync(()->{
            for(int i=0;i<6;i++){
                android.widget.TextView tab=h.getWindow().getDecorView().findViewWithTag("filter-"+i);
                if(tab.getLayout()!=null&&tab.getLayout().getEllipsisCount(0)!=0)
                    throw new AssertionError("Truncated library filter "+tab.getText());
            }
        });
        Dialog[] rate=new Dialog[1];
        runOnMainSync(()->{
            Player p=app.player;
            rate[0]=h.sleeve.speedSheet(p);
            android.view.View v=rate[0].getWindow().getDecorView();
            v.findViewWithTag("Nightcore").performClick();
            if(p.preserve||p.speed!=1.5f)throw new AssertionError("Nightcore");
            v.findViewWithTag("Daycore").performClick();
            if(p.preserve||p.speed!=.75f)throw new AssertionError("Daycore");
            v.findViewWithTag("Half Time").performClick();
            ((android.widget.SeekBar)v.findViewWithTag("rateSlider")).setProgress(80);
            if(!p.preserve||p.speed!=1.05f)throw new AssertionError("1.05 playback");
        });
        capture("speed");
        runOnMainSync(()->{rate[0].dismiss();app.player.rate(1);});
        runOnMainSync(()->h.appearance.show());
        capture("themes");
        runOnMainSync(()->h.appearance.dialog.dismiss());
        if(h.tablet!=null){
            runOnMainSync(h.tablet::expand);
            capture("cover");
            SystemClock.sleep(3400);
            capture("cover-idle");
            runOnMainSync(()->{
                android.view.View v=h.tablet.full.getWindow().getDecorView().findViewWithTag("spectrumMode");
                if(v.isShown())throw new AssertionError("Cover transport did not fade");
            });
            runOnMainSync(()->h.tablet.full.getWindow().getDecorView().findViewWithTag("spectrumMode").performClick());
            capture("visualizer");
            SystemClock.sleep(3300);
            capture("visualizer-idle");
            runOnMainSync(()->{
                android.view.View mode=h.tablet.full.getWindow().getDecorView().findViewWithTag("spectrumMode");
                if(mode.isShown())throw new AssertionError("Transport did not fade");
                long t=SystemClock.uptimeMillis();
                for(int a:new int[]{0,1}){
                    android.view.MotionEvent touch=android.view.MotionEvent.obtain(t,t,a,120,100,0);
                    h.tablet.full.dispatchTouchEvent(touch);
                    touch.recycle();
                }
                if(!mode.isShown())throw new AssertionError("Tap did not wake transport");
            });
            runOnMainSync(()->h.tablet.full.dismiss());
            for(int style=0;style<3;style++){
                final int choice=style;
                runOnMainSync(()->{
                    prefs.edit().putBoolean("desktopStyle",false).putBoolean("vinylStyle",true).apply();
                    h.appearance.show();
                    h.appearance.dialog.getWindow().getDecorView().findViewWithTag("variant-"+choice).performClick();
                });
                capture("vinyl-"+style);
            }
            File art=new File(h.getCacheDir(),"personal.jpg");
            try(InputStream image=h.getAssets().open("art.jpg");OutputStream output=new FileOutputStream(art)){Maps.copy(image,output,Maps.MB);}
            runOnMainSync(()->{
                prefs.edit().putBoolean("vinylStyle",false).apply();
                h.appearance.custom(android.net.Uri.fromFile(art));
            });
            until("wallpaper",()->h.appearance.loaded()&&h.appearance.editor!=null);
            runOnMainSync(()->{
                h.appearance.editor.dismiss();
                if(h.tablet.getBackground()!=null)throw new AssertionError("Opaque panel");
            });
            capture("wallpaper");
        }else{
            runOnMainSync(h.sleeve::expand);capture("player");runOnMainSync(()->h.sleeve.dialog.dismiss());
            for(String style:new String[]{"Classic","Vinyl","Desktop"}){
                runOnMainSync(()->{
                    prefs.edit().putBoolean("desktopStyle",style.equals("Desktop")).putBoolean("vinylStyle",style.equals("Vinyl")).apply();
                    h.appearance.resume();h.refresh();
                });
                capture("phone-"+style);
            }
        }
        // Exercise the real join UI with two offline fixture users and the player's next page.
        SharedPreferences login=h.getSharedPreferences("osu-login",0);
        for(int id:new int[]{987654321,987654320}){
            File avatar=new File(h.getCacheDir(),"avatar-"+id+".jpg");
            try(InputStream image=h.getAssets().open("art.jpg");OutputStream output=new FileOutputStream(avatar)){Maps.copy(image,output,Maps.MB);}
        }
        login.edit().putInt("id",987654321).putString("name","Aster").apply();
        runOnMainSync(()->{
            try{
                h.refresh();
                h.getWindow().getDecorView().findViewWithTag("openRoom").performClick();
                Maps.Track track=app.player.track;
                org.json.JSONObject upcoming=app.player.upcoming(0);
                if(upcoming==null||upcoming.getInt("total")!=app.tracks.size()-1)throw new AssertionError("Host page");
                org.json.JSONObject song=new org.json.JSONObject().put("setId",MapArt.set(track)).put("title",track.title).put("artist",track.artist);
                org.json.JSONObject frame=new org.json.JSONObject().put("song",song).put("hash",track.file).put("duration",30)
                    .put("time",1).put("playing",true).put("upcoming",upcoming);
                org.json.JSONObject other=new org.json.JSONObject().put("id",987654320).put("username","Signal");
                h.room.render(new org.json.JSONObject().put("member",other).put("state","live").put("now",frame));
            }catch(Exception e){throw new AssertionError(e);}
        });
        capture("room");runOnMainSync(()->h.room.destroy());
        login.edit().remove("id").remove("name").apply();
    }

    private void checkGraphite(Home h,Library app)throws IOException{
        captureWindow(h.getWindow(),"graphite-library");
        if(outline&&h.tablet!=null){
            runOnMainSync(()->{
                android.view.View v=h.getWindow().getDecorView();
                if(v.findViewWithTag("homeTab3").getWidth()<=0)throw new AssertionError("Profile tab");
                for(String id:new String[]{"snowEffect","stringLights"}){
                    android.view.View b=v.findViewWithTag(id);
                    boolean old=b.isSelected();b.performClick();if(b.isSelected()==old)throw new AssertionError(id);
                }
            });
            captureWindow(h.getWindow(),"winter-tablet");
            runOnMainSync(()->{
                android.view.View v=h.getWindow().getDecorView();
                v.findViewWithTag("snowEffect").performClick();v.findViewWithTag("stringLights").performClick();
            });
        }
        Dialog[] dialogs=new Dialog[2];
        waitForIdleSync();
        runOnMainSync(()->{
            android.view.ViewGroup host=h.getWindow().getDecorView().findViewWithTag("mini-info");
            android.widget.TextView brand=h.getWindow().getDecorView().findViewWithTag("home-brand");
            if(brand==null||!"osu!wave".contentEquals(brand.getText())||
                brand.getPaint().measureText("osu!wave")+brand.getCompoundPaddingLeft()+brand.getCompoundPaddingRight()>brand.getWidth())
                throw new AssertionError("Missing or clipped home logo");
            if(h.tablet==null&&brand.getWidth()>=Home.dp(h,120)&&brand.getTextSize()<Home.dp(h,19))
                throw new AssertionError("Undersized phone logo");
            if(h.tablet!=null){
                if(host!=null)throw new AssertionError("Duplicate tablet transport");
            }else{
                if(host==null||host.getChildCount()!=2||host.getWidth()<=0||
                    !app.player.track.title.contentEquals(((android.widget.TextView)host.getChildAt(0)).getText())||
                    !app.player.track.artist.contentEquals(((android.widget.TextView)host.getChildAt(1)).getText()))
                    throw new AssertionError("Missing mini player title or artist");
            }
            java.util.List<String> titles=new java.util.ArrayList<>();
            java.util.List<Runnable> taps=new java.util.ArrayList<>();
            for(int key:new int[]{R.string.stream_pc,R.string.pc_qr,R.string.cloud_music,R.string.pc_restore,R.string.pc_profile,R.string.pc_discover,R.string.pc_forget}){
                titles.add(Words.t(key));taps.add(()->{});
            }
            dialogs[0]=WaveUI.hub(h,"Wave",1,titles,taps);
        });
        captureSettings(dialogs[0],"graphite-connect");
        runOnMainSync(()->{
            android.widget.ScrollView scroll=(android.widget.ScrollView)((android.view.ViewGroup)dialogs[0].findViewById(android.R.id.content)).getChildAt(0);
            android.view.ViewGroup menu=(android.view.ViewGroup)scroll.getChildAt(0);
            if(menu.getChildAt(0).getTop()>Home.dp(h,8))throw new AssertionError("Connect header is not at top");
            if(scroll.isVerticalScrollBarEnabled()||scroll.canScrollVertically(1))throw new AssertionError("Connect does not fit");
            dialogs[0].dismiss();h.sleeve.expand();
        });
        if(h.tablet==null){
            captureSettings(h.sleeve.dialog,"graphite-player");
            if(outline){
                android.widget.ListView[] choices={null};
                Maps.Track current=app.player.track;
                int set=MapArt.set(current);
                java.util.Set<Integer> originals=new java.util.LinkedHashSet<>(current.ids.get(set));
                File cache=new File(h.getCacheDir(),"osu-meta-"+set);
                boolean online=h.getSharedPreferences("wave",0).getBoolean("onlineArt",true);
                try{
                    org.json.JSONArray variants=new org.json.JSONArray();
                    String[] levels={"Hard","Insane","Expert","Extra"};
                    int[] ids={MapArt.map(current),930001,930002,930003};
                    for(int i=0;i<4;i++){
                        variants.put(new org.json.JSONObject().put("id",ids[i]).put("version",levels[i]).put("difficulty_rating",3.42+i).put("bpm",150));
                        current.add(set,ids[i]);
                    }
                    java.nio.file.Files.write(cache.toPath(),variants.toString().getBytes("UTF-8"));
                }catch(org.json.JSONException impossible){throw new AssertionError(impossible);}
                h.getSharedPreferences("wave",0).edit().putBoolean("onlineArt",true).apply();
                runOnMainSync(()->{
                    if(app.player.playing)app.player.toggle();
                    choices[0]=h.sleeve.difficulties(app.player);
                });
                waitForIdleSync();
                if(choices[0]==null||!choices[0].isShown()||choices[0].getCount()<2)throw new AssertionError("Missing chart dropdown");
                until("4 difficulties",()->choices[0].getCount()>=5&&choices[0].getAdapter().getItem(1).toString().contains("Insane"));
                capture("graphite-difficulty");
                runOnMainSync(()->{
                    choices[0].performItemClick(choices[0].getChildAt(1),1,1);
                    if(current.chosenMap!=930001||!current.chartLabel.contains("Insane")||!h.sleeve.dialog.isShowing())throw new AssertionError("Chart choice left the player");
                    h.getSharedPreferences("wave",0).edit().putBoolean("onlineArt",online).apply();
                    current.ids.get(set).retainAll(originals);current.chartLabel=null;current.chosenMap=0;
                });
            }
        }
        runOnMainSync(()->{
            if(h.tablet!=null){
                if(h.sleeve.dialog!=null)throw new AssertionError("Unexpected phone player on tablet");
                android.view.ViewGroup deck=h.tablet.findViewWithTag("tablet-deck");
                android.view.View jacket=deck.getChildAt(1);
                if(deck.getChildAt(0).isShown()||jacket.getWidth()!=jacket.getHeight()||Math.abs(jacket.getLeft()*2+jacket.getWidth()-deck.getWidth())>2)
                    throw new AssertionError("Default cover alignment");
                jacket.performClick();
                if(!deck.getChildAt(0).isShown())
                    throw new AssertionError("Expected separate square jacket and visible record");
            }else{
                android.view.View root=h.sleeve.dialog.getWindow().getDecorView();
                android.view.ViewGroup tray=root.findViewWithTag("player-tools");
                int[] pos=new int[2];int y=-1;
                for(int i=0;i<4;i++){
                    ((android.view.ViewGroup)tray.getChildAt(i)).getChildAt(0).getLocationInWindow(pos);
                    if(i>0&&pos[1]!=y)throw new AssertionError("Tool alignment");
                    y=pos[1];
                }
            }
            if(outline&&h.tablet==null){
                android.view.ViewGroup deck=h.sleeve.dialog.getWindow().getDecorView().findViewWithTag("cover-column");
                deck.getChildAt(1).performClick();
            }
        });
        if(outline){
            SystemClock.sleep(880);
            captureWindow(h.tablet==null?h.sleeve.dialog.getWindow():h.getWindow(),"desktop-record");
        }
        runOnMainSync(()->{
            if(outline&&app.player.playing)app.player.toggle();
            dialogs[1]=h.sleeve.speedSheet(app.player);
            dialogs[1].getWindow().getDecorView().findViewWithTag(outline?"Double Time":"Nightcore").performClick();
        });
        captureSettings(dialogs[1],"graphite-mods");
        runOnMainSync(()->{
            if(!dialogs[1].getWindow().getDecorView().findViewWithTag(outline?"Double Time":"Nightcore").isSelected())throw new AssertionError("Preset selection");
            if(outline){
                android.view.View v=dialogs[1].getWindow().getDecorView();
                android.widget.Switch remember=v.findViewWithTag("rememberRate");
                int[] pos=new int[2];remember.getLocationInWindow(pos);
                if(v.getHeight()>=Home.dp(h,h.tablet==null?860:650)
                    &&(pos[1]+remember.getHeight()>v.getHeight()||v.getHeight()-pos[1]-remember.getHeight()>Home.dp(h,90)))
                    throw new AssertionError("Mods footer outside usable area "+pos[1]+"+"+remember.getHeight()+" / "+v.getHeight());
                remember.performClick();v.findViewWithTag("Half Time").performClick();
                if(h.getSharedPreferences("trackOptions",0).getFloat("rate/"+app.player.track.file,0)!=.75f)
                    throw new AssertionError("Per-track mod did not follow preset");
                remember.performClick();
            }
            dialogs[1].dismiss();app.player.rate(1);dialogs[1]=h.sleeve.mixerSheet(app.player);
            android.view.View bass=dialogs[1].getWindow().getDecorView().findViewWithTag("eq1");
            if(outline&&bass!=null)bass.performClick();
        });
        captureSettings(dialogs[1],"graphite-mixer");
        runOnMainSync(()->{
            dialogs[1].dismiss();if(h.sleeve.dialog!=null)h.sleeve.dialog.dismiss();
        });
    }
    private boolean catalogCheck,islandCheck;
    private boolean verifyUpgrade,screensOnly,absolute,showUpdate,roomOnly;
    // Test APK only. The caller supplies a one-use localhost invitation over
    // adb reverse. Use an empty disposable profile, never a user's library.
    private String transfer;
    private boolean pull;
    private String pullMode;
    private void pullCheck(Context context,Bundle result)throws Exception{
        Home home=(Home)startActivitySync(new Intent(context,Home.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
        Library app=(Library)home.getApplication();
        until("open player",()->!app.busy&&app.visible);
        if((!"verify".equals(pullMode)&&!app.tracks.isEmpty())||!transfer.startsWith("osuwave://connect/127.0.0.1/"))
            throw new AssertionError("Expected disposable receiver");
        ConnectLink link=new ConnectLink(transfer,true);
        link.pair("123456");
        org.json.JSONObject catalog=new org.json.JSONObject(new String(link.read("/list",32*1048576),"UTF-8"));
        org.json.JSONArray songs=catalog.getJSONArray("songs");
        java.util.ArrayList<WaveConnect.Item> rows=new java.util.ArrayList<>();
        for(int i=0;i<songs.length();i++)rows.add(new WaveConnect.Item(songs.getJSONObject(i)));
        int count=rows.size();
        if("verify".equals(pullMode)){
            if(app.tracks.size()!=count)throw new AssertionError("Persistent track count "+app.tracks.size());
            File audio=context.getDir("music",Context.MODE_PRIVATE);
            java.security.MessageDigest digest=java.security.MessageDigest.getInstance("SHA-256");
            for(WaveConnect.Item song:rows){
                Maps.Track saved=app.index.recording(song.stream);
                if(saved==null||!saved.ids.containsKey(song.id)||!saved.ids.get(song.id).contains(song.id)
                    ||!new File(audio,saved.file).isFile())throw new AssertionError("Missing song "+song.id);
                digest.update(saved.file.getBytes("UTF-8"));
            }
            StringBuilder hash=new StringBuilder();
            for(byte b:digest.digest())hash.append(Integer.toHexString((b&255)+256).substring(1));
            android.media.MediaPlayer player=new android.media.MediaPlayer();
            try{
                player.setDataSource(new File(audio,app.index.recording(rows.get(0).stream).file).getAbsolutePath());
                player.prepare();
                if(player.getDuration()<2000)throw new AssertionError("Audio unavailable");
            }finally{player.release();}
            runOnMainSync(()->{
                WaveConnect pc=new WaveConnect(home,app);
                if(pc.download(rows)!=null||app.busy)throw new AssertionError("Repeat started a duplicate import");
            });
            result.putString("result","VERIFY_OK tracks="+count+" signature="+hash);
            return;
        }
        long start=SystemClock.elapsedRealtime();
        link.originals=catalog.optBoolean("originals");
        if("ui".equals(pullMode)||"uiAAC".equals(pullMode)){
            WaveDialog[] dialog=new WaveDialog[1];
            runOnMainSync(()->{
                WaveConnect pc=new WaveConnect(home,app);
                try{
                    java.lang.reflect.Field field=WaveConnect.class.getDeclaredField("link");
                    field.setAccessible(true);
                    field.set(pc,link);
                }catch(Exception e){throw new AssertionError(e);}
                dialog[0]=pc.download(rows);
            });
            if(dialog[0]==null)throw new AssertionError("Missing import confirmation");
            captureWindow(dialog[0].getWindow(),"pull-dialog");
            runOnMainSync(()->{
                android.widget.Switch original=dialog[0].getWindow().getDecorView().findViewWithTag("original-audio");
                if(original==null||!original.isShown()||!original.isChecked()||original.getWidth()<=0||
                   original.getLayout().getEllipsisCount(original.getLineCount()-1)!=0)
                    throw new AssertionError("Original audio option unavailable");
                if("uiAAC".equals(pullMode))original.performClick();
                dialog[0].getButton(WaveDialog.BUTTON_POSITIVE).performClick();
            });
            waitForIdleSync();
        }else runOnMainSync(()->app.fromPC(link,rows,!"aac".equals(pullMode),!"serial".equals(pullMode)));
        boolean[] busy={true};
        long first=-1;
        File musicDir=context.getDir("music",Context.MODE_PRIVATE);
        for(int i=0;i<15000&&busy[0];i++){
            SystemClock.sleep(100);
            runOnMainSync(()->busy[0]=app.busy);
            if(first<0&&musicDir.list().length>0)first=SystemClock.elapsedRealtime()-start;
        }
        long ms=SystemClock.elapsedRealtime()-start;
        if(busy[0]||app.tracks.size()!=count)
            throw new AssertionError("Expected "+count+" tracks, got "+app.tracks.size()+" "+app.status);
        File audio=context.getDir("music",Context.MODE_PRIVATE);
        long bytes=0;
        for(WaveConnect.Item song:rows){
            Maps.Track t=app.index.recording(song.stream);
            if(t==null||t.ids.isEmpty())throw new AssertionError("Missing map "+song.id);
            File f=new File(audio,t.file);
            if(f.length()<44)throw new AssertionError("Missing audio");
            bytes+=f.length();
        }
        String[] tmp=context.getCacheDir().list((dir,name)->name.matches("(inbox|wave)-[0-9]+[.]zip"));
        if(tmp==null||tmp.length!=0)throw new AssertionError("Archive left behind");
        result.putString("result","PULL_OK tracks="+count+" bytes="+bytes+" first="+first+" ms="+ms);
    }
    private void transferCheck(Context context,Bundle result)throws Exception{
        Home home=(Home)startActivitySync(new Intent(context,Home.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
        Library app=(Library)home.getApplication();
        until("open player",()->!app.busy&&app.visible);
        if(!app.tracks.isEmpty()||!transfer.startsWith("osuwave://connect/127.0.0.1/"))
            throw new AssertionError("Expected disposable receiver");
        ConnectLink link=new ConnectLink(transfer,true);
        link.pair("123456");
        org.json.JSONObject offer=null;
        for(int i=0;i<240;i++){
            offer=new org.json.JSONObject(new String(link.read("/inbox",512*1024),"UTF-8"));
            if(offer.has("sizes"))break;
            SystemClock.sleep(250);
        }
        org.json.JSONArray parts=offer.getJSONArray("sizes");
        int count=offer.getInt("tracks");
        int[] sizes=new int[parts.length()];
        long total=0;
        for(int i=0;i<sizes.length;i++){
            sizes[i]=parts.getInt(i);
            if(sizes[i]<=0||sizes[i]>200*1048576)throw new AssertionError("Part size");
            total+=sizes[i];
        }
        String id=offer.getString("id");
        if(!id.matches("[0-9a-f]{24}"))throw new AssertionError("ID");
        long start=SystemClock.elapsedRealtime();
        runOnMainSync(()->app.receiveTransfer(link,"/inbox/"+id,sizes));
        boolean[] busy={true};
        for(int i=0;i<2400&&busy[0];i++){
            SystemClock.sleep(125);
            runOnMainSync(()->busy[0]=app.busy);
        }
        if(busy[0]||app.tracks.size()!=count)
            throw new AssertionError("Expected "+count+" tracks, got "+app.tracks.size()+" "+app.status);
        File audio=context.getDir("music",Context.MODE_PRIVATE);
        long bytes=0;
        for(Maps.Track t:app.tracks.values()){
            File f=new File(audio,t.file);
            if(f.length()<44||t.ids.isEmpty())throw new AssertionError("Missing audio or map");
            bytes+=f.length();
        }
        String[] tmp=context.getCacheDir().list((dir,name)->name.matches("(inbox|wave)-[0-9]+[.]zip"));
        if(tmp==null||tmp.length!=0)throw new AssertionError("Archive left behind");
        result.putString("result","TRANSFER_OK tracks="+count+" bytes="+bytes+" parts="+sizes.length+
            " wire="+total+" ms="+(SystemClock.elapsedRealtime()-start));
    }
    private String playlistLink;
    private boolean outline,fix4,fix5,seasonCheck,seedUpgrade;
    @Override public void onCreate(Bundle b) {
        transfer=b==null?null:b.getString("transfer");
        pull=b!=null&&"yes".equals(b.getString("pull"));
        pullMode=b==null?null:b.getString("pullMode");
        fix4=b!=null&&"yes".equals(b.getString("fix4"));
        seasonCheck=b!=null&&"yes".equals(b.getString("season"));
        outline=b!=null&&"yes".equals(b.getString("outline"));
        fix5=outline||seasonCheck||b!=null&&"yes".equals(b.getString("fix5"));
        super.onCreate(b);
        catalogCheck=b!=null&&"yes".equals(b.getString("catalog"));
        islandCheck=b!=null&&"yes".equals(b.getString("island"));
        fastArt=b!=null&&"yes".equals(b.getString("fastArt"));
        coverCheck=b!=null&&"yes".equals(b.getString("cover"));
        playlistLink=b==null?null:b.getString("linked");
        gridCheck=b!=null&&"yes".equals(b.getString("grid"));
        playlistCheck=b!=null&&"yes".equals(b.getString("playlist"));
        roomOnly=b!=null&&"only".equals(b.getString("room"));
        screensOnly=b!=null&&"yes".equals(b.getString("screens"));
        showUpdate=b!=null&&"yes".equals(b.getString("update"));
        if(screensOnly){
            String[] samples={"After the Last Train","Northern Lights","Velvet Skies","Signal Bloom","Light Years Away","Sunday Orbit","Downstream"};
            String[] names={"Aster Lane","Aster Lane","Ao Echo","Paper Comet","Violet Courier","Haze Theory","Paper Comet"};
            System.arraycopy(samples,0,titles,0,titles.length);
            System.arraycopy(names,0,artists,0,artists.length);
            absolute="yes".equals(b.getString("absolute"));
            if(absolute){titles[0]="absolute";artists[0]="nuphory";}
        }
        seedUpgrade=b!=null&&"yes".equals(b.getString("seedUpgrade"));
        verifyUpgrade=b!=null && "yes".equals(b.getString("verifyUpgrade"));
        start();
    }

    private void checkUpgrade(Context context) throws Exception {
        Home home=(Home)startActivitySync(new Intent(context,Home.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
        Library app=(Library)home.getApplication();
        until("reload after upgrade",()->!app.busy && app.visible);
        if(!"Night Drive".equals(app.lists.get(app.selected)) || app.rows.size()!=titles.length ||
           app.tracks.size()!=titles.length-1)throw new AssertionError("Lost playlist or library");
        Maps.Track first=app.index.match(app.rows.get(0));
        Maps.Track second=app.index.match(app.rows.get(1));
        if(first==null||second==null)throw new AssertionError("Playlist references did not resolve");
        if(!app.liked(first)||app.liked(second)){
            SharedPreferences likes=app.getSharedPreferences("favorites",0);
            throw new AssertionError("Lost favorites, first="+app.liked(first)+", second="+app.liked(second)+
                ", saved count="+likes.getStringSet("files",java.util.Collections.emptySet()).size()+
                ", first has loop="+app.getSharedPreferences("trackOptions",0).contains("a/"+first.file));
        }
        if(!"ru".equals(app.getSharedPreferences("wave",0).getString("language","")))throw new AssertionError("Lost language");
        if(context.getPackageName().endsWith(".migratev")){
            SharedPreferences mods=app.getSharedPreferences("trackOptions",0);
            if(!"pekora".equals(app.getSharedPreferences("wave",0).getString("seekMarker",""))||
               mods.getInt("a/"+first.file,0)!=2000||mods.getInt("b/"+first.file,0)!=5000||
               mods.getFloat("rate/"+first.file,0)!=1.5f)throw new AssertionError("Lost saved loop, speed or marker");
        }
        for(Maps.Track track:app.tracks.values()){
            if(new File(app.getDir("music",0),track.file).length()==0)throw new AssertionError("Lost audio");
        }
        if(new File(app.getDir("music",0),first.file+".jpg").length()==0)throw new AssertionError("Lost artwork");
    }

    private void checkControls(Library app) {
        runOnMainSync(()->{
            Home home=app.home;
            if(home.tablet!=null){
                if(!home.tablet.isShown()||home.tablet.getWidth()==0)throw new AssertionError("Missing tablet panel");
            }else{
                android.view.ViewGroup column=(android.view.ViewGroup)home.sleeve.getParent();
                int cover=column.indexOfChild(home.sleeve);
                if(!home.sleeve.isShown())throw new AssertionError("Missing cover");
                android.view.View controls=column.getChildAt(cover+1);
                if("miniPlayer".equals(column.getTag())){
                    if(controls.getLeft()<home.sleeve.getRight())throw new AssertionError("Mini player overlaps cover");
                }else if(controls.getTop()<home.sleeve.getBottom())throw new AssertionError("Player overlaps cover");
            }
            Capsule style = new Capsule(app);
            for(int i=0;i<3;i++) for(boolean floating : new boolean[]{false,true}) {
                style.size=i;
                android.view.View bar=style.bar(app.home,app.player,floating,true);
                int width=Home.dp(app,style.width(floating)),height=Home.dp(app,style.height(app.player));
                bar.measure(android.view.View.MeasureSpec.makeMeasureSpec(width,android.view.View.MeasureSpec.EXACTLY),
                    android.view.View.MeasureSpec.makeMeasureSpec(height,android.view.View.MeasureSpec.EXACTLY));
                bar.layout(0,0,width,height);
                android.view.View pause=bar.findViewWithTag("toggle"), prev=bar.findViewWithTag("previous"),
                    next=bar.findViewWithTag("next"), title=bar.findViewWithTag("grip");
                if(Math.abs(pause.getLeft()+pause.getRight()-width)>1 || prev.getRight()!=pause.getLeft()
                    || next.getLeft()!=pause.getRight() || title.getRight()!=prev.getLeft())
                    throw new AssertionError("Off-center controls: "+i+" floating="+floating);
                android.view.View end=bar.findViewWithTag(floating?"hide":"heart");
                if(end==null || end.getRight()>((android.view.View)end.getParent()).getWidth())
                    throw new AssertionError("Clipped controls: "+i+" floating="+floating);
            }
        });
    }

    // Sample only this app process, not the emulator, OS media stack or WebView renderer.
    // The smoke APK uses the same WAV files for both displays and both overlay states.
    // Count actual redraws of the overlay. A busy player can draw while snow is frozen.
    private static final class SnowFrames extends android.graphics.drawable.ColorDrawable {
        long last, gap;
        int frames;
        SnowFrames(){super(android.graphics.Color.TRANSPARENT);last=SystemClock.elapsedRealtime();}
        void mark(){
            long now=SystemClock.elapsedRealtime();
            gap=Math.max(gap,now-last);last=now;
        }
        @Override public void draw(android.graphics.Canvas canvas){mark();frames++;}
    }

    private void sample(Library app, String name, Bundle result) {
        SystemClock.sleep(1200);
        int[] positions=new int[2];
        SnowFrames[] snow=new SnowFrames[1];
        runOnMainSync(()->{
            positions[0]=app.player.position();
            if(seasonCheck&&name.equals("snow")){
                android.view.View layer=app.home.getWindow().getDecorView().findViewWithTag("season");
                snow[0]=new SnowFrames();layer.setForeground(snow[0]);
            }
        });
        long start=SystemClock.elapsedRealtime(),cpu=android.os.Process.getElapsedCpuTime();
        SystemClock.sleep(8000);
        long used=android.os.Process.getElapsedCpuTime()-cpu, elapsed=SystemClock.elapsedRealtime()-start;
        long pss=Debug.getPss();
        runOnMainSync(()->{
            positions[1]=app.player.position();
            if(snow[0]!=null){
                snow[0].mark();
                result.putString("wave_frames","draws="+snow[0].frames+" maxGapMs="+snow[0].gap);
            }
        });
        if(snow[0]!=null&&(snow[0].frames<60||snow[0].gap>600))
            throw new AssertionError("Snow stopped "+result.getString("wave_frames"));
        int advanced=positions[1]-positions[0];
        if(advanced<elapsed-1000 || advanced>elapsed+1000)throw new AssertionError(name+" clock "+advanced);
        result.putString("wave_"+name,"cpuMs="+used+" wallMs="+elapsed+" pssKiB="+pss+" playedMs="+advanced);
    }

    private void choose(Library app,int resource) {
        String option=Words.t(resource);
        boolean[] found={false};
        runOnMainSync(() -> {
            android.view.View v=app.home.options.getWindow().getDecorView().findViewWithTag(option);
            if(v!=null)found[0]=v.performClick();
        });
        if(!found[0])throw new AssertionError("Option "+option);
        waitForIdleSync();
    }

    private void until(String message,BooleanSupplier condition) {
        for (int i=0;i<120;i++) {
            boolean[] ok = {false};
            runOnMainSync(() -> ok[0] = condition.getAsBoolean());
            if (ok[0]) return;
            SystemClock.sleep(100);
        }
        throw new AssertionError(message);
    }

    private byte[] fixture() throws IOException {
        ByteArrayOutputStream data = new ByteArrayOutputStream();
        try (ZipOutputStream zip = new ZipOutputStream(data)) {
            int length = 44100*2*30;
            ByteBuffer wav = ByteBuffer.allocate(44+length).order(ByteOrder.LITTLE_ENDIAN);
            wav.put("RIFF".getBytes()).putInt(36+length).put("WAVEfmt ".getBytes()).putInt(16)
               .putShort((short)1).putShort((short)1).putInt(44100).putInt(88200).putShort((short)2)
               .putShort((short)16).put("data".getBytes()).putInt(length);
            // The decoder test needs a calibrated quiet/loud staircase. For the header
            // gallery give each recording its own dynamics, as in the iOS simulator.
            boolean gallery=screensOnly && showUpdate;
            if(!gallery)for (int i=0;i<length/2;i++) wav.putShort((short)((70+(i/16000%7)*150)*Math.sin(i*0.03)));
            zip.putNextEntry(new ZipEntry("art.jpg"));
            try(InputStream art=getTargetContext().getAssets().open("art.jpg")){Maps.copy(art,zip,Maps.MB);}
            for (int i=0;i<titles.length-1;i++) {
                String image="art"+i+".jpg";
                zip.putNextEntry(new ZipEntry(image));
                int[] covers={absolute?R.drawable.absolute:R.drawable.jacket0,R.drawable.jacket6,R.drawable.jacket2,R.drawable.jacket1,R.drawable.jacket7,R.drawable.jacket5};
                try(InputStream art=screensOnly&&!gallery?getTargetContext().getResources().openRawResource(covers[i]):getTargetContext().getAssets().open(image)){Maps.copy(art,zip,Maps.MB);}
                zip.putNextEntry(new ZipEntry(i+".osu"));
                zip.write(("[General]\nMode: "+(i%4)+"\nAudioFilename: "+i+".wav\n[Metadata]\nTitle: "+titles[i]+
                    "\nArtist: "+artists[i]+"\nBeatmapSetID: "+(73+i)+"\nBeatmapID: "+(74+i)+"\nVersion: Hard\n[TimingPoints]\n0,400,4,0,0,100,1,0\n[Events]\n0,0,\""+image+"\",0,0").getBytes("UTF-8"));
                if(fix5&&!seasonCheck){
                    StringBuilder events=new StringBuilder("\n[HitObjects]\n");
                    for(int t=0;t<30000;t+=120)events.append("0,0,").append(t).append(",1,2\n");
                    zip.write(events.toString().getBytes("UTF-8"));
                }
                zip.putNextEntry(new ZipEntry(i+".wav"));
                if(gallery){
                    wav.position(44);
                    double step=2*Math.PI*(220+33*i)/44100;
                    short[] tone=new short[11025];
                    // Wide-band chord fixture so the live display exercises bass and treble too.
                    for(int j=0;j<tone.length;j++){
                        double sample=0;
                        for(int k=0;k<32;k++){
                            double frequency=(52+i*7)*Math.pow(1.19,k);
                            sample+=Math.sin(2*Math.PI*frequency*j/44100+k*k)*2050/(1+k*.11);
                        }
                        tone[j]=(short)sample;
                    }
                    for(int beat=0;beat<120;beat++){
                        double gain=.6+.18*Math.sin(beat*.23)+.13*Math.cos(beat*(1.3+i*.2));
                        for(short sample:tone)wav.putShort((short)(gain*sample));
                    }
                }
                wav.putShort(44,(short)i);
                zip.write(wav.array());
            }
        }
        return data.toByteArray();
    }
    // Serve another recording through Connect's normal chunk reader. Its bytes
    // differ from the host, as with a transcoded AAC transfer.
    private void pairedSong(Library app,Maps.Track track,Room room)throws Exception{
        byte[] raw=java.nio.file.Files.readAllBytes(new File(app.getDir("music",0),track.file).toPath());
        raw[44]=101;
        WaveConnect pc=new WaveConnect(app.home,app);
        ConnectLink link=new ConnectLink("osuwave://connect/127.0.0.1/54321/"+String.format("%064x",1)+"/"+String.format("%048x",2),true);
        link.peer=new ConnectLink.Direct(){
            public byte[] read(String route,String token,int limit)throws IOException{
                if(route.equals("/list"))return ("{\"rate\":128,\"groups\":[],\"songs\":[{\"id\":1,\"title\":\"Paired recording\",\"artist\":\"Test\",\"setId\":777,\"mapId\":778,\"bytes\":"+raw.length+",\"length\":"+raw.length+"}]}").getBytes("UTF-8");
                if(!route.startsWith("/audio/1/"))throw new IOException(route);
                int offset=Integer.parseInt(route.substring(9));
                return java.util.Arrays.copyOfRange(raw,offset,Math.min(raw.length,offset+limit));
            }
            public void close(){}
        };
        java.lang.reflect.Field connection=WaveConnect.class.getDeclaredField("link");
        connection.setAccessible(true);connection.set(pc,link);
        java.lang.reflect.Method method=WaveConnect.class.getDeclaredMethod("readCatalog",ConnectLink.class,boolean.class,boolean.class);
        method.setAccessible(true);method.invoke(pc,link,false,true);
        until("paired catalog",()->app.connectedPC==pc);
        org.json.JSONObject ref=new org.json.JSONObject().put("setId",777).put("mapId",778).put("title","Paired recording").put("artist","Test");
        org.json.JSONObject frame=new org.json.JSONObject().put("song",ref).put("time",7).put("duration",30)
            .put("hash",String.format("%064x",999)).put("rate",1.05).put("tone",0).put("preserve",true).put("playing",true);
        org.json.JSONObject live=new org.json.JSONObject().put("state","live").put("now",frame);
        Runnable event=()->{try{room.render(live);}catch(Exception e){throw new AssertionError(e);}};
        runOnMainSync(event);
        until("room automatically saves the paired PC recording",()->!app.busy&&app.index.lookup.get("777/778")!=null);
        runOnMainSync(event);
        until("paired decoder",()->room.position()>=0);
        runOnMainSync(event);
        until("paired recording starts at host position",()->room.playing()&&room.position()>=7000);
        runOnMainSync(()->{app.connectedPC=null;link.closed=true;});
    }
    private void manualRoomImport(Library app,Maps.Track track,Room room)throws Exception{
        byte[] raw=java.nio.file.Files.readAllBytes(new File(app.getDir("music",0),track.file).toPath());
        raw[44]=102;
        ByteArrayOutputStream data=new ByteArrayOutputStream();
        try(ZipOutputStream zip=new ZipOutputStream(data)){
            zip.putNextEntry(new ZipEntry("download.osu"));
            zip.write(("[General]\nAudioFilename: full.wav\n[Metadata]\nTitle: Manual download\nArtist: Test\n"+
                "BeatmapSetID: 901\nBeatmapID: 902\nVersion: Normal\n").getBytes("UTF-8"));
            zip.putNextEntry(new ZipEntry("full.wav"));
            zip.write(raw);
        }
        org.json.JSONObject ref=new org.json.JSONObject().put("setId",901).put("mapId",902).put("title","Manual download");
        org.json.JSONObject frame=new org.json.JSONObject().put("song",ref).put("time",6).put("duration",30)
            .put("hash",String.format("%064x",901)).put("rate",1).put("tone",0).put("preserve",true).put("playing",true);
        org.json.JSONObject live=new org.json.JSONObject().put("state","live").put("now",frame);
        Runnable event=()->{try{room.render(live);}catch(Exception e){throw new AssertionError(e);}};
        android.content.SharedPreferences prefs=app.getSharedPreferences("wave",0);
        prefs.edit().putBoolean("roomAuto",false).apply();
        runOnMainSync(event);
        until("room waiting for manual .osz",()->room.position()<0&&app.index.lookup.get("901/902")==null);
        runOnMainSync(()->app.work(()->app.importArchive(()->new ByteArrayInputStream(data.toByteArray()),"1/1",false,app.selected)));
        until("manual .osz imported",()->!app.busy&&app.index.lookup.get("901/902")!=null);
        runOnMainSync(event);
        until("manual decoder",()->room.position()>=0);
        runOnMainSync(event);
        until("import starts without skipping",()->room.playing()&&room.position()>=6000);
        prefs.edit().putBoolean("roomAuto",true).apply();
    }
    private void checkRoom(Library app)throws Exception{
        // Run on the offline Android system image. Only the disposable test
        // APK constructs synthetic frames. No real account or connection.
        Room[] room=new Room[1];
        android.webkit.WebView[] web=new android.webkit.WebView[1];
        String[] result={null};
        runOnMainSync(()->{
            room[0]=new Room(app.home,app);
            room[0].show();
            web[0]=room[0].web();
            web[0].setWebViewClient(new android.webkit.WebViewClient(){
                @Override public void onPageFinished(android.webkit.WebView w,String url){
                    w.evaluateJavascript("typeof mobileRoom==='object'&&typeof createRoomLink==='function'&&"+
                        "typeof createRelayPeer==='function'&&!!crypto.subtle&&!!crypto.getRandomValues&&"+
                        "waveRoom.validCode(waveRoom.parseCode(waveRoom.displayCode(waveRoom.newCode())))",v->result[0]=v);
                }
            });
            web[0].loadUrl("file:///android_asset/room.html");
        });
        until("Android transport loaded",()->result[0]!=null);
        if(roomOnly){
            java.lang.reflect.Field profile=Room.class.getDeclaredField("account"),panel=Room.class.getDeclaredField("friends");
            profile.setAccessible(true);panel.setAccessible(true);
            java.lang.reflect.Method open=Room.class.getDeclaredMethod("openFriends"),close=Room.class.getDeclaredMethod("closeFriends");
            open.setAccessible(true);close.setAccessible(true);
            String[] friends={null};
            runOnMainSync(()->{try{
                profile.set(room[0],new org.json.JSONObject().put("id",21).put("username","HostTest"));
                open.invoke(room[0]);
            }catch(Exception e){throw new AssertionError(e);}});
            until("mobile friend picker loaded",()->{
                try{((android.webkit.WebView)panel.get(room[0])).evaluateJavascript("typeof init==='function'&&owner===21&&!el('login').hidden&&!!crypto.subtle&&document.documentElement.scrollWidth<=innerWidth",s->friends[0]=s);}
                catch(Exception e){throw new AssertionError(e);}
                return "true".equals(friends[0]);
            });
            runOnMainSync(()->{try{close.invoke(room[0]);}catch(Exception e){throw new AssertionError(e);}});
        }
        if(!"true".equals(result[0]))throw new AssertionError("Android WebView / Web Crypto: "+result[0]);
        Maps.Track track=app.index.match(app.rows.get(0));
        org.json.JSONObject song=new org.json.JSONObject().put("title",track.title).put("artist",track.artist).put("setId",73);
        org.json.JSONObject frame=new org.json.JSONObject().put("song",song).put("duration",30).put("time",5)
            .put("playing",true).put("rate",1).put("tone",0).put("preserve",true).put("hash",track.file);
        result[0]=null;
        Maps.Track second=app.index.match(app.rows.get(1));
        org.json.JSONObject alternative=new org.json.JSONObject().put("hash",second.file)
            .put("song",new org.json.JSONObject().put("setId",MapArt.set(second)).put("mapId",MapArt.map(second))
            .put("title",second.title).put("artist",second.artist));
        runOnMainSync(()->web[0].evaluateJavascript("testLoopback("+frame+","+alternative+")",v->result[0]=v));
        until("start loopback room",()->"true".equals(result[0]));
        until("signed-in desktop handshake and encrypted sync",()->{
            web[0].evaluateJavascript("mobileRoom.tick(null)",v->result[0]=v);
            return result[0]!=null&&result[0].contains(track.file)&&result[0].contains("DesktopTest");
        });
        org.json.JSONObject value=new org.json.JSONObject(result[0]);
        runOnMainSync(()->{
            app.home.room=room[0];
            app.getSharedPreferences("wave",0).edit().putBoolean("overlay",true).apply();
            room[0].register(web[0]);
        });
        runOnMainSync(()->{
            try{
                room[0].render(new org.json.JSONObject().put("state","connecting"));
                room[0].render(new org.json.JSONObject().put("state","pending").put("digits","123456"));
            }catch(Exception e){throw new AssertionError(e);}
            if(app.player!=null&&app.player.guest!=null)throw new AssertionError("Guest started before approval");
        });
        Runnable event=()->{try{room[0].render(value);}catch(Exception e){throw new AssertionError(e);}};
        runOnMainSync(event);
        until("room service",()->app.player!=null&&app.player.guest==room[0]);
        runOnMainSync(event);
        until("room decoder",()->room[0].position()>=0);
        runOnMainSync(event);
        until("room playback position",()->room[0].playing()&&room[0].position()>=5000);
        if(roomOnly){
            java.io.File file=new java.io.File(app.getDir("music",0),track.file+".hits-704");
            try(java.io.DataOutputStream out=new java.io.DataOutputStream(new java.io.FileOutputStream(file))){
                for(int ms=0;ms<30000;ms+=120)out.writeInt(ms<<4|2);
            }
            java.lang.reflect.Field enabled=Room.class.getDeclaredField("hitsEnabled"),hits=Room.class.getDeclaredField("hits"),stream=RoomHits.class.getDeclaredField("lastStream");
            enabled.setAccessible(true);hits.setAccessible(true);stream.setAccessible(true);
            value.getJSONObject("now").put("hitMapId",704);
            enabled.setBoolean(room[0],true);
            runOnMainSync(event);
            until("room hitsound stream",()->{
                try{return stream.getInt(hits.get(room[0]))>0;}catch(Exception e){throw new AssertionError(e);}
            });
            android.util.Log.i("WaveRoom","PASS Fix 5 · friend picker and hitsound stream");
        }
        value.getJSONObject("now").put("playing",false).put("time",10);
        runOnMainSync(event);
        until("room pause and seek",()->!room[0].playing()&&Math.abs(room[0].position()-10000)<250);
        value.getJSONObject("now").put("hash",String.format("%064x",123)).put("playing",true);
        runOnMainSync(event);
        until("matching reimport by map ID",()->room[0].playing());
        capture("room-reimport");
        value.getJSONObject("now").put("hash","missing").getJSONObject("song").put("setId",99887766);
        runOnMainSync(event);
        until("room missing",()->room[0].position()==-1);
        capture("listening-room");
        value.put("canStream",true).put("directState","live");
        value.getJSONObject("now").put("time",7).getJSONObject("song").put("title","Remote fixture");
        runOnMainSync(event);
        until("direct room player",()->app.player.playing&&app.player.ready&&app.player.track.title.equals("Remote fixture")&&app.player.position()==7000);
        runOnMainSync(()->app.player.toggle());
        until("direct guest pause",()->!app.player.playing);
        runOnMainSync(()->app.player.toggle());
        runOnMainSync(event);
        until("direct guest resume",()->app.player.playing);
        value.put("canStream",false).put("directState","off");
        runOnMainSync(event);
        if(roomOnly){pairedSong(app,track,room[0]);manualRoomImport(app,track,room[0]);}
        runOnMainSync(room[0]::startSync);
        until("live guest",()->app.player.playing&&room[0].playing());
        sendKeyDownUpSync(android.view.KeyEvent.KEYCODE_BACK);
        until("back keeps room",()->app.visible&&app.home.hasWindowFocus()&&app.activeRoom==room[0]);
        if(roomOnly){
            if(app.home.tablet==null){
                runOnMainSync(()->((android.view.View)field(app.home,"top")).performClick());
                until("mini opens player inside the room",()->app.home.sleeve.dialog!=null&&app.home.sleeve.dialog.isShowing()&&app.activeRoom==room[0]);
                runOnMainSync(()->app.home.sleeve.dialog.dismiss());
                until("back from player",()->app.home.hasWindowFocus()&&app.activeRoom==room[0]);
            }
            int set=MapArt.set(second),map=MapArt.map(second);
            runOnMainSync(()->{
                android.widget.ListView list=app.home.findViewById(android.R.id.list);
                android.view.View button=((android.view.ViewGroup)list.getChildAt(1)).getChildAt(7);
                if(!button.isShown())throw new AssertionError("Room queue button hidden");
                button.performClick();
            });
            until("guest queue",()->{
                web[0].evaluateJavascript("window.queued",v->result[0]=v);
                return ("["+set+","+map+"]").equals(result[0]);
            });
            if(!app.player.track.file.equals(track.file))throw new AssertionError("enqueue interrupted current track");
            runOnMainSync(()->web[0].evaluateJavascript("window.disableQueue()",null));
            java.lang.reflect.Field field=Room.class.getDeclaredField("guestQueue");
            field.setAccessible(true);
            until("queue revoked",()->{try{return !field.getBoolean(room[0]);}catch(Exception e){throw new AssertionError(e);}});
        }
        runOnMainSync(()->{
            android.widget.ListView list=app.home.findViewById(android.R.id.list);
            list.performItemClick(list.getChildAt(1),1,1);
        });
        until("phone song reaches host",()->{
            web[0].evaluateJavascript("window.chosen",v->result[0]=v);
            return ("["+MapArt.set(second)+","+MapArt.map(second)+"]").equals(result[0]);
        });
        until("different song returns from host and plays on phone",()->app.player.playing&&app.player.track.file!=null&&app.player.track.file.equals(second.file));
        checkControls(app);
        capture("guest");
        runOnMainSync(()->app.home.startActivity(new Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_HOME)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)));
        until("guest overlay",()->!app.visible&&app.player!=null&&app.player.overlay!=null);
        int[] start={0};
        runOnMainSync(()->start[0]=app.player.position());
        SystemClock.sleep(4300);
        until("guest playing in background",()->app.player.playing&&app.player.position()>start[0]+3800);
        capture("room-overlay");
        expandOverlay(app);
        runOnMainSync(()->app.player.overlay.findViewWithTag("next").performClick());
        SystemClock.sleep(850);
        runOnMainSync(()->app.player.overlay.findViewWithTag("previous").performClick());
        until("authorized guest next and previous",()->{
            web[0].evaluateJavascript("window.steps",v->result[0]=v);
            return "[1,-1]".equals(result[0]);
        });
        runOnMainSync(()->{
            app.getSharedPreferences("wave",0).edit().remove("overlay").apply();
            app.player.overlay();
            start[0]=app.player.position();
        });
        SystemClock.sleep(2200);
        until("guest playing without overlay",()->app.player.overlay==null&&app.player.playing&&app.player.position()>start[0]+1700);
        runOnMainSync(()->app.startActivity(new Intent(app,Home.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK|Intent.FLAG_ACTIVITY_SINGLE_TOP)));
        until("room returns",()->app.visible&&app.home!=null&&app.activeRoom==room[0]);
        runOnMainSync(()->{room[0].destroy();app.home.room=null;});
        until("guest service stopped",()->app.player==null&&app.activeRoom==null);
    }
    private boolean playlistCheck,coverCheck,fastArt,gridCheck;
    private static Object field(Object o,String name){
        try{
            java.lang.reflect.Field f=o.getClass().getDeclaredField(name);f.setAccessible(true);
            return f.get(o);
        }catch(Exception e){throw new AssertionError(e);}
    }
    private boolean hasWave(Object lane){
        byte[] bins=(byte[])field(lane,"bins");
        if(bins!=null&&bins.length==Peaks.COUNT)for(byte b:bins)if(b!=0)return true;
        return false;
    }
    private void checkLinked(Home h,Library app)throws Exception{
        int owner=987654321;
        h.getSharedPreferences("osu-login",0).edit().putInt("id",owner).putString("name","Aster").apply();
        File art=new File(h.getCacheDir(),"avatar-"+owner+".jpg");
        try(InputStream image=h.getAssets().open("art.jpg");OutputStream output=new FileOutputStream(art)){Maps.copy(image,output,Maps.MB);}
        ConnectLink client=new ConnectLink(playlistLink,true);
        client.token=new String(client.read("/pair/123456",64),"UTF-8");
        PairedPC.remember(h,client,new org.json.JSONObject(new String(client.read("/binding",1024),"UTF-8")),owner);
        WaveConnect[] connections={null};
        runOnMainSync(()->connections[0]=new WaveConnect(h,app));
        WaveConnect pc=connections[0];
        java.lang.reflect.Field connection=WaveConnect.class.getDeclaredField("link");
        connection.setAccessible(true);connection.set(pc,client);
        java.lang.reflect.Method method=WaveConnect.class.getDeclaredMethod("readCatalog",ConnectLink.class,boolean.class,boolean.class);
        method.setAccessible(true);method.invoke(pc,client,false,true);
        until("paired",()->app.connectedPC==pc&&pc.playlistSync);
        runOnMainSync(()->{
            h.refresh();
            if(h.tablet!=null&&!h.getWindow().getDecorView().findViewWithTag("tabletConnection").isActivated())throw new AssertionError("no Connect indicator");
        });
        captureWindow(h.getWindow(),"connected-library");
        if(!pc.favoriteSync)throw new AssertionError("no favorites capability");
        for(boolean like:new boolean[]{true,false}){
            runOnMainSync(()->app.toggleHeart(pc.item(1).stream));
            until("favorite sync",()->((java.util.Set<?>)field(pc,"hearts")).contains(1)==like&&((java.util.Map<?,?>)field(pc,"favoriteQueue")).isEmpty());
            if(app.getSharedPreferences("favorites",0).getStringSet("paired/"+client.fingerprint,java.util.Collections.emptySet()).contains(pc.item(1).stream.file)!=like)
                throw new AssertionError("last favorite acknowledgement");
        }
        java.lang.reflect.Method open=Home.class.getDeclaredMethod("chooseList");open.setAccessible(true);
        runOnMainSync(()->{try{open.invoke(h);}catch(Exception e){throw new AssertionError(e);}});
        PlaylistGrid gallery=(PlaylistGrid)field(h,"gallery");
        android.widget.TextView[] tabs=(android.widget.TextView[])field(gallery,"tabs");
        android.widget.GridView grid=(android.widget.GridView)field(gallery,"grid");
        LinkedPlaylists linked=(LinkedPlaylists)field(gallery,"linked");
        runOnMainSync(()->tabs[1].performClick());
        until("index",()->linked.lists!=null&&grid.getChildCount()>0);
        runOnMainSync(()->grid.getChildAt(0).performClick());
        until("sheet",()->linked.current((PlaylistGrid.DesktopList)field(gallery,"detail")));
        runOnMainSync(()->linked.send(linked.lists.get(0),"rename",j->j.put("to","Nights")));
        until("rename",()->linked.lists.get(0).name.equals("Nights"));
        runOnMainSync(()->linked.send(linked.lists.get(0),"tracks",j->j.put("add",new org.json.JSONArray("[3]")).put("remove",new org.json.JSONArray("[1]"))));
        until("membership",()->linked.lists.get(0).members.get(1).id==3);
        runOnMainSync(()->linked.cover(linked.lists.get(0),android.net.Uri.fromFile(art)));
        until("uploaded",()->!linked.lists.get(0).art.isEmpty());
        until("PC edit",()->linked.lists.get(0).name.equals("Midnight")&&linked.lists.get(0).members.size()==3);
        PlaylistGrid.DesktopList detail=(PlaylistGrid.DesktopList)field(gallery,"detail");
        if(detail!=linked.lists.get(0)||detail.members.get(2).id!=4)throw new AssertionError("detail not refreshed");
        captureWindow(gallery.getWindow(),"linked-detail");
        runOnMainSync(gallery::onBackPressed);
        captureWindow(gallery.getWindow(),"linked-gallery");
        runOnMainSync(gallery::dismiss);
        Dialog[] profile={null};
        runOnMainSync(()->profile[0]=ProfilePage.open(h,"Aster",owner,v->{}));
        until("profile data",()->textVisible(profile[0].getWindow().getDecorView(),"1:02"));
        SystemClock.sleep(480);
        captureSettings(profile[0],"linked-profile");
        if(profile[0].getWindow().getDecorView().findViewWithTag("profileGear").isShown())throw new AssertionError("Guest has profile controls");
        if(AccountSummary.publicInfo("<div data-initial-data=\"{&quot;user&quot;:{&quot;id&quot;:12}}\">",12)==null)throw new AssertionError("user data");
        if(AccountSummary.publicInfo("<div data-initial-data=\"{&quot;user&quot;:{&quot;id&quot;:12}}\">",11)!=null)throw new AssertionError("other owner");
        android.content.SharedPreferences pref=h.getSharedPreferences("recap-"+owner,0);
        org.json.JSONObject same=new org.json.JSONObject().put("plays",pref.getLong("pcPlays",-2))
            .put("seconds",pref.getLong("pcSeconds",-2)).put("tracks",99999);
        AccountSummary.align(pref,null,same);
        if(same.getInt("tracks")==99999)throw new AssertionError("same desktop counts");
        same.put("plays",same.getLong("plays")+1).put("tracks",99999);
        AccountSummary.align(pref,null,same);
        if(same.getInt("tracks")!=99999)throw new AssertionError("stale desktop counts");
        android.graphics.Bitmap cover=android.graphics.BitmapFactory.decodeFile(art.getAbsolutePath());
        runOnMainSync(()->{
            android.view.View v=profile[0].getWindow().getDecorView();
            android.view.ViewGroup body=v.findViewWithTag("waveProfile");
            android.view.ViewGroup card=(android.view.ViewGroup)body.getChildAt(1);
            ((android.widget.ImageView)card.getChildAt(0)).setImageBitmap(cover);
            ProfileStyle.apply(v.findViewWithTag("profileFrame"),v.findViewWithTag("profileName"),"valentine","rose");
            v.findViewWithTag("profileGear").setVisibility(android.view.View.VISIBLE);
            v.findViewWithTag("profileSupporter").setVisibility(android.view.View.VISIBLE);
        });
        waitForIdleSync();
        captureSettings(profile[0],"linked-supporter");
        Dialog[] editor={null};int[] saves={0};
        h.getSharedPreferences("wave",0).edit().putBoolean("stringLights",true).apply();
        runOnMainSync(()->editor[0]=ProfileStyle.editor(h,new org.json.JSONObject(),(values,done)->{
            if(!values[0].equals("orbit")||!values[1].equals("rose"))throw new AssertionError("draft");
            done.accept(++saves[0]==1?"retry":null);
        }));
        waitForIdleSync();
        runOnMainSync(()->{
            android.view.View v=editor[0].getWindow().getDecorView();
            android.widget.GridView frameGrid=v.findViewWithTag("styleGrid");
            frameGrid.performItemClick(frameGrid.getChildAt(1),1,1);
            v.findViewWithTag("glow-rose").performClick();
        });
        captureSettings(editor[0],"profile-editor");
        runOnMainSync(()->{
            android.view.View save=editor[0].getWindow().getDecorView().findViewWithTag("applyStyle");
            save.performClick();if(!editor[0].isShowing())throw new AssertionError("lost draft");save.performClick();
        });
        if(saves[0]!=2||editor[0].isShowing())throw new AssertionError("retry failed");
        for(boolean write:new boolean[]{true,false}){
            javax.net.ssl.HttpsURLConnection c=(javax.net.ssl.HttpsURLConnection)new java.net.URL(client.origin+"/style-test").openConnection(java.net.Proxy.NO_PROXY);
            c.setSSLSocketFactory(client.factory);
            org.json.JSONObject data=ProfileStyle.exchange(c,"fixture",write);
            if(!data.getString("frame").equals("orbit"))throw new AssertionError("profile response");
        }
        runOnMainSync(profile[0]::dismiss);
    }
    private boolean textVisible(android.view.View view,String text){
        if(view instanceof android.widget.TextView&&text.contentEquals(((android.widget.TextView)view).getText()))return true;
        if(view instanceof android.view.ViewGroup){
            android.view.ViewGroup root=(android.view.ViewGroup)view;
            for(int i=0;i<root.getChildCount();i++)if(textVisible(root.getChildAt(i),text))return true;
        }
        return false;
    }
    private void checkGrid(Home home,Library app)throws Exception{
        byte[] zip=fixture();
        org.json.JSONArray songs=new org.json.JSONArray(),ids=new org.json.JSONArray();
        for(int i=0;i<6;i++){
            songs.put(new org.json.JSONObject().put("title",titles[i]).put("artist",artists[i])
                .put("id",i+1).put("bytes",zip.length).put("length",zip.length).put("setId",73+i).put("mapId",74+i));
            ids.put(i+1);
        }
        org.json.JSONArray groups=new org.json.JSONArray();
        songs.put(new org.json.JSONObject(songs.getJSONObject(0).toString()).put("id",7).put("mapId",7400));
        for(String kind:new String[]{"favorites","frequent","library","playlist","collection"})
            groups.put(new org.json.JSONObject().put("name",kind.equals("playlist")?"Night Shift":kind.equals("collection")?"osu! · Arcade":kind)
                .put("kind",kind).put("ids",kind.equals("favorites")?new org.json.JSONArray():kind.equals("collection")?new org.json.JSONArray().put(1):ids));
        byte[] db=new org.json.JSONObject().put("songs",songs).put("groups",groups).put("rate",128).toString().getBytes("UTF-8");
        WaveConnect[] connect={null};
        runOnMainSync(()->connect[0]=new WaveConnect(home,app));
        WaveConnect pc=connect[0];
        ConnectLink link=new ConnectLink("osuwave://connect/127.0.0.1/54321/"+String.format("%064x",1)+"/"+String.format("%048x",2),true);
        link.peer=new ConnectLink.Direct(){
            public byte[] read(String route,String token,int limit)throws IOException{
                if(route.equals("/list"))return db;
                if(route.startsWith("/zip/")){
                    SystemClock.sleep(250);
                    String[] path=route.split("/");
                    int from=path.length>3?Integer.parseInt(path[3]):0;
                    return java.util.Arrays.copyOfRange(zip,from,Math.min(zip.length,from+limit));
                }
                throw new IOException(route);
            }
            public void close(){}
        };
        java.lang.reflect.Field connection=WaveConnect.class.getDeclaredField("link");
        connection.setAccessible(true);connection.set(pc,link);
        java.lang.reflect.Method method=WaveConnect.class.getDeclaredMethod("readCatalog",ConnectLink.class,boolean.class,boolean.class);
        method.setAccessible(true);method.invoke(pc,link,false,true);
        until("connected",()->app.connectedPC==pc);
        java.lang.reflect.Method open=Home.class.getDeclaredMethod("chooseList");open.setAccessible(true);
        runOnMainSync(()->{try{open.invoke(home);}catch(Exception e){throw new AssertionError(e);}});
        PlaylistGrid gallery=(PlaylistGrid)field(home,"gallery");
        android.widget.TextView[] tabs=(android.widget.TextView[])field(gallery,"tabs");
        android.widget.GridView grid=(android.widget.GridView)field(gallery,"grid");
        runOnMainSync(()->tabs[1].performClick());
        android.widget.TextView[] kinds=(android.widget.TextView[])field(gallery,"kindTabs");
        until("only playlist",()->grid.getCount()==1&&grid.getChildCount()==1);
        runOnMainSync(()->grid.getChildAt(0).performClick());
        until("list with header",()->((android.widget.ListView)field(gallery,"tracks")).getCount()==7);
        android.widget.ListView trackList=(android.widget.ListView)field(gallery,"tracks");
        until("playlist heart",()->trackList.findViewWithTag("heart")!=null);
        runOnMainSync(()->trackList.findViewWithTag("heart").performClick());
        if(!app.liked(pc.item(1).stream))throw new AssertionError("playlist heart");
        runOnMainSync(()->app.select(-1));
        until("remote favorites",()->!app.busy&&app.selected==-1);
        if(((java.util.List<?>)field(home,"shown")).size()!=1)throw new AssertionError("remote heart missing");
        runOnMainSync(()->app.select(0));until("library",()->!app.busy&&app.selected==0);
        long old=app.selected;
        runOnMainSync(()->((android.view.View)field(gallery,"save")).performClick());
        until("saved copy",()->!app.busy&&app.copied("playlist/Night Shift")&&app.lists.size()==1);
        if(app.selected!=old||!app.tracks.isEmpty())throw new AssertionError("heart changed source or downloaded audio");
        runOnMainSync(gallery::onBackPressed);
        runOnMainSync(()->kinds[1].performClick());
        waitForIdleSync();
        until("collection",()->grid.getChildCount()==1);
        runOnMainSync(()->grid.getChildAt(0).performClick());
        runOnMainSync(()->((android.view.View)field(gallery,"download")).performClick());
        until("progress visible",()->app.busy&&((android.view.View)field(gallery,"clock")).isShown());
        until("transfer finished",()->!app.busy);
        if(app.tracks.size()!=6||((android.view.View)field(gallery,"clock")).isShown())
            throw new AssertionError("transfer result "+app.tracks.size()+" status="+app.status+" clock="+((android.view.View)field(gallery,"clock")).isShown());
        runOnMainSync(()->home.getWindow().getDecorView().findViewWithTag("filter-4").performClick());
        until("live tab",()->!app.busy&&app.selected==0);
        if(((java.util.List<?>)field(home,"shown")).size()!=6)throw new AssertionError("duplicate recording in PC library "+((java.util.List<?>)field(home,"shown")).size());
        Maps.Track saved=app.index.recording(pc.item(1).stream);
        if(saved==null||!app.liked(saved)||!app.liked(pc.item(7).stream))throw new AssertionError("lost download heart");
        runOnMainSync(()->{pc.save(pc.item(1).stream);app.toggleHeart(pc.item(7).stream);});
        if(app.busy||app.liked(saved))throw new AssertionError("repeat download or unlike");
        runOnMainSync(()->{app.toggleHeart(saved);app.select(-1);});
        until("downloaded favorites",()->!app.busy&&app.selected==-1);
        if(((java.util.List<?>)field(home,"shown")).size()!=1||!home.getSharedPreferences("favorites",0).getStringSet("files",java.util.Collections.emptySet()).contains(saved.file))throw new AssertionError("heart not persisted");
        runOnMainSync(()->app.select(0));until("library again",()->!app.busy&&app.selected==0);
        runOnMainSync(gallery::onBackPressed);
        runOnMainSync(()->kinds[0].performClick());waitForIdleSync();until("back",()->grid.getChildCount()==1);
        runOnMainSync(()->grid.getChildAt(0).performClick());
        captureWindow(gallery.getWindow(),"grid-detail");
        runOnMainSync(()->{gallery.onBackPressed();tabs[0].performClick();});
        until("one phone playlist",()->grid.getCount()==1&&grid.getChildCount()==1);
        runOnMainSync(()->grid.getChildAt(0).performClick());
        until("local list",()->!app.busy&&app.selected>0&&app.rows.size()==6&&app.playable(app.rows.get(0))!=null);
        runOnMainSync(()->{app.connectedPC=null;link.closed=true;});
    }
    @Override public void onStart() {
        Bundle result = new Bundle();
        try {
            Context context=getTargetContext();
            if(playlistLink!=null){
                Home h=(Home)startActivitySync(new Intent(context,Home.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
                Library app=(Library)h.getApplication();
                until("open player",()->!app.busy&&app.visible);
                checkLinked(h,app);
                result.putString("result","PASS paired desktop tracks, cover, title, live detail, profile and gallery");
                finish(Activity.RESULT_OK,result);return;
            }
            if(gridCheck){
                Home h=(Home)startActivitySync(new Intent(context,Home.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
                Library app=(Library)h.getApplication();
                until("open player",()->!app.busy&&app.visible);
                checkGrid(h,app);
                result.putString("result","PASS local Connect, tabs, collection, download progress, heart, playlist and back");
                finish(Activity.RESULT_OK,result);return;
            }
            if("inventory".equals(pullMode)){
                Home home=(Home)startActivitySync(new Intent(context,Home.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
                Library app=(Library)home.getApplication();
                until("open player",()->!app.busy&&app.visible);
                int n=app.tracks.size();
                File audio=context.getDir("music",Context.MODE_PRIVATE);
                long bytes=0;
                for(int i=1;i<=n;i++){
                    Maps.Track item=app.index.lookup.get(i+"/"+i);
                    if(item==null||new File(audio,item.file).length()<44)throw new AssertionError("Missing id "+i);
                    bytes+=new File(audio,item.file).length();
                }
                result.putString("result","INVENTORY_OK tracks="+n+" bytes="+bytes);
                finish(Activity.RESULT_OK,result);
                return;
            }
            if(transfer!=null){
                if(pull)pullCheck(context,result);else transferCheck(context,result);
                finish(Activity.RESULT_OK,result);
                return;
            }
            if(verifyUpgrade){
                checkUpgrade(context);
                result.putString("result","UPGRADE_OK");
                finish(Activity.RESULT_OK,result);
                return;
            }
            SharedPreferences prefs=context.getSharedPreferences("wave",0);
            if(!"ru".equals(Words.preferred(android.os.LocaleList.forLanguageTags("uk-UA,ru-RU,en-US")).getLanguage())
                    ||!"en".equals(Words.preferred(android.os.LocaleList.forLanguageTags("en-GB,ru-RU")).getLanguage())
                    ||!"en".equals(Words.preferred(android.os.LocaleList.forLanguageTags("ko-KR")).getLanguage()))
                throw new AssertionError("Preferred supported language");
            prefs.edit().remove("language").apply();
            Words.init(context);
            if(!Words.language().equals(Words.t(R.string.system_language)))throw new AssertionError("System by default");
            String[] labels={"","Language","Язык","言語","语言","Idioma","Langue","Idioma","Sprache"};
            for(int i=1;i<Words.codes.length;i++){
                prefs.edit().putString("language",Words.codes[i]).apply();
                Words.init(context);
                if(!labels[i].equals(Words.t(R.string.language)))throw new AssertionError(Words.codes[i]);
            }
            prefs.edit().putString("language","en").apply();
            Words.init(context);
            if(!"Sign in with osu!".equals(Words.t(R.string.sign_in)))throw new AssertionError("English");
            android.net.Uri map=android.net.Uri.parse("content://provider/test.osz");
            Intent share=new Intent(Intent.ACTION_SEND).putExtra(Intent.EXTRA_STREAM,map);
            share.setClipData(ClipData.newRawUri("map",map));
            if(!Home.sharedFiles(share).equals(java.util.Collections.singletonList(map)))throw new AssertionError("shared duplicate");
            android.net.Uri next=android.net.Uri.parse("content://provider/next.osz");
            share.setAction(Intent.ACTION_SEND_MULTIPLE).putParcelableArrayListExtra(Intent.EXTRA_STREAM,
                new java.util.ArrayList<>(java.util.Arrays.asList(map,next,android.net.Uri.parse("file:///private.osz"))));
            if(!Home.sharedFiles(share).equals(java.util.Arrays.asList(map,next)))throw new AssertionError("multiple shared maps");
            if(!BrowserLogin.callback(android.net.Uri.parse("osuwave://oauth/callback?code=example"))||
               BrowserLogin.callback(android.net.Uri.parse("osuwave://another/callback")))throw new AssertionError("return");
            prefs.edit().putString("language","ru").apply();
            Words.init(context);
            org.json.JSONArray gallery=new org.json.JSONArray(Maps.text(()->context.getAssets().open("gallery.json"),2*Maps.MB));
            int total=0;
            for(int i=0;i<gallery.length();i++){
                org.json.JSONArray works=gallery.getJSONObject(i).getJSONArray("works");
                for(int j=0;j<works.length();j++){
                    org.json.JSONArray work=works.getJSONArray(j);
                    if(!Appearance.allowed(work.optString(1))&&!Appearance.allowed(work.optString(0)))throw new AssertionError("art");
                    total++;
                }
            }
            if(total<836)throw new AssertionError("catalog");
            result.putString("wave_gallery","art="+total);
            Home activity = (Home)startActivitySync(new Intent(getTargetContext(),Home.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
            Library app = (Library)activity.getApplication();
            until("launch",() -> !app.busy && app.visible);
            if(fix4){
                float[] level={.7f};int[] pauses={0};
                android.media.AudioFocusRequest request=MusicFocus.request(quiet->level[0]=MusicFocus.scaled(.7f,quiet),()->pauses[0]++);
                if(request.willPauseWhenDucked())throw new AssertionError("Automatic ducking disabled");
                android.media.AudioManager.OnAudioFocusChangeListener listener=MusicFocus.listener(quiet->level[0]=MusicFocus.scaled(.7f,quiet),()->pauses[0]++);
                listener.onAudioFocusChange(-3);listener.onAudioFocusChange(-3);
                if(Math.abs(level[0]-.14f)>.001||pauses[0]!=0)throw new AssertionError("notification");
                listener.onAudioFocusChange(1);
                if(level[0]!=.7f||MusicFocus.scaled(0,true)!=0)throw new AssertionError("restore");
                listener.onAudioFocusChange(-2);listener.onAudioFocusChange(1);
                if(pauses[0]!=1)throw new AssertionError("call");
                MusicFocus.Ramp ramp=new MusicFocus.Ramp(()->{});
                runOnMainSync(()->{ramp.set(true);ramp.set(true);});
                until("quiet",()->Math.abs(ramp.level(.7f)-.14f)<.001);
                runOnMainSync(()->{ramp.set(false);ramp.set(true);ramp.set(false);});
                until("restore changed volume",()->ramp.level(.35f)==.35f&&ramp.level(0)==0);
                File good=new File(activity.getCacheDir(),"fix4.osz");
                try(ZipOutputStream zip=new ZipOutputStream(new FileOutputStream(good))){
                    zip.putNextEntry(new ZipEntry("map.osu"));
                    zip.write(("osu file format v14\\n[General]\\nAudioFilename: test.wav\\n[Metadata]\\nTitle: Fix4\\nArtist: Test\\nBeatmapSetID: 42\\nBeatmapID: 99").replace("\\n","\n").getBytes("UTF-8"));
                    zip.closeEntry();
                    zip.putNextEntry(new ZipEntry("test.wav"));
                    zip.write(new byte[4096]);zip.closeEntry();
                }
                File mixed=new File(activity.getCacheDir(),"fix4.zip");
                try(ZipOutputStream zip=new ZipOutputStream(new FileOutputStream(mixed))){
                    zip.putNextEntry(new ZipEntry("Songs/broken.osz"));zip.write(new byte[8]);zip.closeEntry();
                    zip.putNextEntry(new ZipEntry("Songs/map.osz"));
                    zip.write(java.nio.file.Files.readAllBytes(good.toPath()));zip.closeEntry();
                }
                int initial=app.tracks.size();
                Maps.Batch batch=new Maps.Batch();
                runOnMainSync(()->{app.importBatch=batch;app.work(()->app.importArchive(()->new FileInputStream(mixed),"1/2",true,app.selected));});
                until("import map",()->!app.busy);
                if(batch.added.size()!=1||batch.errors.size()!=1)throw new AssertionError("mixed import "+batch.added.size()+"/"+batch.errors.size());
                runOnMainSync(()->app.work(()->app.importArchive(()->new FileInputStream(good),"2/2",false,app.selected)));
                until("repeat map",()->!app.busy);
                if(app.tracks.size()!=initial+1)throw new AssertionError("duplicate or missing import");
                result.putString("result","PASS Fix 4 focus, import, repeat, tablet="+(activity.tablet!=null));finish(Activity.RESULT_OK,result);return;
            }
            if(catalogCheck){
                java.lang.reflect.Field status=Home.class.getDeclaredField("catalogStatus"),spinner=Home.class.getDeclaredField("librarySpinner"),opening=Home.class.getDeclaredField("openingSaved");
                status.setAccessible(true);spinner.setAccessible(true);opening.setAccessible(true);
                android.widget.TextView label=(android.widget.TextView)status.get(activity);
                android.view.View wheel=(android.view.View)spinner.get(activity);
                opening.setBoolean(activity,true);
                runOnMainSync(()->{
                    activity.catalogLoading(true);activity.catalogStep(500,8350);
                    if(!label.getText().toString().contains("500 / 8350"))throw new AssertionError("count");
                    activity.catalogReady(false);
                    if(wheel.getVisibility()!=android.view.View.GONE||label.getVisibility()!=android.view.View.GONE)throw new AssertionError("stale spinner");
                });
                Room sample=new Room(activity,app);
                java.lang.reflect.Field profile=Room.class.getDeclaredField("account"),dialog=Room.class.getDeclaredField("dialog");
                profile.setAccessible(true);dialog.setAccessible(true);
                profile.set(sample,new org.json.JSONObject().put("id",1234567).put("username","Sample"));
                runOnMainSync(sample::show);
                captureSettings((Dialog)dialog.get(sample),"profile140");
                runOnMainSync(sample::destroy);
                runOnMainSync(()->activity.getWindow().getDecorView().findViewWithTag("filter-0").performClick());
                captureWindow(activity.getWindow(),"filters142");
                PlaylistGrid[] sheet=new PlaylistGrid[1];
                runOnMainSync(()->{sheet[0]=new PlaylistGrid(activity,app,id->{},()->{});sheet[0].show();});
                captureWindow(sheet[0].getWindow(),"lists142");
                runOnMainSync(sheet[0]::dismiss);
                result.putString("result","PASS catalog count and interrupted saved list, tablet="+(activity.tablet!=null));finish(Activity.RESULT_OK,result);return;
            }
            if(screensOnly && !showUpdate){
                capture("intro");
                for(int variant:new int[]{1,2,0}){
                    runOnMainSync(()->{
                        prefs.edit().putBoolean("vinylStyle",true).putInt("introStyle",variant).apply();
                        activity.design.resetIntro();activity.refresh();
                    });
                    capture(new String[]{"Vinyl-start","Vinyl-outline","Vinyl-soft"}[variant]);
                }
                runOnMainSync(()->{
                    prefs.edit().putBoolean("vinylStyle",false).apply();
                    activity.design.resetIntro();activity.refresh();
                });
            }
            byte[] data = fixture();
            if(fix5){
                org.json.JSONArray sample=new org.json.JSONArray("[{\"trackName\":\"A\",\"artistName\":\"Other\",\"plainLyrics\":\"unrelated\"},{\"trackName\":\"A\",\"artistName\":\"Band\",\"syncedLyrics\":\"[00:02.30] test\"}]");
                if(!"[00:02.30] test".equals(LyricsLookup.match(sample,"band",LyricsLookup.simplified("A (TV Size)")))||
                   LyricsLookup.match(sample,"Band","A (Remix)")!=null)throw new AssertionError("lyrics match");
                runOnMainSync(()->app.work(()->app.importArchive(()->new ByteArrayInputStream(data),"1/1",false,0)));
                until("songs",()->!app.busy&&app.tracks.size()>1);
                java.util.List<Maps.Track> rows=new java.util.ArrayList<>(app.tracks.values());
                runOnMainSync(()->activity.playTracks(rows,0));
                until("started",()->app.player!=null&&app.player.ready&&app.player.playing);
                Player p=app.player;
                if(outline){
                    java.util.ArrayList<LyricsPage.Line> lines=LyricsPage.parse("[00:05.40]B\n[00:02.03]<00:02.03>A <00:02.40>BC");
                    if(lines.size()!=2||lines.get(0).time!=2030||lines.get(0).end(2100,5400)!=2)throw new AssertionError("lrc");
                    runOnMainSync(()->{p.seek(p.duration()/3);if(!p.playing)p.toggle();activity.getSharedPreferences("wave",0).edit().putBoolean("showRecord",false).apply();});
                    if(!"日常と地球の額縁".equals(LyricsLookup.simplified("日常と地球の額縁 (wowaka x 初音ミク Edit)")))throw new AssertionError("Edit lookup");
                    checkGraphite(activity,app);
                    Dialog[] opened=new Dialog[1];
                    runOnMainSync(()->{opened[0]=new PlaylistGrid(activity,app,n->{},()->{});opened[0].show();});
                    capture("graphite-empty");
                    runOnMainSync(()->{
                        android.view.View v=opened[0].getWindow().getDecorView(),bar=v.findViewWithTag("tablet-mini");
                        if(bar.isShown()&&bar.getY()<v.getHeight()*.65f)throw new AssertionError("mini island floats");
                        opened[0].dismiss();activity.appearance.show();
                    });
                    opened[0]=(Dialog)field(activity.appearance,"dialog");
                    captureSettings(opened[0],"graphite-appearance");
                    runOnMainSync(()->{opened[0].dismiss();opened[0]=ProfilePage.open(activity,"Wave",1,n->{});});
                    captureSettings(opened[0],"outline-profile");
                    runOnMainSync(()->{
                        opened[0].dismiss();
                        activity.getSharedPreferences("localLyrics",0).edit().putString(p.track.file,"[00:00.00]First line\n[00:01.00]Second line\n[00:02.00]テスト · проверка").apply();
                        opened[0]=LyricsPage.open(activity,p,java.util.concurrent.Executors.newSingleThreadExecutor());
                    });
                    captureSettings(opened[0],"outline-lyrics");
                    if(activity.tablet==null)capture("edge-lyrics");else captureBoth(activity.getWindow(),opened[0],"edge-lyrics");
                    if(activity.tablet!=null&&opened[0].getWindow().getDecorView().getWidth()>activity.getWindow().getDecorView().getWidth()*.55f)
                        throw new AssertionError("lyrics not docked");
                    runOnMainSync(()->opened[0].getWindow().getDecorView().findViewWithTag("lyrics-settings").performClick());
                    if(activity.tablet==null)capture("edge-lyrics-tools");else captureBoth(activity.getWindow(),opened[0],"edge-lyrics-tools");
                    runOnMainSync(()->{opened[0].dismiss();activity.design.settings();opened[0]=activity.design.panel;});
                    captureSettings(opened[0],"edge-settings");
                    runOnMainSync(()->{opened[0].dismiss();opened[0]=SeekArt.show(activity);});
                    captureSettings(opened[0],"edge-markers");
                    if(activity.tablet!=null){
                        runOnMainSync(()->{
                            opened[0].dismiss();
                            activity.getSharedPreferences("wave",0).edit().putBoolean("liveContour",true).apply();
                            activity.tablet.spectrumChanged();activity.tablet.expand();opened[0]=activity.tablet.full;
                        });
                        captureSettings(opened[0],"edge-theater");
                        android.view.View visual=(android.view.View)field(activity.tablet,"visualButton");
                        runOnMainSync(visual::performClick);
                        captureSettings(opened[0],"edge-wave");
                        runOnMainSync(()->LyricsPage.open(activity,p,java.util.concurrent.Executors.newSingleThreadExecutor()));
                        captureBoth(opened[0].getWindow(),activity.tablet.lyricsPanel,"edge-theater-lyrics");
                        runOnMainSync(()->activity.tablet.lyricsPanel.dismiss());
                    }
                    runOnMainSync(()->{
                        opened[0].dismiss();opened[0]=new PlaylistEditor(activity,app,p.track,()->{});opened[0].show();
                    });
                    captureSettings(opened[0],"outline-editor");
                    runOnMainSync(()->{
                        android.view.View v=opened[0].getWindow().getDecorView();
                        ((android.widget.EditText)v.findViewWithTag("playlistName")).setText("Outline");
                        v.findViewWithTag("playlistSave").performClick();
                    });
                    until("saved playlist",()->!app.busy&&app.lists.containsValue("Outline")&&app.rows.size()==1);
                    java.util.ArrayList<Maps.Track> sampleTracks=new java.util.ArrayList<>(app.tracks.values());
                    int sampleIndex=0;
                    for(String title:new String[]{"Night Shift","Focus","After Hours"}){
                        Maps.Track sampleTrack=sampleTracks.get(++sampleIndex%sampleTracks.size());
                        runOnMainSync(()->app.createPlaylist(title,java.util.Collections.singletonList(sampleTrack),null));
                        until("test list",()->!app.busy&&app.lists.containsValue(title));
                    }
                    runOnMainSync(()->{opened[0]=new PlaylistGrid(activity,app,n->{},()->{});opened[0].show();});
                    capture("graphite-playlists");
                    runOnMainSync(opened[0]::dismiss);
                    org.json.JSONArray demoSongs=new org.json.JSONArray();
                    for(int i=0;i<3;i++){
                        Maps.Track sampleTrack=sampleTracks.get(i%sampleTracks.size());
                        demoSongs.put(new org.json.JSONObject().put("set",MapArt.set(sampleTrack)).put("map",MapArt.map(sampleTrack)).put("title",sampleTrack.title).put("artist",sampleTrack.artist).put("plays",21-i*4));
                    }
                    org.json.JSONObject annual=new org.json.JSONObject().put("wrapped",new org.json.JSONObject().put("2026",new org.json.JSONObject()
                        .put("seconds",4020).put("plays",68).put("top",demoSongs)));
                    runOnMainSync(()->opened[0]=Recap.show(activity,app,annual));
                    YearPoster poster=opened[0].getWindow().getDecorView().findViewWithTag("annual-poster");
                    for(boolean dark:new boolean[]{false,true}){
                        runOnMainSync(()->((android.widget.Switch)opened[0].getWindow().getDecorView().findViewWithTag("posterSkin")).setChecked(dark));
                        java.util.concurrent.atomic.AtomicReference<String> resultTitle=new java.util.concurrent.atomic.AtomicReference<>();
                        for(int retry=0;retry<60;retry++){
                            runOnMainSync(()->resultTitle.set(poster.getTitle()));
                            if(("ready-"+dark).equals(resultTitle.get())||String.valueOf(resultTitle.get()).startsWith("error "))break;
                            SystemClock.sleep(175);
                        }
                        if(!("ready-"+dark).equals(resultTitle.get()))throw new AssertionError("Poster "+resultTitle.get());
                        if(activity.tablet==null)capture("graphite-wrapped-"+dark);else captureSettings(opened[0],"graphite-wrapped-"+dark);
                        java.util.concurrent.CountDownLatch latch=new java.util.concurrent.CountDownLatch(1);
                        boolean[] png={false};
                        runOnMainSync(()->poster.export(f->{png[0]=f!=null&&f.length()>1000;if(f!=null)f.delete();latch.countDown();}));
                        if(!latch.await(12,java.util.concurrent.TimeUnit.SECONDS)||!png[0])throw new AssertionError("Wrapped export "+dark);
                    }
                    runOnMainSync(opened[0]::dismiss);
                    java.lang.reflect.Field roomSheet=Room.class.getDeclaredField("dialog");
                    roomSheet.setAccessible(true);
                    runOnMainSync(activity::openRoom);
                    Dialog lobby=(Dialog)roomSheet.get(activity.room);
                    captureSettings(lobby,"solid-lobby");
                    java.lang.reflect.Field user=Room.class.getDeclaredField("account");user.setAccessible(true);
                    Room testRoom=new Room(activity,app);user.set(testRoom,new org.json.JSONObject().put("id",1).put("username","Fixture"));
                    runOnMainSync(()->{
                        lobby.dismiss();testRoom.show();
                        Dialog dialog=(Dialog)field(testRoom,"dialog");
                        android.view.View root=dialog.getWindow().getDecorView();
                        android.widget.EditText input=root.findViewWithTag("roomCode");
                        root.findViewWithTag("roomJoin").performClick();
                        if(input.getError()==null)throw new AssertionError("missing invitation prompt");
                        input.setText("invalid");
                        root.findViewWithTag("roomJoin").performClick();
                        if(!testRoom.connected())throw new AssertionError("join did not start");
                    });
                    until("invalid room code",()->!testRoom.connected());
                    runOnMainSync(()->{
                        Dialog dialog=(Dialog)field(testRoom,"dialog");
                        android.view.View root=dialog.getWindow().getDecorView();
                        if(!"invalid".contentEquals(((android.widget.EditText)root.findViewWithTag("roomCode")).getText()))throw new AssertionError("lost room code");
                        root.findViewWithTag("roomCreate").performClick();
                        if(!testRoom.connected())throw new AssertionError("create did not start");
                        testRoom.destroy();
                        LocalMix.open(activity,p);
                    });
                    until("mix ready",()->activity.mix!=null&&activity.mix.position(0)>=0&&activity.mix.position(1)>=0);
                    Object[] lanes=(Object[])field(activity.mix,"channels");
                    until("two waveforms",()->hasWave(lanes[0])&&hasWave(lanes[1]));
                    runOnMainSync(()->activity.mix.sheet.getWindow().getDecorView().findViewWithTag("mixSong1").performClick());
                    waitForIdleSync();
                    runOnMainSync(()->{
                        Dialog pick=(Dialog)field(activity.mix,"choosing");
                        android.widget.ListView choices=pick.getWindow().getDecorView().findViewWithTag("mixChoices");
                        int n=choices.getCount()-1;
                        choices.performItemClick(choices.getChildAt(n),n,n);
                    });
                    until("wave B after selection",()->hasWave(lanes[0])&&hasWave(lanes[1])&&activity.mix.position(1)>=0);
                    runOnMainSync(()->{
                        android.view.View v=activity.mix.sheet.getWindow().getDecorView();
                        v.findViewWithTag("mixLink").performClick();v.findViewWithTag("mixZoom").performClick();
                        if(!v.findViewWithTag("mixCenter").isSelected())throw new AssertionError("Link not centered");
                        android.view.View lane=v.findViewWithTag("mixSeek0");
                        long now=android.os.SystemClock.uptimeMillis();
                        for(int action:new int[]{0,1}){
                            android.view.MotionEvent e=android.view.MotionEvent.obtain(now,now+action*100,action,lane.getWidth()*(action==0?.5f:.25f),lane.getHeight()/2f,0);
                            lane.dispatchTouchEvent(e);e.recycle();
                        }
                    });
                    until("linked seek",()->activity.mix.position(0)>400&&Math.abs(activity.mix.position(0)-activity.mix.position(1))<100);
                    captureSettings(activity.mix.sheet,"solid-mix");
                    runOnMainSync(()->activity.mix.toggle());
                    until("paired playback",()->activity.mix.position(0)>4200&&activity.mix.position(1)>4200&&!p.playing);
                    java.lang.reflect.Field channels=LocalMix.class.getDeclaredField("channels");
                    channels.setAccessible(true);
                    Object channel=((Object[])channels.get(activity.mix))[1];
                    java.lang.reflect.Method fail=LocalMix.class.getDeclaredMethod("decoderError",channel.getClass(),int.class);
                    fail.setAccessible(true);
                    java.lang.reflect.Field retry=LocalMix.class.getDeclaredField("retried");retry.setAccessible(true);
                    if(!retry.getBoolean(activity.mix)){
                        runOnMainSync(()->{
                            try{fail.invoke(activity.mix,channel,-2147483646);}
                            catch(Exception error){throw new AssertionError(error);}
                        });
                    }
                    until("decoder recovery",()->activity.mix.position(0)>5000&&activity.mix.position(1)>5000&&!p.playing);
                    runOnMainSync(()->{activity.mix.close();p.stopSelf();});
                    result.putString("result","PASS tools, profile, karaoke, playlist, linked mashup, tablet="+(activity.tablet!=null));finish(Activity.RESULT_OK,result);return;
                }
                if(seasonCheck){
                    for(String phase:new String[]{"before","snow","return"}){
                        runOnMainSync(()->{
                            prefs.edit().putInt("snowEffect","snow".equals(phase)?1:0).putBoolean("stringLights",false).apply();
                            activity.season();
                            p.seek(0);
                        });
                        sample(app,phase,result);
                    }
                    runOnMainSync(p::stopSelf);
                    result.putString("result","V3_OK winter load");
                    finish(Activity.RESULT_OK,result);return;
                }
                runOnMainSync(()->{
                    android.view.View root=activity.getWindow().getDecorView(),all=root.findViewWithTag("filter-0");
                    if(!all.isSelected())throw new AssertionError("all tracks");
                    android.view.ViewGroup content=root.findViewById(android.R.id.content);
                    android.view.View library=((android.view.ViewGroup)content.getChildAt(0)).getChildAt(0);
                    if(!library.isShown()||library.getBackground()==null)throw new AssertionError("Library background after welcome");
                    android.widget.TextView brand=root.findViewWithTag("home-brand");
                    if(brand==null||brand.getWidth()==0||brand.getLayout()==null||brand.getLayout().getEllipsisCount(0)!=0)
                        throw new AssertionError("Clipped header");
                    if(root.findViewWithTag(Integer.valueOf(8))!=null)throw new AssertionError("Inactive mode controls created");
                    android.view.ViewGroup banner=root.findViewWithTag("roomBanner");
                    if(banner==null||banner.getChildCount()!=0)throw new AssertionError("Room controls created early");
                    activity.roomCaption(false,true);
                    activity.roomCaption(true,false);
                    if(banner.getChildCount()!=1)throw new AssertionError("Duplicate room banner");
                    android.graphics.drawable.Drawable background=all.getBackground();
                    activity.refresh();
                    if(background!=all.getBackground())throw new AssertionError("redundant tab redraw");
                    all.performClick();
                    android.view.View mania=root.findViewWithTag(Integer.valueOf(8));
                    if(mania==null||mania.getVisibility()!=0)throw new AssertionError("mode strip");
                    mania.performClick();
                    if(!mania.isSelected())throw new AssertionError("mania");
                    ((android.view.View)mania.getParent()).findViewWithTag(Integer.valueOf(0)).performClick();
                    if(mania.isSelected())throw new AssertionError("clear mode");
                    all.performClick();
                });
                final android.app.Dialog[] page={null};
                java.lang.reflect.Field localBank=TrackOptions.class.getDeclaredField("localHits");
                java.lang.reflect.Field streamId=RoomHits.class.getDeclaredField("lastStream");
                localBank.setAccessible(true);streamId.setAccessible(true);
                Runnable checkHits=()->{
                    try{until("local hit stream",()->{
                        try{Object bank=localBank.get(p.options);return bank!=null&&streamId.getInt(bank)>0;}
                        catch(Exception e){throw new AssertionError(e);}
                    });}catch(Exception e){throw new AssertionError(e);}
                };
                Runnable toggleHit=()->{
                    runOnMainSync(()->page[0]=activity.sleeve.speedSheet(p));
                    try{until("timing ready",()->page[0].getWindow().getDecorView().findViewWithTag("localHits").isEnabled());}
                    catch(Exception e){throw new AssertionError(e);}
                    runOnMainSync(()->{page[0].getWindow().getDecorView().findViewWithTag("localHits").performClick();page[0].dismiss();});
                };
                toggleHit.run();
                checkHits.run();
                runOnMainSync(p::pause);
                if(localBank.get(p.options)!=null)throw new AssertionError("hits paused");
                runOnMainSync(p::toggle);
                checkHits.run();
                runOnMainSync(()->{
                    p.rate(1.5f,false);p.options.remember();
                    if(p.options.saveLoop(1000,1200)||!p.options.saveLoop(2000,4000))throw new AssertionError("loop bounds");
                });
                until("loop seek",()->p.position()>2040&&p.position()<3999);
                until("loop tail",()->p.position()>3300);
                until("loop return",()->p.position()>=1950&&p.position()<3000);
                runOnMainSync(()->p.move(1));
                until("clean next",()->p.ready&&p.speed==1&&p.options.loopEnd()==0);
                if(localBank.get(p.options)!=null)throw new AssertionError("hits leaked");
                runOnMainSync(()->p.move(-1));
                until("restored",()->p.ready&&p.speed==1.5f&&!p.preserve&&p.options.loopEnd()==4000&&p.position()>=1900);
                checkHits.run();
                runOnMainSync(()->{
                    app.activeRoom=new Room(activity,app);
                    p.roomChanged();
                    p.move(1);
                });
                until("room other",()->p.ready&&p.track==rows.get(1));
                runOnMainSync(()->p.move(-1));
                until("room no local loop",()->p.ready&&p.track==rows.get(0)&&p.speed==1&&p.options.loopEnd()==0);
                if(localBank.get(p.options)!=null)throw new AssertionError("local sounds in room");
                runOnMainSync(()->p.seek(9200));
                until("room position",()->p.position()>9000);
                runOnMainSync(()->{app.activeRoom=null;p.roomChanged();});
                if(p.position()<9000||p.options.loopEnd()!=0||p.speed!=1.5f||p.preserve)throw new AssertionError("local controls after hosting");
                checkHits.run();
                toggleHit.run();
                if(localBank.get(p.options)!=null)throw new AssertionError("hits disabled");
                runOnMainSync(()->{p.options.saveLoop(2000,4000);page[0]=activity.sleeve.speedSheet(p);});
                capture("v3-loop");
                runOnMainSync(()->{page[0].dismiss();p.options.clearLoop();p.options.clearRate();p.seek(10000);});
                until("clear",()->p.options.loopEnd()==0&&p.position()>9000&&p.speed==1);
                org.json.JSONArray groups=new org.json.JSONArray(SeekArt.read(activity,"markers.json"));
                java.util.HashSet<String> ids=new java.util.HashSet<>();
                for(int i=0;i<groups.length();i++){
                    org.json.JSONArray items=groups.getJSONObject(i).getJSONArray("items");
                    for(int j=0;j<items.length();j++){
                        String id=items.getJSONObject(j).getString("id");
                        if(!ids.add(id)||!id.equals("line")&&SeekArt.decode(activity,id,true)==null)throw new AssertionError("marker "+id);
                    }
                }
                if(ids.size()!=54)throw new AssertionError("markers "+ids.size());
                runOnMainSync(()->page[0]=SeekArt.show(activity));
                capture("v3-markers");
                runOnMainSync(()->{
                    android.view.View v=page[0].getWindow().getDecorView().findViewWithTag("pekora");
                    if(v==null||!v.performClick())throw new AssertionError("Pekora");
                    if(activity.tablet==null)activity.sleeve.expand();
                });
                until("persist",()->"pekora".equals(prefs.getString("seekMarker","")));
                capture("v3-player");
                runOnMainSync(()->{if(activity.tablet==null)activity.sleeve.dialog.dismiss();page[0]=Community.show(activity);});
                SystemClock.sleep(1200);
                final String[] rendered={null};
                runOnMainSync(()->{
                    android.webkit.WebView web=page[0].getWindow().getDecorView().findViewWithTag("communityBrowser");
                    web.evaluateJavascript("document.querySelectorAll('nav button').length",v->rendered[0]=v);
                });
                until("community tabs",()->"7".equals(rendered[0]));
                capture("v3-community");
                runOnMainSync(()->{
                    page[0].dismiss();
                    prefs.edit().putBoolean("spinRecord",true).putBoolean("stringLights",true).apply();
                    activity.now();
                });
                Season.Budget budget=new Season.Budget();
                budget.sample(1,1);budget.sample(1001,701);
                if(budget.fps(1002)!=15)throw new AssertionError("snow under load");
                budget.sample(2001,1051);
                if(budget.fps(2002)!=20)throw new AssertionError("snow medium load");
                budget.sample(3001,1101);
                if(budget.fps(3002)!=30)throw new AssertionError("restore snow");
                budget.reset();
                for(int n=1;n<=3;n++){
                    final int type=n;
                    runOnMainSync(()->{prefs.edit().putInt("snowEffect",type).apply();activity.season();});
                    until("winter enabled",()->activity.getWindow().getDecorView().findViewWithTag("season")!=null);
                    SystemClock.sleep(210);
                    if(n==2)capture("v3-winter");
                }
                runOnMainSync(()->{
                    prefs.edit().remove("spinRecord").remove("stringLights").remove("snowEffect").apply();
                    activity.season();
                    if(activity.getWindow().getDecorView().findViewWithTag("season")!=null)throw new AssertionError("season disposal");
                    LocalMix.open(activity,p);
                });
                until("two decks prepared",()->activity.mix!=null&&activity.mix.position(0)>=0&&activity.mix.position(1)>=0);
                runOnMainSync(()->activity.mix.sheet.getWindow().getDecorView().findViewWithTag("mixPlay").performClick());
                until("playing together",()->activity.mix.position(0)>350&&activity.mix.position(1)>350&&!p.playing);
                capture("v3-mix");
                runOnMainSync(()->activity.mix.pause());
                int pos=activity.mix.position(0);
                SystemClock.sleep(350);
                if(Math.abs(pos-activity.mix.position(0))>100)throw new AssertionError("mix pause");
                runOnMainSync(()->{activity.mix.close();p.toggle();});
                until("return to player",()->activity.mix==null&&p.playing);
                android.content.SharedPreferences test=activity.getSharedPreferences("isolatedStats",0);
                long epoch=java.time.Instant.parse("2027-01-01T00:00:00Z").toEpochMilli();
                test.edit().putInt("lifetime",726).apply();
                Recap.add(test,rows.get(0),epoch-450000,epoch+450000,true);
                Recap.add(test,rows.get(0),epoch+86400000,epoch+86401000,false);
                if(test.getInt("lifetime",0)!=727||test.getLong("winter",0)!=900000||test.getLong("ms/2026",0)!=450000||
                   test.getLong("ms/2027",0)!=451000||test.getInt("plays/2027",0)!=1)throw new AssertionError("wrapped rollover");
                runOnMainSync(()->page[0]=Recap.show(activity,app));
                capture("v3-recap");
                for(String f:ProfileStyle.frames)if(ProfileStyle.icon(activity,f)==null)throw new AssertionError(f);
                if(ProfileStyle.frames.length!=30)throw new AssertionError("frame count");
                runOnMainSync(()->{
                    page[0].dismiss();
                    page[0]=ProfileStyle.editor(activity,new org.json.JSONObject(),(s,callback)->{throw new AssertionError("unexpected save");});
                });
                capture("v3-frames");
                runOnMainSync(()->{page[0].dismiss();p.stopSelf();});
                result.putString("result","V3_OK recap "+(activity.tablet==null?"phone":"tablet")+" local hits+host return+loops+mods+54 markers+community+winter+lyrics+mashup");
                finish(Activity.RESULT_OK,result);return;
            }
            if(coverCheck){
                android.graphics.Bitmap picture=android.graphics.Bitmap.createBitmap(1600,900,android.graphics.Bitmap.Config.ARGB_8888);
                picture.eraseColor(0xffcc6699);
                ByteArrayOutputStream png=new ByteArrayOutputStream();
                picture.compress(android.graphics.Bitmap.CompressFormat.PNG,100,png);
                byte[] original=png.toByteArray();
                java.util.Map<String,Maps.Source> files=new java.util.HashMap<>();
                files.put("bg.png",()->new ByteArrayInputStream(original));
                files.put("song.wav",()->new ByteArrayInputStream("sound".getBytes()));
                files.put("a.osu",()->new ByteArrayInputStream(("[General]\nAudioFilename: song.wav\n[Events]\n0,0,\"bg.png\",0,0").getBytes()));
                File dir=new File(app.getCacheDir(),"test-"+System.nanoTime());
                if(!dir.mkdir())throw new AssertionError();
                Maps.Track track=Maps.charts(files,dir,Library.chartArt,new Maps.ImportReport()).get(0);
                File saved=Library.background(dir,track.file);
                if(saved==null||!java.util.Arrays.equals(original,java.nio.file.Files.readAllBytes(saved.toPath())))throw new AssertionError("Original bytes");
                files.put("song.wav",()->new ByteArrayInputStream("compact".getBytes()));
                files.put("a.osu",()->new ByteArrayInputStream(("[General]\nWaveCompact:1\nAudioFilename: song.wav\n[Events]\n0,0,\"bg.png\",0,0").getBytes()));
                Maps.Track compact=Maps.charts(files,dir,Library.chartArt,new Maps.ImportReport()).get(0);
                if(Library.background(dir,compact.file)!=null)throw new AssertionError("Compact export");
                ByteArrayOutputStream tiny=new ByteArrayOutputStream();
                android.graphics.Bitmap.createScaledBitmap(picture,320,180,true).compress(android.graphics.Bitmap.CompressFormat.PNG,100,tiny);
                Library.chartArt.original(()->new ByteArrayInputStream(tiny.toByteArray()),new File(dir,compact.file+".jpg"));
                if(Library.background(dir,compact.file)!=null)throw new AssertionError("Thumbnail export");
                File download=new File(dir,"received.part");
                java.nio.file.Files.write(download.toPath(),original);
                if(!Library.adoptBackground(dir,compact.file,download)||
                    !java.util.Arrays.equals(original,java.nio.file.Files.readAllBytes(Library.background(dir,compact.file).toPath()))
                    ||Library.adoptBackground(dir,compact.file,download))throw new AssertionError("Connect background");
                runOnMainSync(()->{
                    Capsule originalStyle=new Capsule(activity),island=new Capsule(activity);
                    android.graphics.Bitmap sheet=android.graphics.Bitmap.createBitmap(1296,480,android.graphics.Bitmap.Config.ARGB_8888);
                    sheet.eraseColor(0xff41414b);
                    android.graphics.Canvas canvas=new android.graphics.Canvas(sheet);
                    for(int mode=1;mode<=3;mode++)for(int size=0;size<=2;size++){
                        island.layout=mode;island.size=size;island.save();
                        Capsule restored=new Capsule(activity);
                        if(restored.design()!=mode||restored.size!=size)throw new AssertionError("Island settings");
                        android.view.View bar=restored.compact(activity,null,true);
                        int w=Home.dp(activity,restored.compactWidth()),h=Home.dp(activity,restored.compactHeight());
                        bar.measure(android.view.View.MeasureSpec.makeMeasureSpec(w,1073741824),android.view.View.MeasureSpec.makeMeasureSpec(h,1073741824));
                        bar.layout(0,0,w,h);
                        android.view.View toggle=bar.findViewWithTag("toggle"),grip=bar.findViewWithTag("grip");
                        if(toggle.getRight()!=w||toggle.getWidth()!=h||toggle.getLeft()!=grip.getRight())throw new AssertionError("Island controls");
                        canvas.save();canvas.translate((mode-1)*432+216,80+size*160);
                        float scale=3f/activity.getResources().getDisplayMetrics().density;
                        canvas.scale(scale,scale);canvas.translate(-w/2f,-h/2f);bar.draw(canvas);canvas.restore();
                    }
                    originalStyle.save();
                    try(FileOutputStream file=new FileOutputStream(new File(activity.getExternalFilesDir(null),"islands.png"))){
                        sheet.compress(android.graphics.Bitmap.CompressFormat.PNG,100,file);
                    }catch(IOException e){throw new AssertionError(e);}
                    WaveUI.PlayerCover view=new WaveUI.PlayerCover(activity);
                    android.widget.FrameLayout layout=WaveUI.deck(activity,view,300);
                    view.setImageBitmap(picture);
                    int exact=android.view.View.MeasureSpec.EXACTLY;
                    for(boolean fit:new boolean[]{false,true,false}){
                        prefs.edit().putBoolean("originalCover",fit).apply();
                        WaveUI.styleDeck(activity,layout,view,300);
                        layout.measure(android.view.View.MeasureSpec.makeMeasureSpec(420,exact),android.view.View.MeasureSpec.makeMeasureSpec(300,exact));
                        if(view.getMeasuredWidth()!=(fit?420:300)||view.getMeasuredHeight()!=(fit?236:300))throw new AssertionError("Aspect ratio");
                    }
                });
                result.putString("result","PASS 9 island layouts, settings, PNG exact bytes, fit and square");finish(Activity.RESULT_OK,result);return;
            }
            if(islandCheck){
                Capsule initial=new Capsule(activity);initial.clearParts();initial.save();
                runOnMainSync(()->{
                    Capsule style=new Capsule(activity);
                    android.graphics.Bitmap sheet=android.graphics.Bitmap.createBitmap(1320,1360,android.graphics.Bitmap.Config.ARGB_8888);
                    sheet.eraseColor(0xff34343b);
                    android.graphics.Canvas canvas=new android.graphics.Canvas(sheet);
                    for(int i=0;i<24;i++){
                        boolean open=i>=15;
                        style.layout=open?4:4+i/3;style.size=i%3;style.motion=1;
                        style.transport=open?1+(i-15)/3:0;style.save();
                        Capsule restored=new Capsule(activity);
                        if(restored.layout!=style.layout||restored.size!=style.size||restored.transport!=style.transport)
                            throw new AssertionError("Style persistence");
                        android.view.View v=open?new Island(activity,restored,null,true,true):restored.compact(activity,null,true);
                        int w=Home.dp(activity,open?restored.openWidth():restored.compactWidth());
                        int h=Home.dp(activity,open?restored.openHeight():restored.compactHeight());
                        v.measure(android.view.View.MeasureSpec.makeMeasureSpec(w,1073741824),android.view.View.MeasureSpec.makeMeasureSpec(h,1073741824));
                        v.layout(0,0,w,h);
                        if(v.findViewWithTag("grip")==null||open!=(v.findViewWithTag("toggle")!=null))
                            throw new AssertionError("Control visibility");
                        float scale=(open?2f:3f)/activity.getResources().getDisplayMetrics().density;
                        canvas.save();canvas.translate((i%3)*440+220,(i/3)*170+85);
                        canvas.scale(scale,scale);canvas.translate(-w/2f,-h/2f);v.draw(canvas);canvas.restore();
                    }
                    try(FileOutputStream file=new FileOutputStream(new File(activity.getExternalFilesDir(null),"islands113.png"))){
                        sheet.compress(android.graphics.Bitmap.CompressFormat.PNG,100,file);
                    }catch(IOException e){throw new AssertionError(e);}
                    style.layout=4;style.transport=0;style.size=1;style.clearParts();
                    for(int i=0;i<36;i++){
                        style.frame=i%3;style.backdrop=i/3%3;style.jacket=i/9%3;
                        style.labels=i/4%3;style.wave=i%4;style.finish=i%5;style.save();
                        Capsule restored=new Capsule(activity);
                        if(restored.frame!=style.frame||restored.backdrop!=style.backdrop||restored.jacket!=style.jacket||
                           restored.wave!=style.wave||restored.labels!=style.labels||restored.finish!=style.finish)
                            throw new AssertionError("Lost capsule option");
                        android.view.View v=restored.compact(activity,null,true);
                        if((v.findViewWithTag("island-wave")!=null)!=(style.wave>0))throw new AssertionError("Wave toggle");
                        int w=Home.dp(activity,style.compactWidth()),h=Home.dp(activity,style.compactHeight());
                        v.measure(1073741824|w,1073741824|h);v.layout(0,0,w,h);
                        android.graphics.Bitmap tile=android.graphics.Bitmap.createBitmap(w,h,android.graphics.Bitmap.Config.ARGB_8888);
                        v.draw(new android.graphics.Canvas(tile));
                        if((android.graphics.Color.alpha(tile.getPixel(0,0))>128)!=(style.frame==2))throw new AssertionError("Unexpected corner "+i);
                        tile.recycle();
                    }
                    style.clearParts();style.save();
                    activity.design.settings();
                });
                captureSettings(activity.design.panel,"main-settings");
                runOnMainSync(()->activity.design.panel.getWindow().getDecorView().findViewWithTag("capsule").performClick());
                captureSettings(activity.options,"island-settings");
                runOnMainSync(()->{
                    android.view.View root=activity.options.getWindow().getDecorView();
                    for(int id:new int[]{R.string.part_round,R.string.theme,R.string.part_record,R.string.island_progress,R.string.island_titleartist}){
                        android.view.View choice=root.findViewWithTag(id==R.string.island_titleartist?"part-text-2":Words.t(id));
                        if(choice==null||!choice.performClick())throw new AssertionError("Missing constructor button "+id);
                    }
                    Capsule edited=new Capsule(activity);
                    if(edited.labels!=2||edited.wave!=2||edited.jacket!=2||edited.backdrop!=0||edited.frame!=1)
                        throw new AssertionError("Independent settings "+edited.frame+" "+edited.backdrop+" "+edited.jacket+" "+edited.wave+" "+edited.labels);
                    android.widget.ScrollView scroll=root.findViewWithTag("island-settings-scroll");
                    android.view.View target=root.findViewWithTag(Words.t(R.string.part_round));
                    scroll.post(()->scroll.scrollTo(0,((android.view.View)target.getParent()).getTop()-Home.dp(activity,55)));
                });
                captureSettings(activity.options,"builder134");
                for(int state=0;state<2;state++){
                    runOnMainSync(()->{
                        android.widget.FrameLayout preview=activity.options.getWindow().getDecorView().findViewWithTag("island-preview");
                        android.view.View left=(android.view.View)preview.getParent();
                        boolean phone=activity.getResources().getConfiguration().smallestScreenWidthDp<600;
                        if(!phone&&Math.abs(preview.getTop()+preview.getBottom()-left.getHeight())>1)
                            throw new AssertionError("Off-center left column");
                        android.widget.ScrollView settings=activity.options.getWindow().getDecorView().findViewWithTag("island-settings-scroll");
                        int[] location=new int[2];
                        settings.getLocationInWindow(location);
                        if(location[1]+settings.getHeight()!=settings.getRootView().getHeight())
                            throw new AssertionError("Settings do not reach window bottom");
                        settings.scrollTo(0,settings.getChildAt(0).getHeight());
                        if(phone&&(preview.getTop()!=0||preview.getWidth()!=settings.getWidth()||settings.getTop()<left.getBottom()||
                            preview.getWidth()<=preview.getHeight()||left.findViewWithTag("island-preview-action").getWidth()!=preview.getWidth()))
                            throw new AssertionError("Phone preview, action and controls must stack at full width");
                        if(preview.getWidth()==0||!phone&&preview.getWidth()!=preview.getHeight())
                            throw new AssertionError("Expected square Vinyl preview");
                        android.view.View v=preview.getChildAt(0);
                        if(Math.abs(2*v.getX()+v.getWidth()*v.getScaleX()-preview.getWidth())>1||
                            Math.abs(2*v.getY()+v.getHeight()*v.getScaleY()-preview.getHeight())>1)
                            throw new AssertionError("Off-center preview");
                        preview.performClick();
                    });
                    waitForIdleSync();
                }
                runOnMainSync(()->{activity.options.dismiss();app.work(()->app.importArchive(()->new ByteArrayInputStream(data),"1/1",false,0));});
                until("local songs",()->!app.busy&&app.tracks.size()>1);
                runOnMainSync(()->activity.playTracks(new java.util.ArrayList<>(app.tracks.values()),0));
                until("playing",()->app.player!=null&&app.player.ready&&app.player.playing);
                checkGraphite(activity,app);
                if(activity.tablet==null){
                    runOnMainSync(()->{prefs.edit().putBoolean("originalCover",true).apply();activity.sleeve.expand();});
                    waitForIdleSync();
                    captureSettings(activity.sleeve.dialog,"graphite-original");
                    runOnMainSync(()->{
                        android.view.View root=activity.sleeve.dialog.getWindow().getDecorView();
                        android.view.ViewGroup deck=root.findViewWithTag("cover-column");
                        if(deck.getWidth()<root.getWidth()-2)throw new AssertionError("Original cover has gutters");
                        activity.sleeve.dialog.dismiss();prefs.edit().putBoolean("originalCover",false).apply();
                    });
                }
                runOnMainSync(()->activity.startActivity(new Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_HOME).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)));
                until("background",()->!app.visible);
                until("system artwork",()->{
                    for(android.service.notification.StatusBarNotification entry:app.getSystemService(android.app.NotificationManager.class).getActiveNotifications()){
                        android.app.Notification note=entry.getNotification();
                        android.media.session.MediaSession.Token token=note.extras.getParcelable(android.app.Notification.EXTRA_MEDIA_SESSION);
                        if(token==null||note.getLargeIcon()==null)continue;
                        android.media.MediaMetadata meta=new android.media.session.MediaController(app,token).getMetadata();
                        if(meta==null)continue;
                        android.graphics.Bitmap cover=meta.getBitmap(android.media.MediaMetadata.METADATA_KEY_ALBUM_ART);
                        if(cover!=null&&cover.getWidth()==cover.getHeight()&&cover.getWidth()<=384
                            &&meta.getDescription().getIconBitmap()!=null)return true;
                    }
                    return false;
                });
                for(int m=-1;m<=2;m++){
                    int mode=m;
                    runOnMainSync(()->{
                        prefs.edit().putBoolean("overlay",mode>=0).putInt("islandMotion",Math.max(0,mode)).putInt("islandPartWave",mode+1).apply();
                        app.player.overlay();
                    });
                    SystemClock.sleep(650);
                    int[] pos=new int[2],hash=new int[2];
                    runOnMainSync(()->{
                        pos[0]=app.player.position();
                        if(mode>=0){
                            android.view.View island=app.player.overlay;
                            int[] xy=new int[2];island.getLocationOnScreen(xy);
                            if(Math.abs(2*xy[0]+island.getWidth()-app.getResources().getDisplayMetrics().widthPixels)>1)
                                throw new AssertionError("Off-center overlay");
                            hash[0]=waveHash(app.player);
                        }
                        if(mode>=0&&(app.player.overlay==null||app.player.overlay.findViewWithTag("island-wave")==null))
                            throw new AssertionError("Wave missing");
                    });
                    long start=SystemClock.elapsedRealtime(),cpu=android.os.Process.getElapsedCpuTime();
                    SystemClock.sleep(4100);
                    long used=android.os.Process.getElapsedCpuTime()-cpu,elapsed=SystemClock.elapsedRealtime()-start;
                    runOnMainSync(()->{
                        pos[1]=app.player.position();
                        if(mode>=0)hash[1]=waveHash(app.player);
                    });
                    if(mode>=0&&(hash[0]==hash[1])!=(mode==0))throw new AssertionError("Unexpected motion "+mode);
                    if(Math.abs(pos[1]-pos[0]-elapsed)>400)throw new AssertionError("Playback timing");
                    result.putString("mode"+mode,"cpu="+used+" wall="+elapsed+" playback="+(pos[1]-pos[0]));
                }
                expandOverlay(app);
                runOnMainSync(()->app.player.overlay.findViewWithTag("toggle").performClick());
                until("pause",()->!app.player.playing);
                runOnMainSync(()->app.player.overlay.findViewWithTag("toggle").performClick());
                until("resume",()->app.player.playing);
                until("collapse",()->app.player.overlay.findViewWithTag("island-wave")!=null);
                runOnMainSync(()->app.player.overlay.findViewWithTag("grip").performLongClick());
                runOnMainSync(()->app.player.overlay.findViewWithTag("hide").performClick());
                until("hide",()->app.player.overlay==null&&app.player.playing);
                runOnMainSync(()->app.player.stopSelf());
                result.putString("result","PASS 24 layouts, background playback, pause/resume, collapse and hide");
                finish(Activity.RESULT_OK,result);return;
            }
            if(fastArt){
                runOnMainSync(()->app.work(()->app.importArchive(()->new ByteArrayInputStream(data),"1/1",false,0)));
                until("songs",()->!app.busy&&app.tracks.size()>2);
                java.util.List<Maps.Track> songs=new java.util.ArrayList<>(app.tracks.values());
                songs.removeIf(song->MapArt.localPreview(app,song)==null);
                if(songs.size()<3)throw new AssertionError("Missing test art");
                runOnMainSync(()->activity.playTracks(songs,0));
                until("player",()->app.player!=null&&app.player.playing&&app.player.ready);
                for(int i=0;i<18;i++){
                    runOnMainSync(()->{
                        app.player.move(1);
                        Maps.Track selected=app.player.track;
                        android.graphics.Bitmap cached=MapArt.cached(selected);
                        if(cached==null||activity.sleeve.artwork()!=cached)throw new AssertionError("Preview missing on switch "+selected.title);
                        android.widget.ImageView mini=activity.sleeve.miniImage();
                        activity.sleeve.bindMini(mini);
                        if(((android.graphics.drawable.BitmapDrawable)mini.getDrawable()).getBitmap()!=cached)
                            throw new AssertionError("Wrong mini image");
                    });
                    SystemClock.sleep(55);
                }
                until("settled",()->app.player.ready&&app.player.playing);
                SystemClock.sleep(700);
                android.graphics.Bitmap expected=MapArt.cover(app,app.player.track,true);
                runOnMainSync(()->{
                    if(expected==null||!expected.sameAs(activity.sleeve.artwork()))throw new AssertionError("Stale full image");
                });
                result.putString("result","PASS 18 fast switches, mini preview, final poster "+(activity.tablet==null?"phone":"tablet"));
                finish(Activity.RESULT_OK,result);return;
            }
            if(playlistCheck){
                runOnMainSync(()->app.work(()->app.importArchive(()->new ByteArrayInputStream(data),"1/1",false,0)));
                until("local songs",()->!app.busy&&app.tracks.size()>1);
                java.util.List<Maps.Track> songs=new java.util.ArrayList<>(app.tracks.values());
                runOnMainSync(()->app.addImported(0,"Loop",java.util.Arrays.asList(songs.get(1),songs.get(0))));
                until("playlist",()->!app.busy&&app.rows.size()==2&&app.selected>0);
                if(!songs.get(1).file.equals(app.rows.get(0).file))throw new AssertionError("Order");
                runOnMainSync(()->app.home.playTracks(app.rows,1));
                until("last track",()->app.player!=null&&app.player.playing&&app.player.ready);
                runOnMainSync(()->{
                    app.player.shuffle=true;app.player.cycleRepeat();
                    if(!app.player.repeatAll||app.player.shuffle)throw new AssertionError("Ordered mode");
                    app.player.seek(app.player.duration()-200);
                });
                until("wrap",()->app.player!=null&&app.player.ready&&app.player.playing&&songs.get(1).file.equals(app.player.track.file));
                result.putString("result","PASS ordered playlist wrap");finish(Activity.RESULT_OK,result);return;
            }
            if(showUpdate){
                runOnMainSync(()->app.work(()->app.importArchive(()->new ByteArrayInputStream(data),"1/1",false,0)));
                until("update library",()->!app.busy&&!app.tracks.isEmpty()&&app.home.hasWindowFocus());
                runOnMainSync(()->{
                    app.update=MobileUpdate.newer("osu-wave-android-v2.1-preview22-79.apk","v2.1-preview22",78);
                    app.home.showUpdate();
                });
                capture("update-banner");
                runOnMainSync(()->{
                    android.view.View v=app.home.getWindow().getDecorView();
                    java.util.ArrayList<android.view.View> links=new java.util.ArrayList<>();
                    for(String name:new String[]{"Telegram · @osuwave","TikTok · @osuwaveuwu",Words.t(R.string.hide_version)})
                        v.findViewsWithText(links,name,android.view.View.FIND_VIEWS_WITH_CONTENT_DESCRIPTION);
                    if(links.size()!=3)throw new AssertionError("Missing header buttons");
                    for(android.view.View link:links)if(!link.isShown()||!link.isClickable()||link.getWidth()==0)
                        throw new AssertionError("Inactive control "+link.getContentDescription());
                    links.get(2).performClick();
                    if(app.update!=null||prefs.getInt("hiddenBuild",0)!=79)throw new AssertionError("Dismiss update");
                    prefs.edit().remove("hiddenBuild").apply();
                });
                capture("social-library");
                runOnMainSync(()->{
                    android.view.View root=app.home.getWindow().getDecorView();
                    root.findViewWithTag("filter-0").performClick();
                    root.findViewWithTag(Integer.valueOf(8)).performClick();
                    if(app.home.firstPlayable()==null || (app.home.firstPlayable().modes&8)==0)
                        throw new AssertionError("mania did not match");
                });
                capture("mode-mania");
                runOnMainSync(()->{
                    android.view.View root=app.home.getWindow().getDecorView();
                    for(int bit:new int[]{1,2,4,8}){
                        root.findViewWithTag(Integer.valueOf(bit)).performClick();
                        if(app.home.firstPlayable()==null || (app.home.firstPlayable().modes&bit)==0)
                            throw new AssertionError("missing game mode "+bit);
                    }
                    root.findViewWithTag(Integer.valueOf(0)).performClick();
                    root.findViewWithTag("filter-0").performClick();
                });
                checkVisuals(app,prefs);
                result.putString("result","WAVE_OK");finish(Activity.RESULT_OK,result);return;
            }
            org.json.JSONArray songs = new org.json.JSONArray();
            for (int i=0;i<titles.length;i++) songs.put(new org.json.JSONObject()
                .put("title",titles[i]).put("artist",artists[i]).put("setId",73+i).put("mapId",74+i));
            byte[] playlist = new org.json.JSONObject().put("format","osu!wave-playlist").put("version",1)
                .put("name","Night Drive").put("songs",songs).toString().getBytes("UTF-8");
            runOnMainSync(() -> app.work(() -> app.playlist(() -> new ByteArrayInputStream(playlist))));
            until("playlist",() -> !app.busy && app.rows.size()==titles.length && app.index.match(app.rows.get(0))==null);
            long originalList = app.selected;
            runOnMainSync(() -> app.work(() -> app.playlist(() -> new ByteArrayInputStream(playlist))));
            until("duplicate playlist",() -> !app.busy && app.selected==originalList && app.lists.size()==1);
            org.json.JSONObject desktop = new org.json.JSONObject().put("format","osu-wave-data").put("version",1)
                .put("favorites",new org.json.JSONArray().put(songs.getJSONObject(2)))
                .put("lists",new org.json.JSONArray().put(new org.json.JSONObject().put("name","Night Drive").put("songs",songs)));
            byte[] backup = desktop.toString().getBytes("UTF-8");
            runOnMainSync(() -> app.work(() -> app.mobileFile(() -> new ByteArrayInputStream(backup),true)));
            until("desktop favorites awaiting maps",() -> !app.busy && app.lists.size()==2 && app.rows.size()==1 &&
                app.index.match(app.rows.get(0))==null);
            if(!"Избранное с ПК".equals(app.listName(app.selected))||app.listNames().contains("♥ · PC"))
                throw new AssertionError("Localized PC favorites");
            prefs.edit().putString("language","en").apply();
            Words.init(context);
            if(!"PC favorites".equals(app.listName(app.selected))||!"Night Drive".equals(app.listName(originalList)))
                throw new AssertionError("Dynamic playlist language");
            prefs.edit().putString("language","ru").apply();
            Words.init(context);
            ByteArrayOutputStream transfer = new ByteArrayOutputStream();
            try (ZipOutputStream zip = new ZipOutputStream(transfer)) {
                zip.putNextEntry(new ZipEntry("broken.osuwave"));
                zip.write("{}".getBytes("UTF-8"));
                zip.closeEntry();
                zip.putNextEntry(new ZipEntry("Lists/Night.OSUWAVE"));
                zip.write(playlist);
                zip.closeEntry();
                zip.putNextEntry(new ZipEntry("Maps/songs.osz"));
                zip.write(data);
                zip.closeEntry();
            }
            runOnMainSync(() -> app.work(() -> app.importArchive(
                () -> new ByteArrayInputStream(transfer.toByteArray()),"1/1",true,0)));
            until("relink",() -> !app.busy && app.tracks.size()==titles.length-1 &&
                app.index.match(app.rows.get(0))!=null && app.index.match(app.rows.get(titles.length-1))==null);
            until("matched desktop favorite",() -> app.liked(app.index.match(app.rows.get(2))));
            runOnMainSync(() -> app.toggleHeart(app.index.match(app.rows.get(2))));
            byte[] portable = desktop.put("format","osu!wave-library").toString().getBytes("UTF-8");
            runOnMainSync(() -> app.work(() -> {
                app.mobileFile(() -> new ByteArrayInputStream(portable),false);
                return originalList;
            }));
            until("desktop re-import keeps unlike",() -> !app.busy && app.selected==originalList &&
                app.lists.size()==2 && !app.liked(app.index.match(app.rows.get(2))));
            if(seedUpgrade){
                Maps.Track first=app.index.match(app.rows.get(0));
                if(first==null)throw new AssertionError("missing seed track");
                runOnMainSync(()->{if(!app.liked(first))app.toggleHeart(first);});
                until("saved like",()->app.liked(first));
                // apply() updates the in-process set first. Finish this fixture only
                // after the favorites file has drained its queued writes, off the UI thread.
                if(!app.getSharedPreferences("favorites",0).edit().commit())
                    throw new AssertionError("Could not persist favorites fixture");
                prefs.edit().putString("seekMarker","pekora").putBoolean("spinRecord",false).commit();
                app.getSharedPreferences("trackOptions",0).edit().putInt("a/"+first.file,2000)
                    .putInt("b/"+first.file,5000).putFloat("rate/"+first.file,1.5f).commit();
                result.putString("result","MIGRATION_SEED_OK");finish(Activity.RESULT_OK,result);return;
            }
            if(roomOnly){
                checkRoom(app);
                result.putString("wave_guest","approval, paired PC audio, manual .osz, switching songs, background and exit");
                result.putString("result","WAVE_OK");
                finish(Activity.RESULT_OK,result);
                return;
            }
            if(screensOnly){
                // Supply the same offline beatmap metadata as the design sample.
                org.json.JSONObject chart=new org.json.JSONObject().put("id",74).put("version","Insane")
                    .put("difficulty_rating",5.42).put("bpm",174);
                java.nio.file.Files.write(new File(app.getCacheDir(),"osu-meta-73").toPath(),
                    new org.json.JSONArray().put(chart).toString().getBytes("UTF-8"));
                runOnMainSync(()->app.select(0));
                until("songs",()->app.rows.size()>0&&!app.busy);
                waitForIdleSync();
                runOnMainSync(()->{
                    android.widget.ListView list=app.home.findViewById(android.R.id.list);
                    list.performItemClick(list.getChildAt(0),0,0);
                });
                until("preview playback",()->app.player!=null&&app.player.ready);
                runOnMainSync(()->{
                    for(Maps.Track t:app.tracks.values())if((t.title.equals(titles[1])||t.title.equals(titles[5]))&&!app.liked(t))app.toggleHeart(t);
                });
                java.util.List<RestorePC.Song> cloud=new java.util.ArrayList<>();
                for(int i=0;i<titles.length;i++)cloud.add(new RestorePC.Song(new org.json.JSONObject()
                    .put("title",titles[i]).put("artist",artists[i]).put("setId",i==0||i==4?73+i:350+i).put("mapId",i==0||i==4?74+i:550+i)
                    .put("bytes",4100000+i*532000).put("hash",String.format("%064x",i+1))));
                for(String style:new String[]{"Classic","Vinyl"}){
                    runOnMainSync(()->{
                        prefs.edit().putBoolean("desktopStyle",false).putBoolean("vinylStyle",style.equals("Vinyl")).apply();
                        app.home.paired=true;app.home.appearance.resume();app.home.refresh();
                    });
                    runOnMainSync(()->{
                        if(!app.liked(app.player.track))app.toggleHeart(app.player.track);
                        app.player.seek(10500);
                    });
                    capture(style+"-library");
                    if(app.home.tablet==null){
                    runOnMainSync(()->app.home.sleeve.performClick());
                    until("decoded waveform",()->new File(app.getCacheDir(),"peaks2-"+app.player.track.file).length()==Peaks.COUNT);
                    byte[] peaks=java.nio.file.Files.readAllBytes(new File(app.getCacheDir(),"peaks2-"+app.player.track.file).toPath());
                    // The fixture ramps every 16000 frames at 44.1 kHz. Compare
                    // the quiet first step with the loud seventh one by time.
                    int quiet=peaks[Peaks.COUNT/300]&255,loud=peaks[Peaks.COUNT*23/300]&255;
                    if(loud<180||quiet>loud/4)throw new AssertionError("flat waveform "+quiet+"/"+loud);
                    capture(style+"-expanded");
                    runOnMainSync(()->{
                        android.view.View root=app.home.sleeve.dialog.getWindow().getDecorView();
                        android.view.ViewGroup transport=root.findViewWithTag("playbackControls");
                        int[] xy=new int[2];
                        int[] centers=new int[5];
                        transport.getLocationInWindow(xy);
                        for(int i=0;i<5;i++){
                            android.view.View action=transport.getChildAt(i);
                            // Previous mirrors its drawable with scaleX(-1), so its
                            // transformed origin is its right edge, not its left.
                            int left=xy[0]+action.getLeft()+Math.round(action.getTranslationX());
                            if(left<0||left+action.getWidth()>root.getWidth())throw new AssertionError("Offscreen action "+i);
                            centers[i]=left+action.getWidth()/2;
                        }
                        if(Math.abs(centers[0]+centers[4]-2*centers[2])>2||
                           Math.abs(centers[1]+centers[3]-2*centers[2])>2)throw new AssertionError("Transport alignment "+java.util.Arrays.toString(centers));
                        android.view.View repeat=transport.getChildAt(4);
                        repeat.performClick();
                        if(!app.player.repeatAll||app.player.shuffle)throw new AssertionError("Repeat all");
                        repeat.performClick();
                        if(!app.player.repeatOne||app.player.repeatAll)throw new AssertionError("Repeat one");
                        repeat.performClick();
                    });
                    runOnMainSync(()->app.home.sleeve.dialog.dismiss());
                    }
                    runOnMainSync(()->app.home.design.settings());
                    capture(style+"-settings");
                    runOnMainSync(()->app.home.design.panel.dismiss());
                    runOnMainSync(()->app.home.appearance.show());
                    capture(style+"-appearance");
                    runOnMainSync(()->app.home.appearance.dialog.dismiss());
                    runOnMainSync(()->app.home.design.guide());
                    capture(style+"-guide");
                    runOnMainSync(()->app.home.design.page.dismiss());
                    Dialog[] current=new Dialog[1];
                    runOnMainSync(()->app.home.connect.open(""));
                    capture(style+"-connect");
                    sendKeyDownUpSync(android.view.KeyEvent.KEYCODE_BACK);
                    until("return from Connect",()->app.home.hasWindowFocus());
                    runOnMainSync(()->current[0]=RestorePC.choose(app.home,app,"cloud:fixture",cloud));
                    waitForIdleSync();
                    runOnMainSync(()->{
                        android.widget.ListView choices=current[0].getWindow().getDecorView().findViewWithTag("downloads");
                        choices.performItemClick(choices.getChildAt(1),1,1);
                        choices.performItemClick(choices.getChildAt(2),2,2);
                        choices.performItemClick(choices.getChildAt(3),3,3);
                    });
                    capture(style+"-downloads");
                    runOnMainSync(()->current[0].dismiss());
                }
                runOnMainSync(()->app.home.appearance.show());
                runOnMainSync(()->app.home.appearance.dialog.getWindow().getDecorView().findViewWithTag("Classic").performClick());
                until("Classic reapplied",()->app.home.appearance.dialog==null&&!app.home.design.vinyl());
                // Simulate an already signed-in test user with a locally cached avatar.
                // No token, browser, or external account is needed for this UI check.
                SharedPreferences login=app.getSharedPreferences("osu-login",0);
                if(!login.contains("id")){
                    File avatar=new File(app.getCacheDir(),"avatar-987654321.jpg");
                    try(InputStream art=app.getAssets().open("art.jpg");OutputStream out=new FileOutputStream(avatar)){
                        Maps.copy(art,out,Maps.MB);
                    }
                    try{
                        login.edit().putInt("id",987654321).putString("name","TestUser").apply();
                        runOnMainSync(()->app.home.refresh());
                        until("profile avatar",()->app.home.getWindow().getDecorView().findViewWithTag("avatar-987654321").getPaddingTop()==0);
                        capture("signed-in");
                        runOnMainSync(()->app.home.getWindow().getDecorView().findViewWithTag("avatar-987654321").performClick());
                        capture("account");
                        sendKeyDownUpSync(android.view.KeyEvent.KEYCODE_BACK);
                        until("return from profile",()->app.home.hasWindowFocus());
                    }finally{
                        login.edit().remove("id").remove("name").apply();
                        avatar.delete();
                    }
                }
                result.putString("result","WAVE_OK");finish(Activity.RESULT_OK,result);return;
            }
            // The system can recreate Home during boot. Exercise a real row on
            // the live screen, including after an explicit configuration restart.
            until("visible playlist",() -> app.home != null && app.home.hasWindowFocus());
            runOnMainSync(() -> {
                app.update = MobileUpdate.newer("osu-wave-android-v2.1-preview8-51.apk","v2.1-preview8",50);
                app.home.showUpdate();
            });
            capture("update-banner");
            runOnMainSync(() -> {
                app.update = null;
                app.home.showUpdate();
                android.widget.ListView list = app.home.findViewById(android.R.id.list);
                android.view.View toggle = app.home.getWindow().getDecorView().findViewWithTag("missingFilter");
                toggle.performClick();
                if (list.getCount()!=1) throw new AssertionError("Missing filter");
                toggle.performClick();
                if (list.getCount()!=titles.length) throw new AssertionError("Restore playlist");
            });
            Home[] before = new Home[1];
            runOnMainSync(() -> { before[0] = app.home; app.home.recreate(); });
            until("restored playlist",() -> {
                if (app.home == null || app.home == before[0] || !app.home.hasWindowFocus()) return false;
                android.widget.ListView list = app.home.findViewById(android.R.id.list);
                return list.getCount() == titles.length && list.getChildCount() > 0;
            });
            if(!new File(app.getDir("music",0),app.index.match(app.rows.get(0)).file+".jpg").isFile())
                throw new AssertionError("album image");
            checkRoom(app);
            result.putString("wave_guest","background with and without overlay");
            runOnMainSync(()->{
                android.widget.ListView list=app.home.findViewById(android.R.id.list);
                list.getChildAt(0).findViewWithTag("heart").performClick();
            });
            until("favorite in library",()->app.liked(app.index.match(app.rows.get(0)))&&!app.liked(app.index.match(app.rows.get(1))));
            runOnMainSync(() -> {
                android.widget.ListView list = app.home.findViewById(android.R.id.list);
                list.performItemClick(list.getChildAt(0),0,0);
            });
            until("play",() -> app.player!=null && app.player.ready && app.player.position()>2600);
            sample(app,"foreground",result);
            checkControls(app);
            result.putString("wave_controls","centered in 3 sizes, inline and floating, solo and room");
            capture("player");
            if(app.home.tablet==null){
            runOnMainSync(()->app.home.sleeve.performClick());
            until("expanded player",()->app.home.sleeve.dialog!=null&&app.home.sleeve.dialog.isShowing());
            capture("expanded");
            runOnMainSync(()->app.home.sleeve.dialog.dismiss());
            until("dismiss player",()->app.home.sleeve.dialog==null);
            }
            for(String styleName:new String[]{"Vinyl","Classic","Wallpaper"}){
                runOnMainSync(()->app.home.getWindow().getDecorView().findViewWithTag("settingsHome").performClick());
                until("settings panel",()->app.home.design.panel!=null&&app.home.design.panel.isShowing());
                runOnMainSync(()->app.home.design.panel.getWindow().getDecorView().findViewWithTag("themes").performClick());
                until("appearance",()->app.home.appearance.dialog!=null&&app.home.appearance.dialog.isShowing());
                if(styleName.equals("Wallpaper"))break;
                runOnMainSync(()->app.home.appearance.dialog.getWindow().getDecorView().findViewWithTag(styleName).performClick());
                until(styleName,()->app.home.appearance.dialog==null&&app.home.design.vinyl()==styleName.equals("Vinyl"));
            }
            capture("themes");
            runOnMainSync(()->app.home.appearance.dialog.getWindow().getDecorView().findViewWithTag("theme2").performClick());
            until("theme",()->prefs.getInt("background",-1)==2 && app.home.appearance.dialog==null);
            try(InputStream art=context.getAssets().open("art.jpg");
                OutputStream out=new FileOutputStream(new File(context.getFilesDir(),"wallpaper.jpg"))){
                Maps.copy(art,out,Maps.MB);
            }
            prefs.edit().putInt("background",-1).apply();
            runOnMainSync(()->app.home.appearance.resume());
            until("wallpaper",()->app.home.appearance.loaded());
            runOnMainSync(()->app.home.appearance.adjust());
            capture("wallpaper");
            runOnMainSync(()->{
                android.view.View v=app.home.appearance.editor.getWindow().getDecorView();
                long at=SystemClock.uptimeMillis();
                for(int action:new int[]{0,2,1}){
                    android.view.MotionEvent e=android.view.MotionEvent.obtain(at,at+40*action,action,
                        v.getWidth()*(action==0?.72f:.23f),v.getHeight()*(action==0?.65f:.26f),0);
                    v.dispatchTouchEvent(e);e.recycle();
                }
                v.findViewWithTag("applyCrop").performClick();
            });
            until("wallpaper moved",()->{
                for(String dir:new String[]{"wallPortrait","wallLandscape"})
                    if(prefs.getFloat(dir+"X",.5f)>.5f||prefs.getFloat(dir+"Y",.5f)>.5f)return true;
                return false;
            });
            result.putString("wave_crop","ok");
            capture("framed");
            runOnMainSync(() -> app.home.settings());
            choose(app,R.string.inside);
            choose(app,R.string.floating);
            choose(app,R.string.small);
            choose(app,R.string.sakura);
            until("settings",() -> {
                Capsule style=new Capsule(app);
                return style.hidden && style.size==0 && style.theme==3
                    && app.getSharedPreferences("wave",0).getBoolean("overlay",false);
            });
            choose(app,R.string.inside);
            capture("settings");
            runOnMainSync(() -> app.home.options.dismiss());
            until("return from settings",() -> app.home.options==null && !new Capsule(app).hidden);
            runOnMainSync(() -> {
                app.player.pause();
                app.player.seek(4000);
            });
            until("seek",() -> app.player!=null && !app.player.playing && app.player.position()>3500);
            runOnMainSync(() -> {
                app.player.toggle();
                app.home.startActivity(new Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_HOME)
                    .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
            });
            until("background",() -> !app.visible);
            until("overlay permission",() -> android.provider.Settings.canDrawOverlays(app));
            until("overlay",() -> app.player!=null && app.player.overlay!=null);
            capture("capsule");
            runOnMainSync(()->app.player.fullIsland());
            runOnMainSync(()->app.player.overlay.findViewWithTag("heart").performClick());
            until("remove like in overlay",()->!app.liked(app.player.track));
            runOnMainSync(()->app.player.overlay.findViewWithTag("heart").performClick());
            until("add like in overlay",()->app.liked(app.player.track));
            until("background audio",() -> app.player!=null && app.player.position()>5100);
            sample(app,"overlay",result);
            expandOverlay(app);
            runOnMainSync(() -> {
                android.view.ViewGroup bar = (android.view.ViewGroup)app.player.overlay;
                bar.findViewWithTag("next").performClick();
            });
            until("next via overlay",() -> app.player.ready && titles[1].equals(app.player.track.title));
            runOnMainSync(() -> {
                android.view.ViewGroup bar = (android.view.ViewGroup)app.player.overlay;
                bar.findViewWithTag("toggle").performClick();
            });
            until("pause via overlay",() -> !app.player.playing);
            runOnMainSync(() -> app.player.overlay.findViewWithTag("toggle").performClick());
            until("resume via overlay",() -> app.player.playing && app.player.position()>200);
            int[] atClose = new int[1];
            runOnMainSync(()->app.player.fullIsland());
            runOnMainSync(() -> {
                atClose[0] = app.player.position();
                app.player.overlay.findViewWithTag("hide").performClick();
            });
            until("hide without stopping",() -> app.player!=null && app.player.overlay==null &&
                !app.getSharedPreferences("wave",0).getBoolean("overlay",false) &&
                app.player.playing && app.player.position()>atClose[0]+500);
            sample(app,"background",result);
            runOnMainSync(() -> app.player.stopSelf());
            until("stop",() -> app.player==null);
            result.putString("result","WAVE_OK");
            finish(Activity.RESULT_OK,result);
        } catch (Throwable t) {
            try { if(!seasonCheck)capture("failure"); } catch (Throwable ignored) {}
            result.putString("failure",android.util.Log.getStackTraceString(t));
            finish(Activity.RESULT_CANCELED,result);
        }
    }
}
