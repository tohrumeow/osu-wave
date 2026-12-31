package com.tohrumeow.osuwave.preview;

import android.app.Dialog;
import android.view.*;
import android.widget.*;
import android.graphics.*;
import java.util.*;
import static com.tohrumeow.osuwave.preview.Home.*;
import static com.tohrumeow.osuwave.preview.TrackOptions.lang;
import static com.tohrumeow.osuwave.preview.Words.t;

/** Shared full-height presentation for short confirmations and preference lists. */
final class WaveDialog extends Dialog {
    private final Home home;
    private final LinearLayout page,body;
    private final TextView heading,message;
    private final Map<Integer,TextView> buttons=new HashMap<>();
    private WaveDialog(Home h){
        super(h,android.R.style.Theme_Material_NoActionBar);home=h;
        page=line(h,true);page.setGravity(Gravity.TOP);page.setBackground(h.design.surface());
        WaveUI.edge(getWindow());WaveUI.insets(h,page,0,20,0);
        LinearLayout header=WaveUI.header(h,this,"osu!wave");header.getChildAt(0).setOnClickListener(v->cancel());
        heading=(TextView)header.getChildAt(1);page.addView(header,-1,-2);
        ScrollView scroll=new ScrollView(h);scroll.setVerticalScrollBarEnabled(false);
        body=line(h,true);body.setGravity(Gravity.TOP);scroll.addView(body);page.addView(scroll,-1,-2);
        message=text(h,"",15,MUTED);message.setSingleLine(false);message.setVisibility(View.GONE);
        message.setPadding(0,dp(h,12),0,dp(h,14));body.addView(message,-1,-2);
        setContentView(page);
    }
    @Override public void setTitle(CharSequence title){super.setTitle(title);if(heading!=null)heading.setText(title);}
    void setMessage(CharSequence text){message.setText(text);message.setVisibility(android.text.TextUtils.isEmpty(text)?View.GONE:View.VISIBLE);}
    TextView getButton(int id){return buttons.get(id);}
    private void add(View v){
        LinearLayout.LayoutParams slot=new LinearLayout.LayoutParams(-1,-2);slot.topMargin=dp(home,10);
        body.addView(v,slot);
    }
    static final class Builder {
        private final WaveDialog dialog;
        private final Home home;
        Builder(Home h){home=h;dialog=new WaveDialog(h);}
        Builder setTitle(CharSequence label){dialog.setTitle(label);return this;}
        Builder setMessage(CharSequence label){dialog.setMessage(label);return this;}
        Builder setView(View v){
            if(v instanceof EditText)WaveUI.search(home,(EditText)v);
            if(v instanceof android.webkit.WebView){
                // Web content owns its scrolling and uses the rest of the window.
                dialog.page.addView(v,2,new LinearLayout.LayoutParams(-1,0,1));
            }else dialog.add(v);
            return this;
        }
        Builder setCustomTitle(View v){
            if(v instanceof TextView)return setMessage(((TextView)v).getText());
            return setView(v);
        }
        Builder setOnCancelListener(OnCancelListener callback){dialog.setOnCancelListener(callback);return this;}
        Builder setOnDismissListener(OnDismissListener callback){dialog.setOnDismissListener(callback);return this;}
        Builder setItems(CharSequence[] labels,OnClickListener action){return setSingleChoiceItems(labels,-1,action);}
        Builder setSingleChoiceItems(CharSequence[] labels,int checked,OnClickListener action){
            for(int index=0;index<labels.length;index++){
                int n=index;
                TextView item=home.button(labels[n].toString(),()->{action.onClick(dialog,n);dialog.dismiss();});
                WaveUI.select(item,n==checked,WaveUI.RADIUS);item.setSingleLine(false);
                item.setPadding(dp(home,14),dp(home,10),dp(home,14),dp(home,10));dialog.add(item);
            }
            return this;
        }
        Builder setMultiChoiceItems(CharSequence[] labels,boolean[] checked,OnMultiChoiceClickListener action){
            for(int index=0;index<labels.length;index++){
                int n=index;Switch item=Solid.toggle(home,labels[n].toString());item.setChecked(checked[n]);
                item.setOnCheckedChangeListener((v,on)->action.onClick(dialog,n,on));dialog.add(item);
            }
            return this;
        }
        Builder button(int id,CharSequence title,OnClickListener action){
            TextView b=home.button(title.toString(),()->{if(action!=null)action.onClick(dialog,id);dialog.dismiss();});
            b.setSingleLine(false);b.setPadding(dp(home,12),dp(home,12),dp(home,12),dp(home,12));
            WaveUI.select(b,id==BUTTON_POSITIVE,WaveUI.RADIUS);dialog.buttons.put(id,b);return this;
        }
        Builder setPositiveButton(CharSequence label,OnClickListener action){return button(BUTTON_POSITIVE,label,action);}
        Builder setNeutralButton(CharSequence label,OnClickListener action){return button(BUTTON_NEUTRAL,label,action);}
        Builder setNegativeButton(CharSequence label,OnClickListener action){return button(BUTTON_NEGATIVE,label,action);}
        Builder setNegativeButton(int label,OnClickListener action){return setNegativeButton(home.getString(label),action);}
        WaveDialog create(){
            for(int id:new int[]{BUTTON_POSITIVE,BUTTON_NEUTRAL,BUTTON_NEGATIVE}){
                TextView button=dialog.buttons.get(id);
                if(button!=null)dialog.add(button);
            }
            return dialog;
        }
        WaveDialog show(){create().show();return dialog;}
    }
}
