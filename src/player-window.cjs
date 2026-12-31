// The audio clock, queue and integrations live in the WebContents, not in
// the disposable native window. Only one view owns the media session.
const {app,BaseWindow,WebContentsView}=require('electron')
const {EventEmitter}=require('node:events')

// A detached view stops allocating, so V8 may otherwise keep the old
// library and document until its idle timer. One local request per unload,
// with no port, profiling or heap snapshot. Never take over a debug session.
async function releaseView(wc){
  if(wc.isDevToolsOpened()||wc.debugger.isAttached())return
  const debug=wc.debugger
  let attached=false
  const detached=()=>{attached=false}
  try{
    debug.attach()
    attached=true
    debug.once('detach',detached)
    await debug.sendCommand('HeapProfiler.collectGarbage')
  }finally{
    debug.removeListener('detach',detached)
    if(attached&&!wc.isDestroyed())debug.detach()
  }
}


module.exports=function playerWindow({webPreferences,show,...options}){
  const host=new EventEmitter()
  const view=new WebContentsView({webPreferences})
  const wc=host.webContents=view.webContents
  let native,bounds,maximized=false,finished=false,geometry={},releaseTimer
  const keepAlive=()=>{}
  function finish(){
    if(finished)return
    clearTimeout(releaseTimer)
    finished=true
    app.removeListener('window-all-closed',keepAlive)
    app.removeListener('will-quit',finish)
    if(!wc.isDestroyed())wc.close()
    host.emit('closed')
  }
  let linuxMini=false
  if(process.platform==='linux')host.linuxMini=enabled=>{
    if(enabled===linuxMini)return
    // Only the small frameless window needs an alpha surface. Retain the
    // original view, audio clock and listeners when swapping the native host.
    if(native&&!host.park())return
    linuxMini=enabled
    view.setBackgroundColor(enabled?'#00000000':'#141416')
  }
  function attach(){
    if(native||finished)return
    clearTimeout(releaseTimer)
    const win=native=new BaseWindow({title:'osu!wave',...options,...bounds,...geometry,show:false,
      ...(linuxMini?{transparent:true,backgroundColor:'#00000000',hasShadow:false}:{})})
    win.contentView.addChildView(view)
    function fit(){
      if(win!==native)return
      const [width,height]=win.getContentSize()
      if(width&&height)view.setBounds({x:0,y:0,width,height})
    }
    fit()
    win.on('resize',fit)
    win.on('focus',()=>{if(win===native)wc.focus()})
    for(const name of ['focus','blur','move','show','hide','restore','minimize','close','always-on-top-changed']){
      win.on(name,(...args)=>{if(win===native)host.emit(name,...args)})
    }
    win.on('closed',()=>{
      if(win!==native)return
      native=null
      finish()
    })
    if(maximized)win.maximize()
  }
  host.park=(unloaded=false)=>{
    if(!native||native.isVisible()||native.isMinimized()||finished)return false
    const old=native
    bounds=old.getNormalBounds()
    maximized=old.isMaximized()
    const [minWidth,minHeight]=old.getMinimumSize()
    const [maxWidth,maxHeight]=old.getMaximumSize()
    geometry={minWidth,minHeight,maxWidth,maxHeight,resizable:old.isResizable()}
    old.contentView.removeChildView(view)
    native=null
    old.destroy()
    if(unloaded)releaseTimer=setTimeout(()=>{
      if(native||finished||wc.isDestroyed()||wc.mainFrame.frames.length)return
      require('./game-details.cjs').releaseLibrary()
      releaseView(wc).catch(()=>{}) // Normal idle collection is still available.
    },250)
    return true
  }
  host.native=()=>native
  host.isDestroyed=()=>finished
  host.loadFile=file=>wc.loadFile(file)
  host.close=()=>native?native.close():finish()
  for(const name of ['isVisible','isFocused','isAlwaysOnTop','isMinimized'])
    host[name]=()=>native?.[name]()??false
  host.isMaximized=()=>native?.isMaximized()??maximized
  host.getBounds=()=>native?.getBounds()??bounds
  host.getNormalBounds=()=>native?.getNormalBounds()??bounds
  for(const name of ['hide','blur','focus','minimize','restore','setIgnoreMouseEvents','setAlwaysOnTop'])
    host[name]=(...args)=>native?.[name](...args)
  for(const name of ['show','showInactive','setMinimumSize','setMaximumSize','setBounds','setSize','setResizable','setOpacity','maximize','unmaximize']){
    host[name]=(...args)=>{attach();return native?.[name](...args)}
  }
  app.on('window-all-closed',keepAlive)
  app.once('will-quit',finish)
  wc.once('did-finish-load',()=>host.emit('ready-to-show'))
  attach()
  if(show)host.show()
  return host
}
