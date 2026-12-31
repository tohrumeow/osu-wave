package com.tohrumeow.osuwave.preview;

import android.app.Dialog;
import android.graphics.*;
import android.graphics.drawable.ColorDrawable;
import android.view.*;
import android.widget.*;
import java.util.List;
import java.util.function.IntConsumer;
import static com.tohrumeow.osuwave.preview.Home.*;

/** One surface for a list of choices. Standalone actions may not have a live anchor. */
final class GraphiteMenu {
    private static View sender;
    static void click(View view,Runnable action){
        View previous=sender;
        sender=view;
        try{action.run();}finally{sender=previous;}
    }
    static ListView show(Home h,View anchor,String title,List<String> items,IntConsumer select,int keep,int selected,int[] icons){
        if(items.isEmpty()||h.isFinishing()||h.isDestroyed())return null;
        if(anchor==null)anchor=sender;
        boolean drop=anchor!=null&&anchor.isShown()&&anchor.getWindowToken()!=null;
        Rect bounds=new Rect();
        (drop?anchor:h.getWindow().getDecorView()).getWindowVisibleDisplayFrame(bounds);
        int width=Math.min(dp(h,392),bounds.width()-dp(h,28));
        if(width<=0)return null;
        ListView list=new ListView(h);list.setTag("choice-list");
        list.setContentDescription(title);list.setVerticalScrollBarEnabled(true);
        list.setSelector(new ColorDrawable(0x20ffffff));WaveUI.separate(list);
        list.setPadding(dp(h,6),dp(h,5),dp(h,6),dp(h,5));
        list.setAdapter(new BaseAdapter(){
            public int getCount(){return items.size();}
            public String getItem(int i){return items.get(i);}
            public long getItemId(int i){return i;}
            public View getView(int i,View old,ViewGroup parent){
                TextView row=old==null?text(h,"",15,WHITE):(TextView)old;
                boolean active=i==selected;
                row.setGravity(Gravity.CENTER_VERTICAL|Gravity.START);
                row.setTypeface(face(h,active));row.setTextColor(active?PINK:WHITE);
                row.setSingleLine(false);row.setMaxLines(2);row.setEllipsize(android.text.TextUtils.TruncateAt.END);
                row.setPadding(dp(h,12),dp(h,5),dp(h,12),dp(h,5));
                row.setMinHeight(dp(h,49));row.setText(getItem(i));row.setSelected(active);
                row.setCompoundDrawablePadding(dp(h,12));
                row.setCompoundDrawables(icons!=null&&i<icons.length?WaveUI.glyph(h,icons[i],20,MUTED):null,null,
                    active?WaveUI.glyph(h,R.drawable.glyph_check,18,PINK):null,null);
                return row;
            }
        });
        int height=dp(h,12+Math.min(items.size(),6)*51);
        list.setSelection(Math.max(0,selected-1));
        if(drop){
            int[] pt=new int[2];anchor.getLocationOnScreen(pt);
            int roomAbove=pt[1]-bounds.top,roomBelow=bounds.bottom-pt[1]-anchor.getHeight();
            int gap=dp(h,5);
            boolean above=roomBelow<height+gap&&roomAbove>roomBelow;
            height=Math.min(height,Math.max(dp(h,54),Math.max(roomBelow,roomAbove)-2*gap));
            int x=Math.max(bounds.left+2*gap,Math.min(pt[0],bounds.right-width-2*gap));
            PopupWindow popup=new PopupWindow(list,width,height,true);
            popup.setBackgroundDrawable(new Graphite(h,false,12,0));popup.setElevation(dp(h,12));
            popup.setOutsideTouchable(true);popup.setInputMethodMode(PopupWindow.INPUT_METHOD_NOT_NEEDED);
            list.setOnItemClickListener((v,row,i,id)->{if(i>=keep)popup.dismiss();select.accept(i);});
            popup.showAsDropDown(anchor,x-pt[0],above?-height-anchor.getHeight()-gap:gap,Gravity.LEFT);
        }else{
            Dialog dialog=new Dialog(h);dialog.requestWindowFeature(Window.FEATURE_NO_TITLE);
            LinearLayout body=line(h,true);TextView label=text(h,title,16,WHITE);
            label.setTypeface(face(h,true));label.setPadding(dp(h,18),dp(h,15),dp(h,18),dp(h,9));
            label.setSingleLine(false);label.setMaxLines(3);body.addView(label,-1,-2);Solid.divide(h,body);
            body.addView(list,-1,Math.min(height,bounds.height()*2/3));
            dialog.setContentView(body);dialog.getWindow().setBackgroundDrawable(new Graphite(h,false,12,0));
            dialog.setCanceledOnTouchOutside(true);
            list.setOnItemClickListener((v,row,i,id)->{if(i>=keep)dialog.dismiss();select.accept(i);});
            dialog.show();dialog.getWindow().setLayout(width,-2);
        }
        return list;
    }
}
