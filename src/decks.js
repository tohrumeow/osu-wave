// Lives with the audio elements, including when the UI is unloaded in the tray.
// Only natural endings count. Ordinary play statistics use a much shorter threshold.
function fullPlays(storage,notify){
  let user='',won=false
  const runs=new Map()
  function select(id){
    const next=Number.isSafeInteger(id)&&id>0?'repeat100:'+id+':':''
    if(next===user)return
    user=next
    runs.clear()
    won=!!user&&storage[user+'won']==='1'
  }
  function finish(el){
    const run=runs.get(el)
    runs.delete(el)
    if(!run?.started||run.skipped||!user||won||el.error||!(el.duration>0&&Number.isFinite(el.duration)))return
    const key=user+el.src
    try{
      const count=Math.min(100,(Number(storage[key])||0)+1)
      storage[key]=String(count)
      if(count===100){
        storage[user+'won']='1'
        won=true
        notify('repeatwon')
      }
    }catch{notify('repeatstorageerror')}
  }
  function event(el,name){
    if(!user||won)return
    if(name==='reset'||name==='error'){runs.delete(el);return}
    if(name==='ended'){if(el.ended)finish(el);return}
    if(name!=='playing'&&name!=='seek'&&name!=='seeking')return
    if(!el.src?.startsWith('file:'))return
    let run=runs.get(el)
    if(!run)runs.set(el,run={})
    // Scripted seeks go through the setter before Chromium emits seeking.
    if(name==='seeking'&&el.loop&&el.currentTime<0.05&&!run.manual){
      finish(el)
      runs.set(el,{started:!el.paused})
    }else if(name==='playing'){
      if(!run.started&&el.currentTime>0.15)run.skipped=true
      run.started=true
    }else{
      run.skipped=true
      run.manual=name==='seek'
    }
  }
  function restore(){
    if(!user||won)return
    storage[user+'won']='1'
    won=true
    runs.clear()
  }
  return {select,event,restore,earned:()=>won}
}
// The library, storyboard and media session follow one clock. The second local
// element becomes that clock at handoff, without reloading or seeking its song.
function createDecks(primary,makeElement,storage,sound){
  const api=new EventTarget()
  const prefs=sound.settings(storage.waveSound)
  const local=[primary,makeElement()],preview=makeElement()
  const all=[...local,preview]
  const channels=new Map()
  let active=primary,prepared,graph,fade,timer,failed='',blocked=false,revision=0
  let volume=primary.volume,muted=primary.muted,sink='',options
  const emit=name=>api.dispatchEvent(new Event(name))
  const plays=fullPlays(storage,emit)
  api.repeatOwner=plays.select
  api.restoreRepeat=plays.restore
  api.repeatEarned=plays.earned
  const tone=el=>el===preview?0:options.pitch(el===prepared)
  const enabled=()=>prefs.eq||prefs.normalize||prefs.fade>0||tone(active)
  function adjust(){
    graph?.adjust(prefs,!!tone(active)||!!prepared&&!!tone(prepared))
  }
  function pitch(el,prefetch=false){
    const channel=channels.get(el)
    if(!channel)return
    const shift=tone(el)
    if(shift&&!channel.pitch){
      channel.pitch=wavePitch.bus(graph.ctx,channel.source,channel.trim,()=>{
        if(el===active)options.changed()
      },options.unavailable)
    }
    if(!channel.pitch)return
    if(prefetch){
      if(shift)channel.pitch.prime()
    }else if(!el.paused&&!el.seeking)channel.pitch.set(shift)
  }
  function refreshPitch(){
    if(!active.paused){setup();resume()}
    if(!graph)return
    adjust()
    pitch(active,active.paused)
    if(prepared)pitch(prepared,!fade||prepared.paused)
  }
  function applyVolume(){
    // The transport slider and mixer dial share a single music gain.
    // Only the explicit mute button silences map hits as well.
    if(graph)graph.master.gain.value=muted?0:1
    for(const el of all){
      if(channels.has(el))continue
      el.volume=volume
      el.muted=muted
    }
  }
  function setup(forMeter=false){
    if(graph||blocked||(!enabled()&&!forMeter)||active===preview)return
    try{
      const ctx=options.context()
      if(!ctx)return
      graph=sound.createGraph(ctx)
      adjust()
      graph.master.gain.value=muted?0:1
      for(const el of local){
        const channel=graph.attach(ctx.createMediaElementSource(el))
        channels.set(el,channel)
        channel.musicLevel(volume,true)
        channel.level(el===active?1:0,true)
        el.volume=1
        el.muted=false
      }
      options.changed()
    }catch{
      blocked=true
      options.unavailable()
    }
  }
  function resume(){
    if(graph&&graph.ctx.state==='suspended')graph.ctx.resume().catch(options.unavailable)
  }
  function normalize(el){
    const channel=channels.get(el)
    if(!channel)return
    const src=el.src
    const db=prefs.normalize?options.level(src):0
    channel.volume(db??0)
    if(db==null&&Number.isFinite(el.duration)&&el.duration<=1200){
      options.analyze(src).then(result=>{
        if(result&&el.src===src&&prefs.normalize)channel.volume(result.db)
      })
    }
  }
  function release(el){
    if(!el)return
    plays.event(el,'reset')
    channels.get(el)?.pitch?.reset()
    el.pause()
    channels.get(el)?.level(0,true)
    el.removeAttribute('src')
    el.load()
  }
  // Manual switches move the clock immediately. Keep the outgoing element
  // only until the incoming element has played through the one-second fade.
  let tail,tailTimer,tailStart
  function stopTail(){
    if(!tail)return
    clearTimeout(tailTimer)
    const el=tail
    tail=tailStart=null
    release(el)
    channels.get(active).level(1,true)
  }
  function beginTail(){
    if(!tail||tailStart!=null)return
    clearTimeout(tailTimer)
    const remaining=(tail.duration-tail.currentTime)/(tail.playbackRate||1)
    const seconds=Math.min(1,Number.isFinite(remaining)?remaining:1,active.duration>0?active.duration/(active.playbackRate||1):1)
    if(seconds<=0)return stopTail()
    tailStart=performance.now()
    function tick(){
      const progress=(performance.now()-tailStart)/(seconds*1000)
      if(progress>=1||tail.ended||active.paused)return stopTail()
      const [out,incoming]=sound.levels(progress)
      channels.get(tail).level(out)
      channels.get(active).level(incoming)
      tailTimer=setTimeout(tick,25)
    }
    tick()
  }
  function manual(url){
    if(!prefs.manualFade||active===preview||active.paused||active.ended||active.seeking||
       active.readyState<2||!url.startsWith('file:')||url===active.src||options.segment())return choose(url)
    setup(true)
    if(!graph||blocked)return choose(url)
    cancel()
    failed=''
    tail=active
    active=local.find(el=>el!==tail)
    channels.get(active).level(0,true)
    channels.get(active).volume(0)
    active.loop=tail.loop
    active.preservesPitch=tail.preservesPitch
    active.defaultPlaybackRate=active.playbackRate=tail.playbackRate
    plays.event(active,'reset')
    active.src=url
    adjust()
    // Bound the old track's lifetime even if loading stalls or routing fails.
    tailTimer=setTimeout(stopTail,1500)
  }
  function cancel(){
    stopTail()
    clearInterval(timer)
    const old=prepared
    prepared=fade=null
    revision++
    if(old){
      release(old)
      channels.get(active)?.level(1)
      adjust()
    }
  }
  function nextURL(){
    if(!prefs.fade||blocked||active===preview||active.loop||options.segment())return ''
    const url=options.next()
    return url?.startsWith('file:')&&url!==active.src&&!options.nextSettings?.().ab?url:''
  }
  function reconcile(){
    const url=nextURL()
    if(failed!==url)failed=''
    if(prepared&&url!==prepared.src)cancel()
  }
  function failedNext(){
    failed=prepared?.src
    cancel()
  }
  function mix(){
    if(!fade||active.paused||active.ended)return
    if(prepared.error||prepared.ended)return failedNext()
    if(active.seeking||active.readyState<2||prepared.readyState<2)return cancel()
    const [out,incoming]=sound.levels((active.currentTime-fade.start)/fade.span)
    channels.get(active).level(out)
    channels.get(prepared).level(incoming)
  }
  function playNext(){
    const token=revision
    prepared.play().catch(e=>{
      if(token===revision&&!(active.paused&&e.name==='AbortError'))failedNext()
    })
    pitch(prepared)
    clearInterval(timer)
    timer=setInterval(mix,25)
  }
  function check(){
    if(tail||active.paused||active.ended||active.seeking||!graph||!prefs.fade||blocked||active===preview)return
    reconcile()
    const rate=active.playbackRate
    const remaining=active.duration-active.currentTime
    if(!Number.isFinite(remaining)||remaining<=0||remaining>(prefs.fade+3)*rate)return
    const url=nextURL()
    if(!url||url===failed||fade)return
    if(!prepared){
      prepared=local.find(el=>el!==active)
      channels.get(prepared).level(0,true)
      prepared.preload='auto'
      prepared.loop=false
      prepared.src=url
      adjust()
      pitch(prepared,true)
      const mod=options.nextSettings?.().mod
      prepared.preservesPitch=mod?.keep??active.preservesPitch
      prepared.defaultPlaybackRate=prepared.playbackRate=mod?.rate??rate
      return
    }
    if(prepared.readyState<3||remaining<.14*rate)return
    const span=sound.overlap(prefs.fade,active.duration,prepared.duration,rate)
    if(remaining>span)return
    fade={start:active.currentTime,span:remaining}
    playNext()
  }
  function choose(url){
    const old=active
    const promote=!!(old.ended&&fade&&prepared?.src===url&&!prepared.paused&&!prepared.error&&prepared.readyState>=2)
    failed=''
    if(promote){
      clearInterval(timer)
      revision++
      active=prepared
      prepared=fade=null
      channels.get(active).level(1,true)
      release(old)
      adjust()
      for(const event of ['loadstart','durationchange','loadedmetadata','timeupdate','playing'])emit(event)
      return
    }
    cancel()
    channels.get(old)?.pitch?.reset()
    active=url.startsWith('file:')?(old===preview?primary:old):preview
    if(active!==old){
      active.loop=old.loop
      active.preservesPitch=old.preservesPitch
      active.defaultPlaybackRate=active.playbackRate=old.playbackRate
      release(old)
      emit('emptied')
    }
    channels.get(active)?.level(1,true)
    channels.get(active)?.volume(0)
    plays.event(active,'reset')
    active.src=url
    adjust()
  }
  function configure(update){
    const previous=prefs.fade
    Object.assign(prefs,sound.settings(JSON.stringify({...prefs,...update})))
    storage.waveSound=JSON.stringify(prefs)
    if(previous!==prefs.fade||tail&&!prefs.manualFade)cancel()
    if(!active.paused){setup();resume()}
    adjust()
    normalize(active)
    if(prepared)normalize(prepared)
    check()
  }
  const events=['play','playing','pause','waiting','seeking','seeked','timeupdate','ratechange',
    'durationchange','loadedmetadata','loadstart','emptied','ended','error','canplay']
  for(const el of all)for(const name of events)el.addEventListener(name,()=>{
    if(el!==preview&&(el===active||el===prepared))plays.event(el,name)
    if(el!==active){
      if(el===prepared){
        if(name==='playing')pitch(el)
        if(name==='pause')channels.get(el)?.pitch?.reset()
        if(name==='error'&&el.error)return failedNext()
        if(name==='loadedmetadata')normalize(el)
        if(name==='canplay')check()
      }
      return
    }
    if(tail&&(name==='pause'&&el.paused||name==='ended'||['waiting','error','seeking'].includes(name)&&tailStart!=null))stopTail()
    if(name==='pause'&&el.ended&&fade)return
    if(name==='seeking'||name==='pause'||name==='ended'||name==='error')channels.get(el)?.pitch?.reset()
    if(name==='seeked'||name==='playing')pitch(el)
    if(name==='pause'){
      clearInterval(timer)
      prepared?.pause()
    }
    if(name==='playing'){
      beginTail()
      if(fade&&prepared.paused)playNext()
      check()
    }
    if(name==='loadedmetadata')normalize(active)
    if(name==='timeupdate')check()
    if(name==='error'||name==='seeking'||name==='waiting'&&fade)cancel()
    if(name==='ended'&&fade&&prepared&&!prepared.paused&&prepared.readyState>=2&&prepared.src===nextURL()){
      options.advance()
      return
    }
    emit(name)
  })
  for(const field of ['duration','paused','ended','readyState','networkState','error','seeking'])
    Object.defineProperty(api,field,{get:()=>active[field]})
  for(const field of ['playbackRate','defaultPlaybackRate','preservesPitch'])
    Object.defineProperty(api,field,{get:()=>active[field],set:v=>{
      active[field]=v
      if(prepared){
        const mod=options.nextSettings?.().mod
        prepared[field]=mod?(field==='preservesPitch'?mod.keep:mod.rate):v
      }
    }})
  Object.defineProperties(api,{
    src:{get:()=>active.src,set:choose},
    currentTime:{get:()=>active.currentTime,set:v=>{cancel();plays.event(active,'seek');active.currentTime=v}},
    loop:{get:()=>active.loop,set:v=>{active.loop=v;if(v)cancel()}},
    volume:{get:()=>volume,set:v=>{
      if(!Number.isFinite(v))return
      volume=Math.min(1,Math.max(0,v))
      for(const channel of channels.values())channel.musicLevel(volume)
      applyVolume()
      emit('volumechange')
    }},
    outputDelay:{get:()=>channels.has(active)?
      (api.pitchLatency||0)+Math.min(.5,(graph.ctx.baseLatency||0)+(graph.ctx.outputLatency||0)):0},
    muted:{get:()=>muted,set:v=>{muted=v;applyVolume();emit('volumechange')}},
    // A disconnected device can reset just one element while the app sleeps.
    sinkId:{get:()=>all.every(el=>channels.has(el)||(el.sinkId||'')===sink)?sink:null},
    mixing:{get:()=>!!(fade||tail)},
    prepared:{get:()=>prepared?.src},
    pitchLatency:{get:()=>channels.get(active)?.pitch?.latency()||0},
    pitchUnavailable:{get:()=>blocked||!!channels.get(active)?.pitch?.unavailable()},
    processed:{get:()=>channels.has(active)}
  })
  if(typeof primary.setSinkId==='function')api.setSinkId=async id=>{
    const moved=[]
    try{
      for(const el of all)if(!channels.has(el)){
        await el.setSinkId(id)
        moved.push(el)
      }
      sink=id
    }catch(error){
      for(const el of moved)await el.setSinkId(sink)
      throw error
    }
  }
  return Object.assign(api,{
    prefs,configure,reconcile,refreshPitch,manual,
    roomSource(){
      setup(true)
      if(!graph||blocked)throw Error('No music bus')
      resume()
      return graph.roomSource()
    },
    spectrum(){
      if(active===preview||!active.src.startsWith('file:'))return
      setup(true)
      if(!graph||blocked)return
      if(!active.paused)resume()
      return graph.spectrum()
    },
    init:hooks=>{options=hooks},
    effectTarget:ctx=>channels.get(active)?.fader||ctx.destination,
    play(){
      setup()
      resume()
      normalize(active)
      const target=active
      const playing=target.play()
      if(tail)playing.catch(()=>{if(target===active&&target.paused)stopTail()})
      pitch(active)
      return playing
    },
    pause(){stopTail();active.pause();prepared?.pause()},
    removeAttribute(name){cancel();active.removeAttribute(name)},
    load(){active.load()}
  })
}

