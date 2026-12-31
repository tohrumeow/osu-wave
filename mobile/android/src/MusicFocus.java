package com.tohrumeow.osuwave.preview;

import android.media.AudioAttributes;
import android.media.AudioFocusRequest;
import android.media.AudioManager;

// Android handles normal notification ducking itself. Only scale locally when
// the system delegates CAN_DUCK to the app. A call or full loss still pauses.
final class MusicFocus {
    static final AudioAttributes MUSIC = new AudioAttributes.Builder()
        .setUsage(AudioAttributes.USAGE_MEDIA).setContentType(AudioAttributes.CONTENT_TYPE_MUSIC).build();
    interface Level { void change(boolean quiet); }
    static AudioFocusRequest request(Level level, Runnable pause) {
        return new AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN)
            .setAudioAttributes(MUSIC).setWillPauseWhenDucked(false)
            .setOnAudioFocusChangeListener(listener(level,pause)).build();
    }
    static AudioManager.OnAudioFocusChangeListener listener(Level level,Runnable pause){
        return change -> {
                if (change == AudioManager.AUDIOFOCUS_LOSS_TRANSIENT_CAN_DUCK) level.change(true);
                else if (change == AudioManager.AUDIOFOCUS_GAIN) level.change(false);
                else if (change < 0) { pause.run(); level.change(false); }
        };
    }
    // Only the delegated fallback needs a ramp. Re-read the user's volume on
    // every step, including mute and EQ headroom changes during a notification.
    static final class Ramp implements Runnable {
        private final Runnable apply;
        private final android.os.Handler handler=new android.os.Handler(android.os.Looper.getMainLooper());
        private int step=10,target=10;
        Ramp(Runnable apply){this.apply=apply;}
        float level(float volume){return volume*(step/10f);}
        void set(boolean quiet){
            int next=quiet?2:10;
            if(target==next)return;
            handler.removeCallbacks(this);
            target=next;
            run();
        }
        public void run(){
            step+=Integer.signum(target-step);
            apply.run();
            if(step!=target)handler.postDelayed(this,target==10?24:12);
        }
        void reset(){
            handler.removeCallbacks(this);
            target=step=10;
        }
    }
    static float scaled(float level, boolean quiet) { return quiet ? level * .2f : level; }
}
