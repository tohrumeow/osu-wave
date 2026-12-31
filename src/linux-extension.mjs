// GNOME 47+ panel client. The player supplies the same rendered capsule as KDE.
// No network discovery, resident timer, artwork files or shell commands.
import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js'
import * as Main from 'resource:///org/gnome/shell/ui/main.js'
import * as PanelMenu from 'resource:///org/gnome/shell/ui/panelMenu.js'
import Gio from 'gi://Gio'
import GLib from 'gi://GLib'
import St from 'gi://St'
import Cogl from 'gi://Cogl'
import Clutter from 'gi://Clutter'
import Soup from 'gi://Soup?version=3.0'

export default class WavePanel extends Extension {
  enable(){
    this.file=Gio.File.new_for_path(GLib.build_filenamev([GLib.get_user_runtime_dir(),'osuwave-preview-panel.json']))
    this.monitor=this.file.monitor_file(Gio.FileMonitorFlags.NONE,null)
    this.monitor.connect('changed',()=>this.reload())
    this.reload()
  }
  reload(){
    let config
    try{
      const [,bytes]=this.file.load_contents(null)
      config=JSON.parse(new TextDecoder().decode(bytes))
      if(!Number.isInteger(config.port)||config.port<1024||config.port>65535||
         !/^[0-9a-f]{64}$/.test(config.token))throw Error()
    }catch{this.stop();return}
    if(this.current?.token===config.token)return
    this.stop()
    const session=this.current={...config,http:new Soup.Session({timeout:22,proxy_resolver:Gio.SimpleProxyResolver.new(null,[])}),
      cancel:new Gio.Cancellable(),revision:''}
    this.frames(session).catch(error=>{
      if(this.current===session){
        if(!error.matches?.(Gio.IOErrorEnum,Gio.IOErrorEnum.CANCELLED))console.warn('osu!wave panel:',error.message)
        this.stop()
      }
    })
  }
  async request(session,route,body=''){
    const msg=Soup.Message.new('POST','http://127.0.0.1:'+session.port+'/'+route)
    msg.add_flags(Soup.MessageFlags.NO_REDIRECT)
    msg.get_request_headers().append('X-Wave-Panel',session.token)
    msg.set_request_body_from_bytes('text/plain',new GLib.Bytes(new TextEncoder().encode(body)))
    const bytes=await new Promise((resolve,reject)=>{
      session.http.send_and_read_async(msg,GLib.PRIORITY_DEFAULT,session.cancel,(http,result)=>{
        try{resolve(http.send_and_read_finish(result))}catch(e){reject(e)}
      })
    })
    if(msg.status_code<200||msg.status_code>=300||bytes.get_size()>524288)throw Error('Panel offline')
    const headers=msg.get_response_headers()
    return {bytes,id:headers.get_one('X-Wave-Frame'),size:headers.get_one('X-Wave-Size')}
  }
  async frames(session){
    let image
    while(this.current===session){
      const {bytes,id,size}=await this.request(session,'frame',session.revision)
      if(this.current!==session)return
      if(!id&&!bytes.get_size())continue
      if(!/^[a-f0-9]{16}:\d+$/.test(id)||!/^\d{1,4}x\d{1,3}$/.test(size))throw Error('Invalid frame')
      session.revision=id
      const [width,height]=size.split('x').map(Number)
      if(!width||!height||width>2048||height>512||bytes.get_size()!==width*height*4)throw Error('Invalid geometry')
      image??=St.ImageContent.new_with_preferred_size(width,height)
      const args=[bytes,Cogl.PixelFormat.BGRA_8888_PRE,width,height,width*4]
      if(image.set_bytes.length>=6)args.unshift(global.stage.get_context().get_backend().get_cogl_context())
      image.set_bytes(...args)
      if(!this.actor)this.mount(session)
      const h=Math.max(16,Main.panel.height-4)
      const w=Math.round(h*width/height)
      if(this.actor.width!==w||this.actor.height!==h)this.actor.set_size(w,h)
      if(this.actor.content!==image)this.actor.content=image
    }
  }
  mount(session){
    const button=this.button=new PanelMenu.Button(0,'osu!wave',true)
    const actor=this.actor=new St.Widget({reactive:true,track_hover:true,y_align:Clutter.ActorAlign.CENTER})
    const send=path=>this.request(session,path).catch(()=>{})
    actor.connect('notify::hover',()=>send(actor.hover?'enter':'leave'))
    actor.connect('button-press-event',(_,event)=>{
      const [ok,x,y]=actor.transform_stage_point(...event.get_coords())
      const unit=n=>Math.max(0,Math.min(999,Math.floor(n*1000)))
      if(ok)send('click/'+unit(x/actor.width)+'/'+unit(y/actor.height))
      return Clutter.EVENT_STOP
    })
    actor.connect('scroll-event',(_,e)=>{
      const d=e.get_scroll_direction()
      if(d===Clutter.ScrollDirection.UP||d===Clutter.ScrollDirection.DOWN)
        send(d===Clutter.ScrollDirection.UP?'up':'down')
      return Clutter.EVENT_STOP
    })
    button.add_child(actor)
    Main.panel.addToStatusArea(this.uuid,button,0,'right')
  }
  stop(){
    this.current?.cancel.cancel()
    this.current?.http.abort()
    this.current=null
    this.button?.destroy()
    this.actor=this.button=null
  }
  disable(){
    this.monitor?.cancel()
    this.file=this.monitor=null
    this.stop()
  }
}