// Shared by the visible player and the audio-only tray. No UI dependencies.
function playbackRate(value){
  const rate=Number(String(value).trim().replace(',','.'))
  return Number.isFinite(rate)&&rate>0?Math.min(200,Math.max(25,Math.round(rate*100)))/100:1
}

// A single record per recording keeps track switches independent of library size.
// Preserve other fields when a newer build has written additional settings.
function createTrackPlayback(storage,warn=()=>{}){
  const rates={nm:1,ht:.75,dt:1.5,nc:1.5,dc:.75}
  const preset=(id,rate,keep)=>id==='custom'?{id,rate:playbackRate(rate),keep:keep!==false}:
    {id,rate:rates[id],keep:id!=='nc'&&id!=='dc'}
  function key(t){
    if(!t)return
    if(t.source==='превью'){
      if(t.featureId>0)return 'preview:artist:'+t.featureId
      if(t.setId>0)return 'preview:set:'+t.setId
      return
    }
    if(t.mapId>0&&Number.isSafeInteger(t.mapId))return 'map:'+t.mapId
    if(t.audio?.startsWith('file:'))return t.audio
  }
  function read(k){
    if(!k)return {}
    try{
      const data=storage.getItem('waveTrack.v1:'+k)
      if(data){
        const row=JSON.parse(data)
        if(row&&typeof row==='object'&&!Array.isArray(row))return row
      }
    }catch{}
    return {}
  }
  function mod(row){
    const m=row.mod
    if(typeof m?.id!=='string')return
    if(Object.hasOwn(rates,m.id))return preset(m.id)
    if(m.id==='custom'&&Number.isFinite(m.rate)&&m.rate>=.25&&m.rate<=2&&typeof m.keep==='boolean')
      return preset('custom',m.rate,m.keep)
  }
  function bounds(row){
    const p=row.ab
    if(Array.isArray(p)&&Number.isFinite(p[0])&&Number.isFinite(p[1])&&p[0]>=0&&p[1]-p[0]>=.25)return p
  }
  let base={id:Object.hasOwn(rates,storage.speed)||storage.speed==='custom'?storage.speed:'nm',
    rate:playbackRate(storage.customRate),keep:storage.keepPitch!=='false'}
  let original=base,k,row={},nextKey,nextValue
  const globalMod=()=>preset(base.id,base.rate,base.keep)
  function write(field,value){
    if(!k)return false
    const copy={...row}
    if(value===undefined)delete copy[field]
    else copy[field]=value
    try{
      if(Object.keys(copy).length)storage.setItem('waveTrack.v1:'+k,JSON.stringify(copy))
      else storage.removeItem('waveTrack.v1:'+k)
    }catch{warn();return false}
    row=copy
    nextValue=undefined
    return true
  }
  function setBase(value){
    const previous=base
    base=value
    nextValue=undefined
    try{
      if(value.id!==previous.id)storage.speed=value.id
      if(value.rate!==previous.rate)storage.customRate=value.rate
      if(value.keep!==previous.keep)storage.keepPitch=String(value.keep)
    }catch{warn()}
  }
  function open(t){
    k=key(t)
    row=read(k)
    nextValue=undefined
    original=base
    return mod(row)||globalMod()
  }
  function next(t){
    const id=key(t)
    if(!nextValue||nextKey!==id){
      nextKey=id
      const nextRow=read(id)
      nextValue={ab:bounds(nextRow),mod:mod(nextRow)||globalMod()}
    }
    return nextValue
  }
  function remember(enabled,id,rate,keep){
    if(enabled){
      // A user can choose NC first, then decide it belongs to this track only.
      if(write('mod',preset(id,rate,keep))&&base!==original)setBase(original)
    }else write('mod',undefined)
    return mod(row)||globalMod()
  }
  function choose(id,rate,keep){
    const value=preset(id,rate,keep)
    if(mod(row))write('mod',value)
    else setBase(id==='custom'?value:{...base,id})
    return value
  }
  return {open,next,remember,choose,available:()=>!!k,local:()=>!!mod(row),
    current:()=>mod(row)||globalMod(),bounds:()=>bounds(row),saveBounds:pair=>write('ab',pair)}
}

