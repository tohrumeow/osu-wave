// The root document owns the clocks and media devices. Its only visual
// child is disposable. Never retain callbacks from a detached child frame.
const audio=createDecks(document.querySelector('audio'),()=>document.createElement('audio'),localStorage,sound)
const transportQueue=createPlayOrder()
const surface={parked:()=>!document.querySelector('iframe')}
window.waveTransport=(()=>{
  const progress=listeningProgress(localStorage,p=>player.connect('listening-sync',p),audio)
  const mediaArtwork=['linux','win32'].includes(player.platform)&&navigator.mediaSession&&typeof MediaMetadata!=='undefined'
    ?createMediaArtwork(navigator.mediaSession,player.platform==='linux'
      ?new URL('../dist/wave.png',location.href).href:undefined):null
  let frame,ready=false,listeners=[],pending=[],state,subscriptions,paint,notice,openingLibrary
  let visible=true,tray=false,capsule=false,bar,discord,onlineCount=null,meter,signalTimer
  // Only keep the current transfer snapshot while the UI is unloaded.
  const downloads=new Map()
  let pendingFriendInvite=false,linuxAlpha=1
  const modes=player.performanceMode?performanceModes(localStorage,prefs=>{
    player.performanceMode(prefs)
    if(ready)dispatch('performanceMode',prefs)
    else if(state&&!frame){
      state.saving=prefs.mode!=='standard'||state.baseSaving
      state.still=state.saving||state.baseStill
      publish()
    }
  }):null
  const lastfm=createScrobbler((action,data)=>player.lastfm(action,data).catch(()=>{}),()=>{})
  let decoder
  const jobs=new Map()
  function level(src){
    const db=state?.levels?.[src]
    if(Number.isFinite(db)&&db>=-15&&db<=6)return db
  }
  async function analyze(src){
    if(jobs.has(src))return jobs.get(src)
    const job=sound.readAudio(src,undefined,()=>decoder??=new OfflineAudioContext(1,1,8000)).then(buffer=>{
      if(!buffer)return
      const db=sound.correction(buffer.getChannelData(0),buffer.sampleRate)
      if(state){
        state.levels[src]=db
        const keys=Object.keys(state.levels)
        if(keys.length>1000)delete state.levels[keys[0]]
        try{localStorage.waveLevels=JSON.stringify(state.levels)}catch{}
      }
      return {db}
    }).finally(()=>jobs.delete(src))
    jobs.set(src,job)
    return job
  }
  const devices=createAudioOutput({audio,media:navigator.mediaDevices,storage:localStorage,
    makeContext:()=>new AudioContext(),canRoute:typeof AudioContext.prototype.setSinkId==='function',
    changed:s=>paint?.(s),notice:key=>notice?.(key)})
  function mount(){
    if(frame)return
    if(state){tick();save()}
    // Overlap the first cache read of each view with script loading. Never
    // reuse a response across tray cycles or bypass source verification.
    if(modes)openingLibrary=player.library('cache').catch(()=>undefined)
    frame=document.createElement('iframe')
    if(linuxAlpha!==1)frame.style.opacity=String(linuxAlpha)
    frame.src='index.html'
    // The local file frame has an opaque origin. Delegate fullscreen
    // explicitly to this frame. Its navigation is restricted to index.html.
    frame.allow='fullscreen *; autoplay; speaker-selection; local-fonts *'
    document.body.append(frame)
  }
  function dispatch(id,value){
    for(const fn of listeners)fn(id,value)
  }
  function connect(child){
    if(child!==frame.contentWindow||child.location.href!==frame.src)throw Error('Unknown view')
    subscriptions=new AbortController()
    return {...player,hasFriendInvite:()=>pendingFriendInvite,library(action,previous){
      // Hand off the first read once. Later mounts and refreshes always
      // request current data, including after an offline drive reconnects.
      const first=openingLibrary
      openingLibrary=undefined
      if(first&&action==='cache'&&!previous)return first
      return player.library(action,previous)
    },listen:fn=>{listeners.push(fn)},park:()=>player.park()}
  }
  function deck(){
    const {signal}=subscriptions
    return new Proxy(audio,{get(target,key){
      if(key==='addEventListener')return (name,fn,opts)=>target.addEventListener(name,fn,{...opts,signal})
      const value=target[key]
      return typeof value==='function'?value.bind(target):value
    }})
  }
  function outputs(draw,warn){
    paint=draw
    notice=warn
    queueMicrotask(()=>paint?.(devices.state()))
    return devices
  }
  function connected(){
    ready=true
    stopMeter()
    state=null
    lastfm.update({save:false,live:false})
    music.setNames('map',false)
    transportQueue.start([])
    dispatch('windowVisible',visible)
    if(modes)dispatch('performanceMode',modes.read())
    dispatch('windowTray',tray)
    dispatch('capsuleVisible',capsule)
    if(bar!=null)dispatch('barState',bar)
    if(discord)dispatch('discordState',discord)
    if(onlineCount!==null)dispatch('communityOnline',onlineCount)
    for(const [id,value] of downloads)dispatch(id,value)
    for(const args of pending.splice(0))dispatch(...args)
  }
  function save(){
    const t=transportQueue.active()
    if(!state||!t)return
    try{
      localStorage.wavePosition=JSON.stringify({id:music.key(t),map:t.mapId,audio:t.audio,
        title:music.title(t),family:t.rate?.id,bpm:t.rate?.bpm,time:audio.ended?0:audio.currentTime})
      progress.save(state.stats)
    }catch{}
  }
  function tick(){
    if(!state||frame||audio.paused||audio.seeking||!Number.isFinite(audio.duration))return
    const t=transportQueue.active()
    if(!t)return
    let play=state.play
    if(audio.loop&&play.position>audio.duration-1&&audio.currentTime<1)
      play=state.play={seconds:0,counted:false,logged:play.logged,position:0,now:performance.now()}
    const s=music.sample(play,audio.currentTime,performance.now(),audio.playbackRate,audio.duration)
    if(!s)return
    lastfm.tick(play,t,s.seconds,audio.duration)
    music.record(state.stats,t,s.seconds,s.played,state.speed==='custom'?audio.playbackRate+'×':state.speed)
    if(t.source!=='превью')progress.listened(s.seconds)
    if(s.played)progress.played()
    if(!play.logged&&(play.seconds>=2||s.played)){
      const journal=createListening(localStorage,music)
      journal.sync([t])
      journal.record(t)
      play.logged=true
    }
    if(Date.now()-state.saved>5000||s.played){save();state.saved=Date.now()}
  }
  function stopMeter(){
    clearInterval(signalTimer)
    meter?.close()
    meter=null
  }
  function signal(){
    if(!capsule)return
    const progress=audio.duration>0?Math.min(1,audio.currentTime/audio.duration):0
    const levels=meter?.read()
    player.capsuleSignal(progress,levels?capsuleView.bands(levels):null)
  }
  function publish(){
    if(!state||frame)return
    const t=transportQueue.active()
    if(!t)return
    const playing=!audio.paused&&!audio.ended&&!audio.error
    const title=music.title(t),artist=music.artist(t),speed=state.speed
    const rate=audio.playbackRate
    player.status({title,artist,label:artist+' — '+title,cover:t.cover,playing,speed,rate,
      saving:state.saving,still:state.still,liked:music.contains(new Set(JSON.parse(localStorage.favorites||'[]')),t),
      volume:audio.muted?0:Math.round(audio.volume*100)})
    if(localStorage.discordPresence==='true'&&(!playing||audio.readyState>=2))
      player.presence(playing?{title,artist,speed,setId:t.setId,duration:audio.duration,position:audio.currentTime,rate}:null,true)
    if(navigator.mediaSession){
      if(mediaArtwork)mediaArtwork(title,artist,t.cover)
      else navigator.mediaSession.metadata=new MediaMetadata({title,artist})
      navigator.mediaSession.playbackState=playing?'playing':'paused'
      if(Number.isFinite(audio.duration)&&audio.duration>0)
        navigator.mediaSession.setPositionState({duration:audio.duration,position:Math.min(audio.currentTime,audio.duration),playbackRate:rate})
    }
    stopMeter()
    if(capsule&&!state.saving&&playing&&capsuleView.needsMeter(state.display)){
      try{meter=audio.spectrum()}catch{}
      if(meter)signalTimer=setInterval(signal,capsuleView.sampleMs)
    }
    signal()
  }
  async function play(){
    if(await devices.ready())await audio.play().catch(()=>{})
  }
  let backgroundLoop
  function applyMod(mod){
    state.speed=mod.id
    if(mod.id==='custom')state.speeds.custom=mod.rate
    audio.preservesPitch=mod.keep
    audio.playbackRate=audio.defaultPlaybackRate=mod.rate
  }
  audio.addEventListener('loadedmetadata',()=>{
    if(!state||frame)return
    const pair=state.preferences.bounds()
    if(!pair)return
    backgroundLoop??=createSegment(audio,()=>{})
    if(backgroundLoop.restore(pair)){
      audio.loop=false
      audio.reconcile()
    }
  })
  function step(n,manual=true){
    tick()
    const t=transportQueue.step(n)
    if(!t)return
    state.play={seconds:0,counted:false,now:performance.now(),position:0}
    if(backgroundLoop?.active()){
      backgroundLoop.clear()
      audio.loop=state.repeat
    }
    const mod=state.preferences.open(t)
    if(manual)audio.manual(t.audio)
    else audio.src=t.audio
    applyMod(mod)
    localStorage.last=t.audio
    try{localStorage.waveQueue=JSON.stringify({...transportQueue.snapshot(),repeat:audio.loop})}catch{}
    save()
    play()
    // The full controller schedules optional Nightcore percussion.
    if(state.drums&&!mod.keep&&mod.rate>1)mount()
  }
  function command(id,value){
    if(id==='play')return audio.paused?play():devices.pause()
    if(id==='next'||id==='prev')return step(id==='next'?1:-1)
    if(id==='suspend'){devices.suspend();save();return}
    if(id==='resume')return devices.wake()
    if(id==='like'){
      const t=transportQueue.active()
      const favorites=new Set(JSON.parse(localStorage.favorites||'[]'))
      if(music.contains(favorites,t)){
        for(const key of music.keys(t))favorites.delete(key)
      }else favorites.add(music.favoriteKey(t))
      localStorage.favorites=JSON.stringify([...favorites])
      return publish()
    }
    if(Object.hasOwn(state.speeds,id)&&id!=='nc'&&id!=='custom'){
      tick()
      applyMod(state.preferences.choose(id,state.speeds[id],id!=='dc'))
      return publish()
    }
    if(id==='volume'){
      audio.volume=Math.min(100,Math.max(0,value))/100
      audio.muted=false
      localStorage.volume=Math.round(audio.volume*100)
      return publish()
    }
    if(id==='mediaKey')return route(value,'global')
    // Uncommon commands (e.g. opening a room) need their full controller.
    pending.push([id,value])
    mount()
  }
  const route=shortcuts.mediaRouter((combo,fallback,action)=>{
    if(action==='pause')return devices.pause()
    if(action==='play')return play()
    if(fallback==='stop'){devices.pause();if(audio.readyState)audio.currentTime=0;return}
    command(fallback)
  })
  function detach(snapshot){
    if(!ready||visible||!tray||!frame)return
    const data=structuredClone(snapshot)
    transportQueue.resume(data.queue)
    delete data.queue
    state=data
    state.repeat=audio.loop
    state.preferences=createTrackPlayback(localStorage)
    state.preferences.open(transportQueue.active())
    state.levels={}
    if(audio.prefs.normalize){
      try{Object.assign(state.levels,JSON.parse(localStorage.waveLevels))}catch{}
    }
    lastfm.restore(state.scrobbles)
    music.setNames(...data.names)
    state.play.now=performance.now()
    state.saved=Date.now()
    const pitch=wavePitch.preferences(localStorage,()=>{})
    audio.init({context:()=>devices.effects(),changed:()=>{},unavailable:()=>{},level,analyze,
      pitch:next=>pitch.value(next?transportQueue.nextTrack():transportQueue.active()),
      next:()=>transportQueue.nextTrack()?.audio,nextSettings:()=>state.preferences.next(transportQueue.nextTrack()),
      advance:()=>step(1,false),segment:()=>!!backgroundLoop?.active()})
    ready=false
    // The default abort reason is a DOMException whose stack keeps the
    // closing frame and its library reachable from this long-lived document.
    subscriptions.abort(null)
    subscriptions=null
    listeners=[]
    paint=notice=null
    const old=frame
    frame=null
    old.remove()
    shortcuts.connectSession(navigator.mediaSession,route,localStorage.mediaKeys!=='false')
    // Drop the detached view after its last JS stack has unwound.
    if(modes?.read().mode==='gaming')setTimeout(()=>{if(!frame&&state)player.park(true)},0)
    else player.park()
    publish()
  }
  function resume(){
    if(!state)return
    const loop=!!backgroundLoop?.active()
    if(loop)backgroundLoop.clear()
    return {queue:transportQueue.transfer(),page:state.page,play:state.play,loop,repeat:state.repeat}
  }
  audio.addEventListener('ended',()=>{
    if(!state)return
    if(!frame&&backgroundLoop?.restart())return play()
    if(!frame)step(1,false)
    else if(!listeners.length)pending.push(['next'])
  })
  audio.addEventListener('timeupdate',()=>{if(state&&!frame){tick();if(!meter)signal()}})
  for(const name of ['playing','pause','seeked','ratechange','error'])audio.addEventListener(name,()=>{
    if(!state||frame)return
    state.play.now=performance.now()
    state.play.position=audio.currentTime
    if(name==='pause')save()
    publish()
  })
  player.listen((id,value)=>{
    if(id==='linuxAlpha'&&player.platform==='linux'){
      linuxAlpha=Math.max(.25,Math.min(1,value/100))
      document.body.style.backgroundColor=linuxAlpha===1?'':'transparent'
      if(frame)frame.style.opacity=linuxAlpha===1?'':String(linuxAlpha)
      return
    }
    if(id==='roomFriends')pendingFriendInvite=!!value?.incoming
    if(id==='gameRunning')return modes?.change('game',value)
    if(id==='windowVisible')visible=value
    if(id==='windowTray')tray=value
    if(id==='capsuleVisible')capsule=value
    if(id==='barState')bar=value
    if(id==='discordState')discord=value
    if(id==='communityOnline')onlineCount=value
    if(id==='updateProgress'||id==='mapProgress'){
      if(['connecting','loading','verifying'].includes(value?.state))downloads.set(id,value)
      else if(id==='updateProgress'||downloads.get(id)?.name===value?.name&&!['exists','busy'].includes(value?.state))downloads.delete(id)
      if(ready)dispatch(id,value)
      return
    }
    if(ready)return dispatch(id,value)
    // A friend's presence should never remount a parked library in the tray.
    // The main process retains any pending invitation until the UI returns.
    if(id==='roomFriends'&&!value?.join)return
    if(id==='windowVisible'||id==='windowTray'){
      if(visible||!tray)mount()
      return
    }
    if(id==='capsuleVisible')return publish()
    if(['barState','discordState','communityOnline','miniIdle','libraryProgress'].includes(id))return
    if(!frame&&id==='lastfm')return lastfm.update(value)
    if(!frame)return command(id,value)
    pending.push([id,value])
  })
  if(modes)player.performanceMode(modes.read())
  mount()
  return {modes,mediaArtwork,progress,connect,outputs,deck,connected,detach,resume,scrobbles:()=>state&&lastfm.snapshot()}
})()
