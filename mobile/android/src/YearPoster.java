package com.tohrumeow.osuwave.preview;

import android.graphics.*;
import android.webkit.*;
import android.util.Base64;
import org.json.*;
import java.util.concurrent.*;
import java.io.ByteArrayOutputStream;
import java.nio.charset.StandardCharsets;
import static com.tohrumeow.osuwave.preview.Home.*;

// The bundled desktop canvas runs offline. No JS bridge, external navigation or account tokens.
final class YearPoster extends WebView {
    private boolean ready,cut,disposed;
    private String payload;
    private final ExecutorService worker=Executors.newSingleThreadExecutor();
    YearPoster(Home home,JSONArray top,long ms,int plays,Maps.Track local,boolean dark){
        super(home);
        cut=dark;setTag("annual-poster");
        setHorizontalScrollBarEnabled(false);setVerticalScrollBarEnabled(false);
        setBackgroundColor(0xff17171b);
        setLayerType(LAYER_TYPE_SOFTWARE,null);
        WebSettings settings=getSettings();
        settings.setAllowFileAccess(false);settings.setAllowContentAccess(false);
        settings.setBlockNetworkLoads(true);settings.setJavaScriptEnabled(true);
        setWebViewClient(new WebViewClient(){
            public boolean shouldOverrideUrlLoading(WebView w,WebResourceRequest request){return true;}
            public void onPageFinished(WebView page,String url){if(!disposed){ready=true;drawPoster();}}
        });
        loadUrl("file:///android_asset/poster.html");
        String locale=Words.locale().getLanguage();
        Maps.Track[] coverTracks=new Maps.Track[Math.min(3,top.length())];
        Library library=(Library)home.getApplication();
        for(int i=0;i<coverTracks.length;i++){
            Maps.Track item=i==0&&local!=null?local:AccountSummary.song(top.optJSONObject(i));
            Maps.Track match=item==null?null:library.playable(item);
            coverTracks[i]=match!=null?match:item;
        }
        worker.execute(()->{
            try{
                JSONArray songs=new JSONArray();
                for(int i=0;i<Math.min(5,top.length());i++){
                    JSONObject row=top.optJSONObject(i);if(row==null)continue;
                    songs.put(new JSONObject().put("title",row.optString("title")).put("artist",row.optString("artist")).put("plays",row.optInt("plays")));
                }
                long minutes=ms/60000;
                String time=(minutes>=60?minutes/60+("ru".equals(locale)?" ч ":" h "):"")+(minutes%60)+("ru".equals(locale)?" мин":" min");
                JSONObject data=new JSONObject().put("time",time).put("plays",plays).put("songs",songs).put("locale",locale);
                publish(data);
                for(int i=0;i<Math.min(3,songs.length())&&!Thread.currentThread().isInterrupted();i++){
                    Maps.Track track=coverTracks[i];
                    if(track==null)continue;
                    Bitmap image=MapArt.cached(track);
                    if(image==null)image=MapArt.cover(home.getApplicationContext(),track,false);
                    if(image==null)continue;
                    int w=image.getWidth(),h=image.getHeight(),s=Math.min(w,h),n=Math.min(s,320);
                    Bitmap square=Bitmap.createBitmap(n,n,Bitmap.Config.ARGB_8888);
                    new Canvas(square).drawBitmap(image,new Rect((w-s)/2,(h-s)/2,(w+s)/2,(h+s)/2),
                        new Rect(0,0,n,n),new Paint(Paint.FILTER_BITMAP_FLAG));
                    ByteArrayOutputStream bytes=new ByteArrayOutputStream();
                    square.compress(Bitmap.CompressFormat.JPEG,89,bytes);square.recycle();
                    songs.getJSONObject(i).put("art","data:image/jpeg;base64,"+Base64.encodeToString(bytes.toByteArray(),Base64.NO_WRAP));
                    publish(data);
                }
            }catch(JSONException badData){android.util.Log.w("YearPoster","Invalid summary");}
        });
    }
    private void publish(JSONObject data){
        String encoded=Base64.encodeToString(data.toString().getBytes(StandardCharsets.UTF_8),Base64.NO_WRAP);
        post(()->{if(!disposed){payload=encoded;drawPoster();}});
    }
    void skin(boolean dark){cut=dark;drawPoster();}
    private void drawPoster(){
        if(!disposed&&ready&&payload!=null)evaluateJavascript("renderPoster('"+payload+"',"+cut+")",null);
    }
    private boolean exporting;
    void export(java.util.function.Consumer<java.io.File> complete){
        if(exporting||disposed)return;
        if(!("ready-"+cut).equals(getTitle())){complete.accept(null);return;}
        exporting=true;
        evaluateJavascript("ctx.canvas.toDataURL('image/png').split(',')[1]",encoded->{
            if(disposed)return;
            worker.execute(()->{
                java.io.File file=null;
                try{
                    if(encoded==null||encoded.length()<100||encoded.length()>10*1024*1024)throw new java.io.IOException();
                    byte[] image=Base64.decode(encoded.substring(1,encoded.length()-1),Base64.DEFAULT);
                    BitmapFactory.Options size=new BitmapFactory.Options();size.inJustDecodeBounds=true;
                    BitmapFactory.decodeByteArray(image,0,image.length,size);
                    if(size.outWidth!=1080||size.outHeight!=1350||!"image/png".equals(size.outMimeType))throw new java.io.IOException();
                    file=java.io.File.createTempFile("wrapped-", ".png",getContext().getCacheDir());
                    try(java.io.OutputStream out=new java.io.FileOutputStream(file)){out.write(image);}
                }catch(Exception e){if(file!=null)file.delete();file=null;}
                java.io.File result=file;
                new android.os.Handler(android.os.Looper.getMainLooper()).post(()->{
                    exporting=false;
                    if(!disposed)complete.accept(result);
                    else if(result!=null)result.delete();
                });
            });
        });
    }
    void close(){
        disposed=true;worker.shutdownNow();payload=null;
        if(getParent() instanceof android.view.ViewGroup)((android.view.ViewGroup)getParent()).removeView(this);
        stopLoading();destroy();
    }
    @Override protected void onMeasure(int widthSpec,int heightSpec){
        int w=MeasureSpec.getSize(widthSpec);
        super.onMeasure(widthSpec,MeasureSpec.makeMeasureSpec(w*5/4,MeasureSpec.EXACTLY));
    }
}