// Markers always refer to the unmodified audio, even when the clock is sped up.
function createSegment(audio,changed){
  let a=null,b=null,timer
  const active=()=>b!==null
  const minimum=.25
  function schedule(){
    clearTimeout(timer)
    if(!active()||audio.paused||audio.seeking||audio.ended||audio.readyState<2)return
    const remaining=b-audio.currentTime
    if(remaining<=.003||audio.currentTime<a-.01){
      audio.currentTime=a
      return
    }
    timer=setTimeout(schedule,Math.max(12,remaining*1000/audio.playbackRate))
  }
  function redraw(){
    changed(a,b)
    schedule()
  }
  function clear(){
    a=b=null
    redraw()
  }
  function mark(){
    if(active()){clear();return true}
    if(!Number.isFinite(audio.duration))return false
    const at=audio.currentTime
    if(a===null){
      if(at+minimum>audio.duration)return false
      a=at
    }else{
      if(at<a+minimum)return false
      b=at
      audio.currentTime=a
    }
    redraw()
    return true
  }
  function move(which,value){
    if(a===null||!Number.isFinite(value))return
    if(which==='A')a=Math.max(0,Math.min(value,(b??audio.duration)-minimum))
    else if(active())b=Math.min(audio.duration,Math.max(value,a+minimum))
    if(active()&&(audio.currentTime<a||audio.currentTime>=b))audio.currentTime=a
    redraw()
  }
  function restore(pair,position){
    if(!pair||!Number.isFinite(audio.duration))return false
    const [from,to]=pair
    if(!Number.isFinite(from)||!Number.isFinite(to)||from<0||to-from<minimum||to>audio.duration)return false
    a=from
    b=to
    const target=position>=a&&position<b?position:a
    if(audio.currentTime!==target)audio.currentTime=target
    redraw()
    return true
  }
  function restart(){
    if(!active())return false
    audio.currentTime=a
    return true
  }
  for(const name of ['playing','pause','seeking','seeked','timeupdate','ratechange','waiting'])
    audio.addEventListener(name,schedule)
  audio.addEventListener('durationchange',()=>{
    if(!Number.isFinite(audio.duration)||b>audio.duration)clear()
    else redraw()
  })
  const outside=time=>active()&&(time<a||time>=b)
  return {mark,clear,move,active,restart,redraw,outside,restore,points:()=>active()?[a,b]:undefined}
}

if(typeof module!=='undefined')module.exports=Object.assign(createDecks,{playbackRate,createSegment,createTrackPlayback,fullPlays})
