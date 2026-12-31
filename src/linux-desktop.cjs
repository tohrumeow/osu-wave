// Linux only. Never change the display backend for a running player.
const fs=require('node:fs')
const {join}=require('node:path')
const xprop='/usr/bin/xprop'
function configure(app,env=process.env,exists=fs.existsSync){
  const session=env.XDG_SESSION_TYPE==='wayland'||!!env.WAYLAND_DISPLAY
  const desktop=env.XDG_CURRENT_DESKTOP||''
  const plasma=session&&(/(?:^|:)KDE(?:$|:)/i.test(desktop)||env.KDE_SESSION_VERSION==='6')
  const gnome=session&&!plasma&&/(?:^|:)GNOME(?:$|:)/i.test(desktop)
  const flag=join(app.getPath('userData'),'xwayland-mini')
  const command=app.commandLine
  const compat=session&&!!env.DISPLAY
  const forced=compat&&env.OSUWAVE_EXPLICIT_OZONE==='1'
  let preferred=compat&&exists(flag)
  // AppRun resolves the preference at process start. An in-process switch
  // here would only change what the settings report on newer Electron.
  const wayland=session&&command.getSwitchValue('ozone-platform')!=='x11'
  return {wayland,plasma,gnome,
    fullscreen:!wayland&&!!env.DISPLAY&&exists(xprop),
    support:()=>({compat,preferred,gnome,plasma,native:wayland,forced}),
    preference(value){
      if(!compat||typeof value!=='boolean')return false
      try{
        if(value)fs.writeFileSync(flag,'x11\n',{mode:0o600,flag:'wx'})
        else fs.rmSync(flag,{force:true})
        preferred=value
        return true
      }catch{return false}
    }}
}

// X11 reports physical pixels. Do not hide a second display on an ambiguous
// reading. wmctrl and xwininfo are optional, not polled in the background.
function rect(text,id){
  for(const row of text.split('\n')){
    const [handle,desk,x,y,w,h]=row.trim().split(/\s+/,6)
    if(!/^0x[\da-f]+$/i.test(handle)||Number(handle)!==Number(id))continue
    if([x,y,w,h].every(n=>/^-?\d+$/.test(n))&&+w>0&&+h>0)return [+x,+y,+x + +w,+y + +h].join(' ')
  }
  const numbers=['Absolute upper-left X','Absolute upper-left Y','Width','Height'].map(name=>
    +text.match(new RegExp(name+':\\s*(-?\\d+)'))?.[1])
  const [x,y,w,h]=numbers
  return numbers.every(Number.isSafeInteger)&&w>0&&h>0?[x,y,x+w,y+h].join(' '):null
}
function observe(report,screen,run,execute,exists=fs.existsSync){
  // Only an enabled fullscreen watcher needs to spawn or parse a process.
  run??=require('node:child_process').spawn
  execute??=require('node:child_process').execFile
  const {createInterface}=require('node:readline')
  const geometry=exists('/usr/bin/xwininfo')?'xwininfo':exists('/usr/bin/wmctrl')?'wmctrl':null
  let closed=false,active,state,probe,request=0,debounce
  const clear=()=>{if(!closed)report('clear')}
  function cancel(){
    ++request
    clearTimeout(debounce)
    probe?.kill()
    probe=null
  }
  function spy(args,onLine,onEnd){
    const child=run(xprop,['-spy','-notype',...args],{stdio:['ignore','pipe','ignore'],env:{...process.env,LC_ALL:'C'}})
    const lines=createInterface({input:child.stdout})
    let done=false
    function end(){
      if(done)return
      done=true
      lines.close()
      onEnd()
    }
    child.on('error',end)
    child.on('close',end)
    lines.on('line',line=>{if(!done&&!closed)onLine(line)})
    return ()=>{done=true;lines.close();child.kill()}
  }
  const stop=spy(['-root','_NET_ACTIVE_WINDOW'],line=>{
    const handle=line.match(/\b0x[0-9a-f]{1,8}\b/i)?.[0]??line.match(/=\s*(\d{1,10})\s*$/)?.[1]
    const id=Number(handle)>0&&Number(handle)<=0xffffffff?'0x'+Number(handle).toString(16):null
    if(id&&active===id)return
    cancel()
    state?.()
    active=id
    if(!id)return clear()
    state=spy(['-id',id,'_NET_WM_STATE'],value=>{
      cancel()
      if(!/\b_NET_WM_STATE_FULLSCREEN\b/.test(value))return clear()
      const key=request
      function result(bounds){
        if(closed||request!==key)return
        if(!bounds&&screen.getAllDisplays().length===1){
          const {bounds:{x,y,width,height},scaleFactor=1}=screen.getPrimaryDisplay()
          bounds=[x,y,x+width,y+height].map(n=>Math.round(n*scaleFactor)).join(' ')
        }
        report(bounds||'clear')
      }
      if(!geometry)return result()
      debounce=setTimeout(()=>{
        probe=execute('/usr/bin/'+geometry,geometry==='wmctrl'?['-lG']:['-id',id],
          {timeout:900,maxBuffer:256*1024,env:{...process.env,LC_ALL:'C'}},
          (error,text)=>result(error?null:rect(text,id)))
      },40)
    },()=>{cancel();active=null;clear()})
  },()=>{cancel();state?.();clear()})
  return ()=>{closed=true;cancel();state?.();stop()}
}
function watch(win,screen){
  const target={
    getDisplayMatching(bounds){return screen.getDisplayMatching(bounds)},
    dipToScreenRect(_,b){
      const scale=screen.getDisplayMatching(b).scaleFactor||1
      return Object.fromEntries(Object.entries(b).map(([k,n])=>[k,Math.round(n*scale)]))
    }
  }
  return require('./mini-fullscreen.cjs').monitor(win,target,send=>observe(send,screen))
}
module.exports={configure,observe,rect,watch}
