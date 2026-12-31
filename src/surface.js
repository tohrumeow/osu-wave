const audio=transport?.deck()??createDecks(document.querySelector('audio'),()=>document.createElement('audio'),localStorage,sound)
const surface=(()=>{
  const el=id=>document.getElementById(id)
  const root=document.documentElement
  if(player.softwareDisplay)root.classList.add('softwareDisplay')
  const wave=el('wave')
  const style=root.style
  const reduced=matchMedia('(prefers-reduced-motion: reduce)')
  // Follow the OS until the user explicitly chooses a motion setting.
  const defaults={taskbar:player.platform!=='linux',customCursor:true,liveWave:false,waveStyle:'bars',waveOrigin:'left',showRecord:true,powerSave:false,animations:null,spin:!reduced.matches,grain:38,dots:55}
  const prefs={...defaults,...JSON.parse(localStorage.appearance||'{}')}
  if(prefs.waveStyle!=='wave')prefs.waveStyle='bars'
  if(!['left','center','right'].includes(prefs.waveOrigin))prefs.waveOrigin='left'
  const groups={
    "osu!taiko": "Don|Kat",
    "Chibi": "Hatsune Miku|Hatsune Miku (Smile)|Kasane Teto|Hitori Gotoh|Gawr Gura|Gawr Gura (Grin)|Uruha Rushia",
    "Touhou Project": "Reimu Hakurei|Marisa Kirisame|Sakuya Izayoi|Flandre Scarlet|Remilia Scarlet|Cirno|Youmu Konpaku",
    "Genshin Impact": "Hu Tao|Keqing|Furina|Raiden Shogun|Nahida|Zhongli",
    "Re:Zero": "Rem|Ram|Subaru Natsuki|Emilia|Beatrice",
    "Murder Drones": "Uzi|N|V|J|Cyn|Doll",
    "The Amazing Digital Circus": "Pomni|Jax|Ragatha|Caine|Gangle|Kinger",
    "Touhou · Railgun": "Patchouli Knowledge|Mikoto Misaka",
    "Frieren": "Frieren|Frieren (Cat)",
    "Madoka Magica": "Homura Akemi|Madoka Kaname",
    "Dragon Maid": "Tohru|Kanna Kamui"
  }
  const markers=el('seekMarkers'),head=el('seekHead'),seek=el('seek')
  const originals=[...markers.querySelectorAll('[data-marker]')].map(b=>b.dataset.marker)
  const markerId=title=>title.toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/-$/,'')
  const names=new Map()
  for(const list of Object.values(groups))for(const title of list.split('|')){
    names.set(markerId(title),title)
  }
  const desktopScreen=matchMedia('(min-width:601px)')
  let markerX,trackWidth=0,stickerWidth=0,markerTimer
  function moveMarker(fraction=seek.valueAsNumber/1000,smooth=false){
    if(head.hidden)return
    clearTimeout(markerTimer)
    if(!stickerWidth||!trackWidth)return
    const x=Math.max(0,Math.min(trackWidth-stickerWidth,trackWidth*fraction-stickerWidth/2))
    if(x!==markerX){
      head.style.transform='translate3d('+x+'px,0,0)'
      markerX=x
    }
    // Read the real media clock between timeupdate events only for visible stickers.
    // Aim for subpixel steps even on short songs, independent of monitor refresh.
    if(!smooth||hidden()||el('sceneView').open||audio.paused||!audio.duration||!desktopScreen.matches)return
    const ms=Math.min(180,Math.max(saving()?80:40,160*audio.duration/(trackWidth*audio.playbackRate)))
    markerTimer=setTimeout(()=>{
      if(!audio.seeking&&!audio.paused&&!hidden()&&audio.duration)moveMarker(audio.currentTime/audio.duration,true)
    },ms)
  }
  const markerSize=new ResizeObserver(entries=>{
    for(const entry of entries){
      if(entry.target===head)stickerWidth=entry.contentRect.width
      else trackWidth=entry.contentRect.width
    }
    moveMarker()
  })
  function markChoice(){
    markers.querySelector('[aria-pressed=true]')?.setAttribute('aria-pressed','false')
    const button=markers.querySelector('[data-marker="'+prefs.seekMarker+'"]')
    button?.setAttribute('aria-pressed','true')
  }
  function selectMarker(name){
    const legacy=originals.indexOf(name)
    prefs.seekMarker=legacy>=0||names.has(name)?name:'line'
    head.hidden=prefs.seekMarker==='line'
    wave.classList.toggle('withSticker',!head.hidden)
    clearTimeout(markerTimer)
    markerSize.disconnect()
    head.style.backgroundImage=''
    if(!head.hidden){
      head.dataset.sticker=name
      head.classList.toggle("single",legacy<0)
      if(legacy<0)head.style.backgroundImage='url("assets/markers/'+name+'.png")'
      markerSize.observe(seek)
      markerSize.observe(head)
      moveMarker()
    }
    markChoice()
  }
  function markerMenu(){
    const grid=el('markerGrid')
    if(!grid.dataset.ready){
      const fragment=document.createDocumentFragment()
      for(const [name,title] of names){
        const button=document.createElement('button'),image=new Image()
        button.dataset.marker=name
        button.setAttribute('aria-label',title)
        button.setAttribute('aria-pressed','false')
        image.alt=''
        image.loading='lazy'
        image.decoding='async'
        image.src='assets/markers/thumb/'+name+'.png'
        button.append(image)
        fragment.append(button)
      }
      grid.append(fragment)
      grid.dataset.ready='true'
    }
    markChoice()
    requestAnimationFrame(()=>{
      if(el('playerPane').hidden)return
      const active=grid.querySelector('[aria-pressed=true]')
      if(active)grid.scrollTop=Math.max(0,active.offsetTop-grid.clientHeight/2)
    })
  }
  markers.onclick=e=>{
    const button=e.target.closest('button[data-marker]')
    if(!button)return
    selectMarker(button.dataset.marker)
    localStorage.appearance=JSON.stringify(prefs)
    draw()
  }
  selectMarker(prefs.seekMarker)
  // Keep the decorative layer empty when disabled. No timers in the audio host.
  const winter=el('winter'),winterPanel=el('winterPanel')
  winterPanel.onbeforetoggle=event=>{
    if(event.newState==='open'){
      const box=winter.getBoundingClientRect()
      winterPanel.style.left=Math.max(8,Math.min(innerWidth-290,box.left+box.width/2-141))+'px'
      winterPanel.style.top=box.bottom+7+'px'
    }
  }
  const snow=el('snow')
  const snowChoices=winterPanel.querySelectorAll('[data-snow]')
  if(!['classic','flakes','circles'].includes(prefs.snowStyle))prefs.snowStyle='classic'
  // Paint the small sprites once per style change. Each group covers the full window.
  let snowKey='',snowTimer=0,snowFrame=0
  const flights=[]
  // Cap the effect even on 240/360 Hz displays. No backlog of missed frames.
  function driftSnow(now){
    const t=now/1000,h=innerHeight+48
    for(const f of flights){
      const phase=(f.phase+t/f.seconds)%1
      f.dot.style.transform='translate3d('+(f.drift*Math.sin(phase*Math.PI*2)).toFixed(2)+'px,'+(phase*h-24).toFixed(2)+'px,0)'
    }
    const interval=1000/(player.softwareDisplay||audio.paused?45:60)
    snowTimer=setTimeout(()=>{snowFrame=requestAnimationFrame(driftSnow)},Math.max(1,interval-1-(performance.now()-now)))
  }
  function snowSprites(kind,n){
    const sheet=document.createElement('canvas')
    sheet.width=8*n
    sheet.height=2*n
    const c=sheet.getContext('2d')
    c.scale(2,2)
    for(let i=0;i<4;i++){
      c.save()
      c.translate((i+.5)*n,n*.5)
      c.fillStyle=c.strokeStyle='#fafaff'
      if(kind==='flakes'){
        const r=5+i
        c.lineWidth=1+i*.11
        c.lineCap='round'
        c.rotate(i*.42)
        c.beginPath()
        for(let arm=0;arm<6;arm++){
          c.moveTo(0,0);c.lineTo(0,r)
          c.moveTo(-r*.25,r*.78);c.lineTo(0,r*.55);c.lineTo(r*.25,r*.78)
          c.rotate(Math.PI/3)
        }
        c.stroke()
      }else{
        const r=kind==='classic'?1.35+i*.46:(2+i)*1.35
        c.shadowBlur=kind==='classic'?3:1
        c.shadowColor='#a0deff90'
        c.beginPath();c.arc(0,0,r,0,Math.PI*2);c.fill()
      }
      c.restore()
    }
    return sheet
  }
  // Paint four high-resolution sprites once. Move only their small layers,
  // without repainting a window-sized bitmap.
  function syncSnow(){
    const show=prefs.snow&&desktopScreen.matches&&!hidden()&&!el('sceneView').open
    const moving=show&&!root.classList.contains('still')
    const kind=prefs.snowStyle
    const key=show?kind+'/'+moving:''
    if(key===snowKey)return
    snowKey=key
    clearTimeout(snowTimer)
    cancelAnimationFrame(snowFrame)
    flights.length=0
    snow.replaceChildren()
    snow.classList.toggle('falling',!!moving)
    if(!show)return
    const n=kind==='classic'?12:kind==='flakes'?20:16
    const sheet=snowSprites(kind,n)
    // Each depth has a different horizontal order. Alternate the two front
    // depths between outer and central columns so the middle stays occupied.
    const columns=[[3,0,5,7,2,1,4,6],[1,4,7,3,0,5,6,2],[6,1,4,7,2,5,0,3],[2,5,0,4,6,3,1,7]]
    for(let i=0;i<32;i++){
      const dot=document.createElement('canvas'),v=(i*7+Math.floor(i/4))%4
      dot.width=dot.height=n*2
      dot.style.width=dot.style.height=n+'px'
      const ctx=dot.getContext('2d')
      ctx.drawImage(sheet,v*n*2,0,n*2,n*2,0,0,n*2,n*2)
      // Eight staggered heights per speed prevent synchronized empty bands.
      const band=i>>3, slot=i%8
      const phase=(slot+0.12+band*.24+((i*19)%13-6)*.014)/8
      const column=columns[band][slot]
      const offset=band<2&&column===2 ? .84 : band<2&&column===5 ? .18 : .16+((i*17)%23)/34
      dot.style.left='calc('+((column+offset)*12.5)+'% - '+(n/2)+'px)'
      dot.style.opacity=String((kind==='circles' ? .39 : .88)-(i%5)*.058)
      if(moving){
        const seconds=[23,32,27,36][band]
        flights.push({dot,phase,seconds,drift:(i%2?1:-1)*(4+i%9)})
      }else dot.style.top=(phase*98)+'%'
      snow.append(dot)
    }
    if(moving)driftSnow(performance.now())
  }
  function decorateWinter(){
    winter.classList.toggle('lit',!!(prefs.snow||prefs.garland))
    el('garland').hidden=!prefs.garland
    snow.dataset.style=prefs.snowStyle
    for(const choice of snowChoices)choice.setAttribute('aria-pressed',String(choice.dataset.snow===prefs.snowStyle))
    syncSnow()
  }
  for(const choice of snowChoices)choice.onclick=()=>{
    prefs.snowStyle=choice.dataset.snow
    prefs.snow=el('snowSwitch').checked=true
    localStorage.appearance=JSON.stringify(prefs)
    decorateWinter()
  }
  desktopScreen.addEventListener('change',syncSnow)
  el('sceneView').addEventListener('toggle',syncSnow)
  window.addEventListener('wave-visibility',syncSnow)
  window.addEventListener('wave-appearance',syncSnow)
  for(const key of ['snow','garland']){
    const control=el(key+'Switch')
    control.checked=prefs[key]===true
    control.onchange=()=>{
      prefs[key]=control.checked
      localStorage.appearance=JSON.stringify(prefs)
      decorateWinter()
    }
  }
  // Linux used to persist the hidden Windows checkbox as enabled.
  if(player.platform==='linux')prefs.taskbar=localStorage.floatingCapsule==='true'
  // Older builds stored true even when the OS blocked the switch.
  if(prefs.animations===true&&!prefs.motionChosen)prefs.animations=null
  const modes=transport?.modes
  let performanceState=modes?.read()??{mode:'standard'}
  const mode=()=>performanceState.mode
  const saving=()=>prefs.powerSave===true||mode()!=='standard'
  const noWave=()=>prefs.powerSave===true||mode()==='gaming'
  const baseMotion=()=>({baseSaving:prefs.powerSave===true,baseStill:!(prefs.animations??!reduced.matches)})
  function motionHint(){
    if(mode()==='gaming')return 'Анимация профиля приостановлена в Gaming Mode.'
    if(mode()==='light')return 'Анимация профиля приостановлена в Lightweight.'
    if(prefs.powerSave)return 'Включено энергосбережение. Отключите его в настройках оформления.'
    if(prefs.animations===false)return 'Включите «Анимации интерфейса» в настройках оформления.'
    if(prefs.animations==null&&reduced.matches)return 'В системе отключены эффекты. В плеере их можно включить в разделе «Оформление» → «Анимации интерфейса».'
    return ''
  }
  let visible=true
  const hidden=()=>!visible||document.hidden
  decorateWinter()
  const delay=el('trayDelay')
  let scrollPositions=[],focused
  let inTray=false,parked=false,timeout
  function tryDetach(){
    if(!parked||visible||!inTray)return
    try{parkDesktop(scrollPositions.find(([element])=>element===list)?.[2]??0)}
    catch(error){console.warn('Background handoff skipped',error.name)}
    // A transfer, crossfade or live session may have finished in the meantime.
    if(window.frameElement)timeout=setTimeout(tryDetach,30000)
  }
  function scheduleTray(){
    clearTimeout(timeout)
    const instant=mode()==='gaming'
    if(!inTray||!instant&&!prefs.trayDelay){
      if(parked){
        parked=false
        root.style.removeProperty('display')
        for(const [element,x,y] of scrollPositions)if(element.isConnected)element.scrollTo(x,y)
        scrollPositions=[]
        focused?.focus({preventScroll:true})
        focused=null
        window.dispatchEvent(new Event('wave-restore'))
      }
    }else if(!parked){
      timeout=setTimeout(()=>{
        if(!inTray||visible)return
        parked=true
        focused=document.activeElement
        for(const element of document.querySelectorAll('body *')){
          if(element.scrollTop||element.scrollLeft)scrollPositions.push([element,element.scrollLeft,element.scrollTop])
        }
        window.dispatchEvent(new Event('wave-park'))
        if(transport){
          tryDetach()
          if(!window.frameElement)return
        }
        // Discard the layout and paint trees. The controller must keep its
        // audio graph and event bindings through a native window replacement.
        root.style.setProperty('display','none','important')
        player.park?.()
      },instant?0:prefs.trayDelay*60000)
    }else if(transport)tryDetach()
  }
  function setTray(value){
    if(value===inTray)return
    inTray=value
    scheduleTray()
  }
  delay.onchange=()=>{
    prefs.trayDelay=Number(delay.value)
    localStorage.appearance=JSON.stringify(prefs)
    scheduleTray()
  }
  function refresh(){
    root.classList.toggle('windowHidden',hidden())
    window.dispatchEvent(new Event('wave-visibility'))
  }
  document.addEventListener('visibilitychange',refresh)
  function setVisible(value){
    if(visible===value)return
    visible=value
    refresh()
  }

  // A single, tiled noise layer keeps the grain still and cheap during playback.
  function ensurePaper(){
    if(!style.getPropertyValue('--paper'))style.setProperty('--paper','url("assets/grain.png")')
  }
  // Gaming hides the grain on the main screen. Dialogs still use it.
  if(mode()==='gaming')document.addEventListener('beforetoggle',event=>{
    if(event.target.localName==='dialog')ensurePaper()
  },true)

  function appearance(){
    if(mode()!=='gaming')ensurePaper()
    if(![0,1,5,15].includes(prefs.trayDelay))prefs.trayDelay=5
    delay.value=prefs.trayDelay
    delay.disabled=mode()==='gaming'
    root.classList.toggle('gaming',mode()==='gaming')
    if(player.softwareDisplay)root.classList.toggle('linuxLight',mode()==='light')
    const changed=root.classList.contains('saving')!==saving()
    root.classList.toggle('saving',saving())
    root.classList.toggle('still',saving()||!(prefs.animations??!reduced.matches))
    const hint=el('styleMotionHint')
    if(hint)hint.textContent=tr(motionHint())
    root.classList.toggle('custom',prefs.customCursor)
    root.classList.toggle('coverOnly',!prefs.showRecord)
    root.classList.toggle('spin',prefs.showRecord&&prefs.spin&&!saving())
    el('recordSettings').disabled=!prefs.showRecord
    el('spin').disabled=!prefs.showRecord||saving()
    el('waveHint').hidden=saving()
    el('meterSaving').hidden=!saving()
    el('animations').disabled=saving()
    style.setProperty('--grain',prefs.grain/860)
    style.setProperty('--dots',prefs.dots/100)
    for(const key of Object.keys(defaults)){
      const control=el(key)
      if(control.type==='range'){
        control.value=prefs[key]
        control.style.setProperty('--progress',control.value+'%')
      }else if(control.type==='select-one')control.value=prefs[key]
      else control.checked=prefs[key]
    }
    el('animations').checked=!root.classList.contains('still')
    prefs.motionChosen=prefs.animations!==null
    localStorage.appearance=JSON.stringify(prefs)
    player.appearance(prefs.taskbar,prefs.customCursor)
    if(changed)window.dispatchEvent(new Event('wave-power'))
    window.dispatchEvent(new Event('wave-appearance'))
  }
  for(const key of Object.keys(defaults)){
    const input=el(key)
    input.oninput=()=>{
      prefs[key]=input.type==='select-one'?input.value:input.type==='range'?Number(input.value):input.checked
      if(key==='waveStyle')prefs.liveWave=true
      if(key==='taskbar'&&player.platform==='linux')localStorage.floatingCapsule=String(prefs.taskbar)
      appearance()
      // Lightweight already suppresses motion, so powerSave emits no wave-power event.
      if(key==='powerSave'&&mode()==='light')updateWave()
    }
  }
  reduced.addEventListener('change',appearance)
  function drawMode(){
    const {base,auto,automatic}=performanceState
    el('performanceMode').value=mode()
    el('autoGame').checked=auto
    el('keepGaming').hidden=!automatic
    const text=automatic?'Игра обнаружена. Ручной выбор отменит автоматический режим до выхода из osu!.':
      base==='gaming'?'Только шкала времени. Окно выгружается сразу при уходе в трей.':
      base==='light'?'Статичная волна и уменьшенный кэш обложек. Сториборды отключены.':
      'Используются ваши настройки оформления и трея.'
    el('modeHint').textContent=(automatic?tr('Gaming Mode · автоматически')+' · ':'')+tr(text)
  }
  let releaseAfterSwitch
  function setMode(next){
    const previous=mode(),oldSaving=saving()
    performanceState=next
    drawMode()
    if(previous===mode())return
    appearance()
    if(oldSaving===saving())updateWave()
    window.dispatchEvent(new Event('wave-mode'))
    clearTimeout(releaseAfterSwitch)
    if(mode()!=='standard'&&player.releaseArtwork){
      // Abort handlers and the old decode promises still hold their buffers
      // on this stack. Coalesce rapid switches and clear after they unwind.
      releaseAfterSwitch=setTimeout(()=>{
        if(mode()!=='standard'&&!parked)player.releaseArtwork()
      },0)
    }
    scheduleTray()
  }
  if(modes){
    el('performanceOptions').hidden=false
    el('performanceMode').onchange=e=>modes.change('base',e.target.value)
    el('autoGame').onchange=e=>modes.change('auto',e.target.checked)
    el('keepGaming').onclick=()=>modes.change('base','gaming')
    el('lang').addEventListener('change',()=>queueMicrotask(drawMode))
    drawMode()
  }
  el('defaults').onclick=()=>{selectMarker('line');Object.assign(prefs,defaults,{trayDelay:5});appearance();scheduleTray()}
  appearance()

  // Stippled contours around the record, drawn only when the stage changes size.
  const field=el('halftone')
  let paintedHeight=0
  function dither(){
    if(parked)return
    if(mode()==='gaming'||player.softwareDisplay&&Number(prefs.dots)===0){
      field.width=field.height=0
      return
    }
    const w=field.clientWidth,h=field.clientHeight
    if(!w||!h)return
    // Keep the layout box and dot coordinates. The transparent tail needs
    // no backing pixels with software rendering or in Linux Lightweight. Allow for the final 3px dot.
    const trim=player.platform==='linux'&&(player.softwareDisplay||mode()==='light')
    const pixels=trim?Math.min(h,Math.ceil(h/1.45)+2):h
    if(player.softwareDisplay&&field.width===w&&field.height===pixels&&paintedHeight===h)return
    if(player.platform==='linux'){
      field.style.objectFit=trim?'none':''
      field.style.objectPosition=trim?'left top':''
    }
    field.width=w
    field.height=pixels
    paintedHeight=h
    const ctx=field.getContext('2d',{willReadFrequently:true})
    ctx.fillStyle='#ece3ea'
    // The bottom of the field is fully transparent. Keep the same grid and
    // tint without allocating and parsing a CSS colour per visible dot.
    for(let y=0;y<h/1.45;y+=5)for(let x=0;x<w;x+=5){
      const u=x/w,v=y/h
      const ripple=.08*Math.sin(u*11+v*5)+.055*Math.cos(u*20-v*13)+.03*Math.sin(u*34+v*23)
      const fade=Math.max(0,1-v*1.45)
      const edge=Math.abs(u-.48)*.55
      const level=(.24+edge+ripple-v*.72)*fade
      const random=Math.abs(Math.sin(x*34.7+y*41.11)*8123)%1
      if(level<=0 || random>level*2.7)continue
      const size=level>.47?3:level>.19?2:1
      ctx.globalAlpha=Math.min(.86,level*(.65+random))
      ctx.fillRect(x,y,size,size)
    }
  }
  if(player.softwareDisplay)window.addEventListener('wave-appearance',()=>{
    if(!field.width||Number(prefs.dots)===0)dither()
  })
  new ResizeObserver(dither).observe(field)
  window.addEventListener('wave-mode',dither)
  let viewed
  el('sleeve').onclick=()=>{
    if(innerWidth<=600){
      if(!el('artModes').hidden)el('artLive').click()
      return
    }
    if(!el('image').naturalWidth)return
    viewed=current
    const original=el('image').dataset.original||el('image').src
    el('saveCover').hidden=!viewed?.cover?.startsWith('file:')||viewed.cover!==original
    el('coverStatus').hidden=true
    el('wideCover').src=original
    el('coverView').showModal()
  }
  el('coverView').onclick=()=>el('coverView').close()
  el('coverView').addEventListener('close',()=>{
    const cover=el('wideCover')
    cover.removeAttribute('src')
    if(mode()!=='standard')player.releaseArtwork?.()
  })
  el('saveCover').onclick=async event=>{
    event.stopPropagation()
    const button=el('saveCover'),status=el('coverStatus')
    button.disabled=true
    status.hidden=true
    try{
      const result=await player.saveCover(viewed.audio,viewed.cover,viewed.coverOwner).catch(()=>'error')
      if(result==='cancel')return
      status.textContent=tr(result==='saved'?'Оригинал сохранён':'Не удалось сохранить обложку')
      status.hidden=false
    }finally{button.disabled=false}
  }

  let peaks,peaksSource,decoder,sketch,staticBars
  const sketches=new Map()
  function stopSketch(){sketch?.cancel()}
  function streamWave(src){
    if(sketches.has(src))return Promise.resolve(sketches.get(src))
    if(sketch?.src===src)return sketch.promise
    stopSketch()
    const job=sketch={src}
    job.promise=new Promise(resolve=>{
      let worker,timeout
      function finish(result){
        if(sketch!==job)return
        clearTimeout(timeout)
        worker?.terminate()
        sketch=null
        if(result){
          if(sketches.size>=6)sketches.delete(sketches.keys().next().value)
          sketches.set(src,result)
        }
        resolve(result)
      }
      job.cancel=()=>finish(undefined)
      try{
        worker=new Worker('waveform-worker.js')
        worker.onmessage=e=>finish(e.data?.length===1200?e.data:null)
        worker.onerror=()=>finish(null)
        timeout=setTimeout(()=>finish(null),15000)
        worker.postMessage({src,duration:audio.duration,reuseInput:player.platform==='linux'&&mode()==='light'})
      }catch{finish(null)}
    })
    return job.promise
  }
  const cache=new Map(),pending=new Map()
  let levels={}
  try{
    const saved=JSON.parse(localStorage.waveLevels)
    if(saved&&typeof saved==='object'&&!Array.isArray(saved))levels=saved
  }catch{}
  function remember(src,db){
    if(!audio.prefs.normalize||levels[src]===db)return
    levels[src]=db
    const keys=Object.keys(levels)
    if(keys.length>1000)delete levels[keys[0]]
    try{localStorage.waveLevels=JSON.stringify(levels)}catch{}
  }
  function level(src){
    const db=cache.get(src)?.db??levels[src]
    if(Number.isFinite(db)&&db>=-15&&db<=6){remember(src,db);return db}
  }
  const clips=new Map()
  let meter,live,frame,stamp=0
  function stopLive(){
    cancelAnimationFrame(frame)
    frame=0
    meter?.close()
    meter=live=null
  }
  function animate(now){
    if(!meter&&!clips.has(audio.src)){stopLive();return}
    frame=requestAnimationFrame(animate)
    if(now-stamp<15)return
    stamp=now
    live=meter?meter.levels(now):clipLevels(120,1,previewBins)
    draw(true)
  }
  // Read a window of the existing clip envelope. Remote playback stays outside Web Audio.
  const previewBins=new Float32Array(120)
  function clipLevels(count,scale=1,out){
    const data=clips.get(audio.src)
    if(!data||!audio.duration||audio.paused||audio.ended||noWave())return
    const start=Math.floor(audio.currentTime/audio.duration*data.length)-Math.floor(count/2)
    const result=out||new Array(count)
    for(let i=0;i<count;i++)result[i]=(data[start+i]||0)*scale
    return result
  }
  function syncLive(){
    const local=audio.src?.startsWith('file:')
    if(!prefs.liveWave||saving()||audio.paused||audio.ended||hidden()||
       (!local&&!clips.has(audio.src))||!wave.clientWidth||el('sceneView').open){
      stopLive()
      return draw()
    }
    if(local&&!meter)try{meter=audio.spectrum()}catch{}
    if((meter||!local)&&!frame)frame=requestAnimationFrame(animate)
  }
  for(const name of ['playing','pause','ended','emptied'])audio.addEventListener(name,syncLive)
  for(const name of ['wave-visibility','wave-appearance'])window.addEventListener(name,syncLive)
  new MutationObserver(syncLive).observe(el('sceneView'),{attributes:true,attributeFilter:['open']})
  // Remap only the live spectrum. Playback time always increases to the right.
  const bands=new Float32Array(120)
  function orderedBands(data){
    const n=data.length
    if(prefs.waveOrigin==='left')return data
    if(prefs.waveOrigin==='right'){
      for(let i=0;i<n;i++)bands[i]=data[n-1-i]
    }else{
      const half=Math.floor(n/2)
      for(let i=0;i<half;i++){
        const a=data===previewBins?half-1-i:2*i,b=data===previewBins?half+i:a+1
        bands[half-1-i]=bands[n-half+i]=Math.max(data[a],data[b])
      }
      if(n%2)bands[half]=data[0]
    }
    return bands
  }
  function drawBars(ctx,data,width,height,progress,minHeight){
    const levels=orderedBands(data),step=width/data.length,bar=step*.57
    for(let i=0;i<data.length;i++){
      const value=levels[i],h=Math.max(minHeight,height*value),x=(i+.5)*step
      ctx.globalAlpha=(117+value*130)/255
      ctx.fillStyle=x<=width*progress?'#ff8fb7':'#fff4fc'
      ctx.fillRect(x-bar/2,(height-h)/2,bar,h)
    }
    ctx.globalAlpha=1
  }
  function drawLine(ctx,data,width,height,progress,scale=1){
    if(!prefs.liveWave||prefs.waveStyle!=='wave'||!data?.length||audio.paused||audio.ended||saving())return false
    const levels=orderedBands(data),n=data.length,step=width/n
    const center=height/2,depth=Math.min(height*.34,24*scale)
    // Smooth only neighboring frequencies. Silence gives a straight line,
    // and a sustained note holds its shape without a time-based oscillator.
    ctx.globalAlpha=1
    ctx.lineWidth=1.6*scale
    ctx.strokeStyle='#ff689e'
    ctx.beginPath()
    let y=center
    for(let i=0;i<n;i++){
      const x=(i+.5)*step
      const avg=(levels[Math.max(0,i-1)]+2*levels[i]+levels[Math.min(n-1,i+1)])*.25
      const distance=prefs.waveOrigin==='center'?Math.abs(2*x/width-1):
        prefs.waveOrigin==='right'?1-x/width:x/width
      const next=center-depth*avg*(.55+.45*avg)*(1-distance**2)
      if(!i)ctx.moveTo(0,next)
      else ctx.quadraticCurveTo(x-step,y,x-step/2,(y+next)/2)
      y=next
    }
    ctx.quadraticCurveTo(width-step/2,y,width,y)
    ctx.stroke()
    return true
  }
  // Size the canvas before paint, without forcing a layout when the clock
  // or playback position just changed. The sticker has a taller canvas.
  let paintedBars=null,waveBox={width:0,height:0,rail:0}
  let passiveStep=null
  function draw(fromMeter=false,canvasStep){
    if(canvasStep!==undefined)passiveStep=canvasStep
    // Time updates already drive the seek control. Let the next live frame paint it once.
    if(frame&&live&&fromMeter!==true)return
    if(mode()==='gaming'){
      paintedBars=null
      if(wave.width)wave.width=wave.height=0
      return
    }
    if(hidden()||el('sceneView').open)return
    const {width,height:canvasHeight,rail}=waveBox
    if(!width||!canvasHeight)return
    // Give the sticker headroom without changing bar height or seek coordinates.
    const height=head.hidden?canvasHeight:rail
    if(!height)return
    const inset=(canvasHeight-height)/2
    const ratio=window.devicePixelRatio
    if(wave.width!==Math.round(width*ratio)||wave.height!==Math.round(canvasHeight*ratio)){
      paintedBars=null
      wave.width=Math.round(width*ratio)
      wave.height=Math.round(canvasHeight*ratio)
    }
    const seekValue=passiveStep??Number(el('seek').value)
    const progress=seekValue/1000
    const levels=live
    const count=levels?levels.length:Math.floor(width/4)
    if(!levels&&peaks&&staticBars?.length!==count)staticBars=waveformBars(peaks,count)
    // When rendering an unchanged envelope, repaint just the band
    // crossed by the playhead. Keep physical pixel boundaries on fractional DPI.
    const last=paintedBars
    const partial=!levels&&peaks&&last&&staticBars===last.bars&&
      last.ratio===ratio&&last.height===height&&last.width===width&&last.line===head.hidden
    // On long songs consecutive audio ticks can produce the exact same
    // playhead and the exact same set of lit bars. Keep marker, clock and
    // input updates independent, but leave the canvas untouched in this case.
    if(partial&&player.platform==='linux'&&mode()==='light'&&
       (!head.hidden||Math.round((width-2)*progress)===Math.round((width-2)*last.progress))&&
       Math.ceil(seekValue*count/1000)===Math.ceil(Math.round(last.progress*1000)*count/1000))return
    const ctx=wave.getContext('2d')
    ctx.setTransform(ratio,0,0,ratio,0,inset*ratio)
    paintedBars=!levels&&peaks?{bars:staticBars,width,height,ratio,progress,line:head.hidden}:null
    let first=0,limit=count,clipped=false
    if(partial){
      if(progress===last.progress)return
      first=Math.max(0,Math.floor(Math.min(progress,last.progress)*count)-2)
      limit=Math.min(count,Math.ceil(Math.max(progress,last.progress)*count)+2)
      // Clip in the gaps. A cut through an antialiased edge can blend it twice.
      const gap=i=>Math.round((Math.floor(i*width/count)-1)*ratio)
      const x=first?gap(first):0
      const end=limit===count?wave.width:gap(limit)
      // At 1x, each touched bar and the plain head are already inside
      // this integer band. No path, clip or graphics state stack is needed.
      if(player.softwareDisplay&&mode()==='light'&&head.hidden&&ratio===1){
        ctx.clearRect(x,0,end-x,wave.height)
      }else{
        clipped=true
        ctx.save()
        ctx.resetTransform()
        ctx.beginPath()
        ctx.rect(x,0,end-x,wave.height)
        ctx.clip()
        ctx.clearRect(x,0,end-x,wave.height)
        ctx.setTransform(ratio,0,0,ratio,0,inset*ratio)
      }
    }else if(player.softwareDisplay)ctx.clearRect(-1,-inset-1,width+2,canvasHeight+2)
    else ctx.clearRect(0,-inset,width,canvasHeight)
    if(!peaks&&!levels){
      ctx.fillStyle='#625f65'
      ctx.fillRect(0,height/2-1,width,3)
      ctx.fillStyle='#ff75a5'
      ctx.fillRect(0,height/2-1,width*progress,3)
    }else if(levels){
      if(!drawLine(ctx,levels,width,height,progress))drawBars(ctx,levels,width,height,progress,2)
    }else{
      for(let i=first;i<limit;i++){
        const size=Math.max(2,Math.round(staticBars[i]*(height-4)))
        ctx.fillStyle=i/count<progress?'#ff7aa9':'#8d8a91'
        ctx.fillRect(Math.floor(i*width/count),Math.round((height-size)/2),2,size)
      }
    }
    if(head.hidden){
      ctx.fillStyle='#ff7eac'
      ctx.fillRect(Math.round((width-2)*progress),0,2,height)
    }
    if(clipped)ctx.restore()
  }
  // The range and clocks may have just changed. Reuse the last measured
  // canvas dimensions instead of forcing style/layout on each software frame.
  const waveSize=new ResizeObserver(()=>{
    waveBox={width:wave.clientWidth,height:wave.clientHeight,rail:el('seek').clientHeight}
    syncLive();draw()
  })
  waveSize.observe(wave)
  waveSize.observe(el('seek'))
  function envelope(buffer,detail=false){
    const channel=buffer.getChannelData(0)
    const right=buffer.numberOfChannels>1?buffer.getChannelData(1):null
    const count=detail?Math.min(64000,Math.max(1200,Math.ceil(buffer.duration*120))):1200
    const result=new Float32Array(count)
    const stride=channel.length/result.length
    let max=.001
    for(let i=0;i<result.length;i++){
      let total=0
      const start=Math.floor(i*stride)
      const end=Math.min(channel.length,Math.max(start+1,Math.floor((i+1)*stride)))
      for(let j=start;j<end;j+=3)total+=right?(channel[j]**2+right[j]**2)/2:channel[j]**2
      result[i]=Math.sqrt(total/Math.ceil((end-start)/3))
      max=Math.max(max,result[i])
    }
    if(detail)return Uint8Array.from(result,n=>Math.round(255*Math.pow(n/max,1.7)))
    return result.map(n=>Math.pow(n/max,1.7))
  }
  // Background comparisons wait for waveform decoding, never the reverse.
  let worker,idle,comparison,cancelDecode
  function releaseWorker(){
    worker?.terminate()
    worker=null
  }
  async function compactDecode(bytes,compact){
    clearTimeout(idle)
    try{
      worker??=new Worker('analysis-worker.js')
      const planes=await new Promise(resolve=>{
        const timeout=setTimeout(()=>{releaseWorker();resolve(null)},20000)
        cancelDecode=()=>{clearTimeout(timeout);releaseWorker();resolve(null)}
        worker.onmessage=e=>{clearTimeout(timeout);resolve(e.data)}
        worker.onerror=()=>{clearTimeout(timeout);releaseWorker();resolve(null)}
        worker.postMessage(compact?{bytes,compact:true}:bytes,[bytes])
      })
      if(planes?.signature)return planes
      if(planes)return {numberOfChannels:planes.length,sampleRate:8000,getChannelData:i=>planes[i]}
    }finally{cancelDecode=null;idle=setTimeout(releaseWorker,1800)}
  }
  async function readAudio(src,signal,matching=false,compact=false){
    if(matching){
      if(sketch)await sketch.promise
      await Promise.all([...pending.values()].map(request=>request.promise))
      if(saving()||parked)return
    }
    return sound.readAudio(src,signal,()=>decoder??=new OfflineAudioContext(1,1,8000),transport&&matching?bytes=>compactDecode(bytes,compact):null)
  }
  // Share one local decode between the waveform and the level estimate.
  async function decode(src,signal,detail){
    try{
      const buffer=await readAudio(src,signal)
      if(signal.aborted||!buffer)return
      const db=level(src)??sound.correction(buffer.getChannelData(0),buffer.sampleRate)
      const result=cache.get(src)??{peaks:envelope(buffer),db}
      // Reuse the same decode for close-up editing. Keep at most 64 KB
      // per entry and never retain the decoded audio in the waveform cache.
      if(detail)result.detail=envelope(buffer,true)
      if(!cache.has(src)&&cache.size>=6)cache.delete(cache.keys().next().value)
      cache.set(src,result)
      remember(src,db)
      return result
    }catch(error){
      if(!signal.aborted)console.warn('Waveform unavailable',error.name)
    }
  }
  async function analyze(src,detail){
    if(!src.startsWith('file:'))return
    const cached=cache.get(src)
    if(cached&&(detail!=='zoom'||cached.detail))return cached
    if(pending.has(src)&&!pending.get(src).signal.aborted)return pending.get(src).promise
    const request=new AbortController()
    request.promise=decode(src,request.signal,detail).finally(()=>{
      if(pending.get(src)===request)pending.delete(src)
    })
    pending.set(src,request)
    return request.promise
  }
  audio.addEventListener('loadstart',()=>{
    if(sketch?.src!==audio.src)stopSketch()
    stopLive()
    for(const [src,request] of pending)if(src!==audio.src&&src!==audio.prepared){
      request.abort()
      pending.delete(src)
    }
    peaks=staticBars=peaksSource=null
    draw()
  })
  let clipJob
  function previewEnvelope(src,id){
    if(clipJob?.src===src)return clipJob.promise
    const job=clipJob={src}
    return job.promise=readClip(src,id).finally(()=>{if(clipJob===job)clipJob=null})
  }
  async function readClip(src,id){
    if(clips.has(src))return clips.get(src)
    try{
      const bytes=await player.previewWave(id)
      if(!bytes?.byteLength||audio.src!==src||noWave()||hidden())return
      decoder??=new OfflineAudioContext(1,1,8000)
      const result=envelope(await decoder.decodeAudioData(bytes instanceof ArrayBuffer?bytes:bytes.buffer?.byteLength===bytes.byteLength?bytes.buffer:new Uint8Array(bytes).buffer))
      if(audio.src!==src||noWave()||hidden())return
      if(clips.size>=12)clips.delete(clips.keys().next().value)
      clips.set(src,result)
      return result
    }catch{ /* The seek bar stays usable even if the public preview is unavailable. */ }
  }
  async function waveform(){
    const src=audio.src
    // Audio playback and normalization have their own paths. A hidden waveform
    // alone should never read and decode the entire track in the tray.
    if(hidden()||noWave()||!src||audio.duration>1200)return
    const preview=src.match(/^https:\/\/b\.ppy\.sh\/preview\/([1-9]\d{0,9})\.mp3$/)
    // Only the envelope is needed here. Leave the playback decoder and
    // level calculation alone when normalization or a mixer needs PCM.
    const stream=(mode()==='light'||!!transport)&&!audio.prefs.normalize&&src.startsWith('file:///')&&!cache.has(src)&&!pending.has(src)
    let result=stream?await streamWave(src):null
    if(src!==audio.src||noWave()||hidden()||result===undefined)return
    if(!result)result=preview?await previewEnvelope(src,+preview[1]):(await analyze(src))?.peaks
    if(!result||src!==audio.src||noWave()||hidden())return
    staticBars=null
    peaks=result
    peaksSource=src
    if(preview)syncLive()
    draw()
  }
  audio.addEventListener('loadedmetadata',waveform)
  window.addEventListener('wave-visibility',()=>{
    if(hidden())stopSketch()
    if(!hidden()&&!peaks&&audio.readyState>=1)waveform()
  })
  function updateWave(){
    // Standard and Lightweight use the same static envelope. Keep a
    // matching decode in flight instead of restarting it on a mode change.
    const reuse=!noWave()&&!audio.prefs.normalize&&!hidden()&&audio.src?.startsWith('file:')
    if(!reuse||sketch?.src!==audio.src)stopSketch()
    sketches.clear()
    if(saving()){
      clips.clear()
      cache.clear()
      comparison?.abort()
      cancelDecode?.()
      clearTimeout(idle)
      releaseWorker()
    }
    // Drop the idle full-file decoder when moving to the streaming or seek-only path.
    // An active normalizer still needs the original analysis, including during a crossfade.
    if(saving()&&!audio.prefs.normalize){
      for(const request of pending.values())request.abort()
      pending.clear()
      decoder=null
    }
    if(reuse&&peaksSource===audio.src&&peaks?.length===1200)return syncLive()
    if(!noWave())return waveform()
    peaks=staticBars=peaksSource=null
    draw()
  }
  window.addEventListener('wave-power',updateWave)
  async function samples(t,compact=false){
    const request=comparison=new AbortController()
    const buffer=await readAudio(t.audio,request.signal,true,compact)
    if(comparison===request)comparison=null
    if(!buffer||buffer.signature)return buffer
    // decodeAudioData retains the file's channel count. Compare the same
    // mono signal even if one of the speed edits was exported in stereo.
    const mono=buffer.getChannelData(0)
    if(buffer.numberOfChannels>1){
      const right=buffer.getChannelData(1)
      for(let i=0;i<mono.length;i++)mono[i]=(mono[i]+right[i])*.5
    }
    return mono
  }
  window.addEventListener('wave-park',()=>{
    stopSketch()
    sketches.clear()
    if(!el('coverView').open)el('wideCover').removeAttribute('src')
    field.width=field.height=0
    cache.clear()
    clips.clear()
  })
  window.addEventListener('wave-restore',()=>{
    dither()
  })
  return {lyricEnvelope:()=>peaksSource===audio.src?peaks:null,clipLevels,markerMenu,moveMarker,drawBars,drawLine,draw,analyze,level,waveReady:()=>peaks?.length===1200,samples,saving,hidden,setVisible,setTray,mode,setMode,baseMotion,motionHint,parked:()=>parked}
})()

// Keep short accents even when the peak falls between two displayed columns.
// Only recompute when the envelope or the number of columns changes.
function waveformBars(data,count){
  const bars=new Float32Array(count)
  for(let i=0;i<count;i++){
    const first=Math.floor(i*data.length/count)
    const end=Math.max(first+1,Math.floor((i+1)*data.length/count))
    let peak=0,sum=0
    for(let j=first;j<end;j++){
      peak=Math.max(peak,data[j])
      sum+=data[j]
    }
    bars[i]=Math.min(1,(.68*peak+.32*sum/(end-first))**.78)
  }
  return bars
}
