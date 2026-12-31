package com.tohrumeow.osuwave.preview;

import android.app.Dialog;
import android.content.Intent;
import android.webkit.*;
import android.widget.LinearLayout;
import static com.tohrumeow.osuwave.preview.Home.*;
import static com.tohrumeow.osuwave.preview.TrackOptions.lang;

final class Community {
    static Dialog show(Home h){
        Dialog sheet=new Dialog(h,android.R.style.Theme_Material_NoActionBar);
        try{
            String html=SeekArt.read(h,"Community.html").replace("/*MANIFEST*/",SeekArt.read(h,"manifest.js")).replace("__SYSTEM__","Android").replace("__LANG__",lang("en","ru"));
            WebView web=new WebView(h);
            web.setTag("communityBrowser");
            web.setBackgroundColor(0xff17171b);
            web.getSettings().setAllowFileAccess(false);
            web.getSettings().setAllowContentAccess(false);
            web.getSettings().setJavaScriptEnabled(true);
            web.setWebViewClient(new WebViewClient(){
                @Override public boolean shouldOverrideUrlLoading(WebView w,WebResourceRequest request){
                    if(request.isForMainFrame()&&request.hasGesture()&&request.getUrl().toString().matches(
                            "https://github\\.com/[A-Za-z0-9-]+/[A-Za-z0-9._-]+/releases/tag/[A-Za-z0-9._%+-]+")){
                        try{h.startActivity(new Intent(Intent.ACTION_VIEW,request.getUrl()));}catch(RuntimeException ignored){}
                    }
                    return true;
                }
            });
            LinearLayout body=line(h,true);body.setBackground(h.design.surface());
            WaveUI.insets(h,body,h.getResources().getDisplayMetrics().widthPixels,0);
            LinearLayout header=WaveUI.header(h,sheet,lang("Community","Сообщество"));
            header.setPadding(dp(h,16),0,dp(h,16),0);
            body.addView(header,-1,-2);
            body.addView(web,new LinearLayout.LayoutParams(-1,0,1));
            sheet.setOnDismissListener(d->{web.stopLoading();body.removeView(web);web.destroy();});
            sheet.setContentView(body);sheet.show();
            web.loadDataWithBaseURL("https://tohrumeow.github.io/osu-wave/site/",html,"text/html","UTF-8",null);
        }catch(Exception|LinkageError e){h.toast(Words.t(R.string.update_web));}
        return sheet;
    }
}
