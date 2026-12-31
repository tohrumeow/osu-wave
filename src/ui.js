const $=id=>document.getElementById(id)
// Clicking a control must not leave the keyboard indicator behind.
document.addEventListener('pointerdown',()=>document.documentElement.classList.remove('keyFocus'),true)
document.addEventListener('keydown',e=>{
  if(e.key==='Tab'||e.key.startsWith('Arrow')&&!e.target.matches?.('input:not([type=range]),textarea,[contenteditable]'))
    document.documentElement.classList.add('keyFocus')
},true)
const editSongName=bindNameSettings()
document.querySelectorAll('[data-win]').forEach(el=>el.onclick=()=>player.window(el.dataset.win))
document.querySelectorAll('.exit').forEach(el=>el.onclick=()=>el.closest('dialog').close())

let all=[],visible=[],current,filter='Все',busy=false,pending=false,timer
let phoneRows=[],phoneRevision='',phoneLive=false,phoneObject='',phoneLoading
const phoneCache=new Map(),phoneArt=new Map()
let fetchingArt=false
function phoneProgress(progress){
  const status=$('phoneTransfer')
  status.hidden=!phoneLoading
  if(!phoneLoading)return
  const loaded=progress?.id===phoneLoading.phoneId&&progress.total
  status.textContent=loaded?tr('Загрузка с телефона…')+' '+Math.round(100*progress.loaded/progress.total)+'% · '+(progress.total/1048576).toFixed(1)+' MB':
    tr('Ожидание телефона…')
}
async function fetchPhoneArt(){
  if(fetchingArt||!phoneRevision)return
  const version=phoneRevision
  const wanted=[...new Set([current,...Array.from(rows.children,row=>row.track)].filter(t=>
    t?.phoneVersion===version&&!t.artChecked&&!t.cover))].slice(0,6)
  if(!wanted.length)return
  fetchingArt=true
  try{
    const result=await player.connect('phoneCovers',{version,ids:wanted.map(t=>t.phoneId)})
    if(version!==phoneRevision)return
    wanted.forEach((t,i)=>{
      t.artChecked=true
      const jpeg=result?.[i]
      if(!jpeg)return
      t.cover='data:image/jpeg;base64,'+jpeg
      phoneArt.set(t,true)
      if(phoneArt.size>120){
        const old=phoneArt.keys().next().value
        phoneArt.delete(old)
        old.cover='';old.artChecked=false
      }
      for(const row of rows.children)if(row.track===t){
        const img=new Image()
        img.alt='';img.src=t.cover
        row.querySelector('.thumb')?.replaceChildren(img)
      }
      if(current===t)caption()
    })
  }catch{for(const t of wanted)t.artChecked=true}
  finally{fetchingArt=false;setTimeout(fetchPhoneArt,100)}
}
async function phoneCatalog(state){
  phoneProgress(state.phoneProgress)
  const version=state.connected&&state.phoneVersion||''
  const live=!!state.recent
  if(version===phoneRevision&&live===phoneLive)return
  phoneLive=live
  phoneCache.clear();phoneArt.clear()
  phoneRevision=version
  phoneRows=[]
  if(current?.phoneVersion&&current.phoneVersion!==version)select(undefined)
  if(version){
    const songs=await player.connect('phoneTracks',{version}).catch(()=>null)
    if(version!==phoneRevision)return
    if(Array.isArray(songs)){
      const match=music.index(all)
      phoneRows=songs.map((t,id)=>{
        const local=t.setId&&t.mapId&&match(t)
        const exact=local?.audio?.startsWith('file:')&&music.copies(local).some(copy=>
          copy.setId===t.setId&&(copy.mapId===t.mapId||copy.charts?.some(c=>c.mapId===t.mapId)))
        return {...t,phoneVersion:version,phoneId:id,localAudio:exact?local.audio:null,
          cover:exact?local.cover:null,audio:'phone:'+version+'/'+id,source:'На телефоне',
          charts:[0,1,2,3].filter(m=>t.modes&(1<<m)).map(mode=>({mode,mapId:t.mapId}))}
      })
    }
  }
  if(filter==='phone'||filter==='fav')render(true)
}
async function loadPhone(t){
  if(phoneLoading===t)return false
  if(t.phoneVersion!==phoneRevision)return false
  if(t.localAudio){
    phoneObject=t.localAudio
    audio.src=phoneObject
    audio.playbackRate=speeds[speed]
    return true
  }
  phoneLoading=t
  phoneProgress()
  try{
    const bytes=phoneCache.get(t.audio)||await player.connect('phoneAudio',{version:t.phoneVersion,id:t.phoneId})
    if(current!==t||phoneLoading!==t||phoneRevision!==t.phoneVersion)return false
    if(!(bytes instanceof Uint8Array)||!bytes.length)throw Error()
    if(bytes.length<=16*1048576){
      if(phoneCache.size>=3)phoneCache.delete(phoneCache.keys().next().value)
      phoneCache.set(t.audio,bytes)
    }
    phoneObject=URL.createObjectURL(new Blob([bytes]))
    audio.src=phoneObject
    audio.playbackRate=speeds[speed]
    return true
  }catch{if(current===t)toast(tr('Не удалось получить трек с телефона'));return false}
  finally{if(phoneLoading===t){phoneLoading=null;phoneProgress()}}
}
let handleMedia,roomSession
let apiActive=false,apiTrackId,apiSource,apiLast,apiRevision=0
const journal=createListening(localStorage,music,()=>toast(tr('Не удалось сохранить изменения')))
const chartFilters=bindChartFilters()
const libraryUI=bindLibraryModes()
const lineup=createPlayOrder()
let returning=transport?.resume()
if(returning){
  lineup.resume(returning.queue)
  current=lineup.active()
  account.resume(returning.play)
}
let matchTimer,scrollIdle,pendingMatches=false
function applyMatches(){
  clearTimeout(matchTimer)
  // Regrouping thousands of songs replaces the queue and the mounted list.
  // Coalesce matches discovered while dragging the scrollbar into one pass.
  if(scrollIdle){pendingMatches=true;return}
  pendingMatches=false
  // Don't rebuild the list in the middle of a click, drag or menu action.
  if(busy||document.querySelector('dialog:modal,:popover-open,.lifting,.row:active,.queueItem:active')){
    matchTimer=setTimeout(applyMatches,400)
    return
  }
  load('matches')
}
const audioMatches=recordings.create(localStorage,surface.samples,applyMatches)
audioMatches.pause(surface.saving())
window.addEventListener('wave-power',()=>{
  audioMatches.pause(surface.saving())
  publish()
})
const queuePanel=createQueuePanel(lineup)
let hasDownloads=false
let order=Object.hasOwn(libraryTools.labels,localStorage.order)?localStorage.order:'recent'
const lengths=libraryTools.index(()=>render(true,false,false,true),surface.hidden)
window.addEventListener('wave-visibility',lengths.resume)
document.addEventListener('visibilitychange',lengths.resume)
$('query').title='length>=120 length<240'
const fav=new Set(JSON.parse(localStorage.favorites||'[]'))
const previewLikes=JSON.parse(localStorage.previewLikes||'{}')
const speeds={ht:.75,nm:1,dt:1.5,nc:1.5,dc:.75,custom:playbackRate(localStorage.customRate)}
const nightcore=createNightcore(audio,$('drums'),()=>outputs.effects())
const hitPlayer=createHitPlayer(audio,()=>outputs.effects(),value=>changeVolume(value,true))
const outputs=transport?transport.outputs(outputRenderer(),key=>toast(tr(key))):createAudioOutput({
  audio,media:navigator.mediaDevices,storage:localStorage,makeContext:()=>new AudioContext(),
  canRoute:typeof AudioContext!=='undefined'&&typeof AudioContext.prototype.setSinkId==='function',
  changed:outputRenderer(),notice:key=>toast(tr(key))
})
const trackPrefs=createTrackPlayback(localStorage,()=>toast(tr('Не удалось сохранить изменения')))
const segment=bindSegment()
const tonePrefs=wavePitch.preferences(localStorage,()=>toast(tr('Недостаточно места')))
audio.init({
  context:()=>outputs.effects(),changed:()=>{nightcore.sync();hitPlayer.sync();drawTone()},
  unavailable:()=>toast(tr('Обработка звука недоступна')),
  pitch:next=>tonePrefs.value(next?lineup.nextTrack():current),
  level:surface.level,analyze:surface.analyze,
  next:()=>lineup.nextTrack()?.audio,nextSettings:()=>trackPrefs.next(lineup.nextTrack()),advance:()=>step(1,false),
  segment:()=>$('enableAB').checked||roomSession?.hosting()
})
bindSoundMenus()
let speed=Object.hasOwn(speeds,localStorage.speed)?localStorage.speed:'nm'
function toast(s,undo){
  $('toast').textContent=s
  $('toast').hidden=false
  if(undo){
    const b=tag('button',tr('Отменить'))
    b.onclick=()=>{$('toast').hidden=true;undo()}
    $('toast').append(b)
  }
  clearTimeout(timer)
  timer=setTimeout(()=>$('toast').hidden=true,4200)
}
function restoreTrack(row){
  if(!journal.restore(row))return
  if(!current)restoreSession()
  render(true)
  toast(tr('Трек восстановлен'))
}
function hideTrack(t){
  const row=journal.hide(t)
  if(!row)return
  const next=lineup.exclude(journal.hidden)
  if(current&&journal.hidden(current))select(next,!!next&&!audio.paused)
  else{saveOrder();queuePanel.draw()}
  render(true)
  toast(tr('Трек скрыт'),()=>restoreTrack(row))
}
function tag(name,text,cls=''){
  const el=document.createElement(name)
  el.textContent=text||''
  el.className=cls
  return el
}
function favorite(t){
  if(!t)return
  const key=music.favoriteKey(t)
  if(music.contains(fav,t)){
    for(const id of music.keys(t)){
      fav.delete(id)
      delete previewLikes[id]
    }
  }else{
    fav.add(key)
    if((t.setId||t.featureId)&&t.source==='превью')previewLikes[key]=music.ref(t)
  }
  localStorage.previewLikes=JSON.stringify(previewLikes)
  localStorage.favorites=JSON.stringify([...fav])
  window.dispatchEvent(new Event('connect-library'))
  if(filter==='fav'||filter==='profile'||filter==='artist')render(true)
  update()
}
// The decoder can scale JPEG at decode time, before allocating a full
// RGBA bitmap. Keep the original route for other formats and older runtimes.
async function smallJpeg(blob,size,signal,sleeve=false){
  if(typeof ImageDecoder==='undefined')return
  const decoder=new ImageDecoder({type:'image/jpeg',data:blob.stream(),desiredWidth:size*2,desiredHeight:size*2})
  const stop=()=>decoder.close()
  signal?.addEventListener('abort',stop,{once:true})
  try{
    const {image}=await decoder.decode()
    // JPEG subsampling uses discrete steps. Never stretch a smaller
    // native frame to fill the square sleeve. Use the original path.
    if(sleeve&&Math.min(image.displayWidth,image.displayHeight)<size){
      image.close()
      return
    }
    return image
  }finally{
    signal?.removeEventListener('abort',stop)
    if(!sleeve||!signal?.aborted)decoder.close()
  }
}
// Software-rendered Linux desktops share the reduced modes’ first-load path.
const efficientLinuxDesktop=()=>player.platform==='linux'&&(player.softwareDisplay||surface.mode()!=='standard')
// Scale display copies only. Leave export, zoom and storyboards alone.
async function thumbnail(url,size,signal,aspect=1){
    const response=await fetch(url,{signal})
    if(!response.ok||Number(response.headers.get('content-length'))>16*1024*1024){
      await response.body?.cancel()
      return url
    }
    const blob=await response.blob()
    // Lazer resources have no file extension. Preserve animated formats.
    const header=new Uint8Array(await blob.slice(0,256).arrayBuffer())
    const png=header[0]===137&&header[1]===80&&header[2]===78&&header[3]===71
    if(png){
      // Only shrink confirmed static PNGs. Animation control precedes the
      // first IDAT. On long ancillary headers let the browser decide.
      if(aspect===1&&surface.mode()==='standard'&&size>112)return url
      const view=new DataView(header.buffer,header.byteOffset,header.byteLength)
      let found=false
      for(let pos=8;pos+8<=header.length;pos+=12+view.getUint32(pos)){
        const kind=view.getUint32(pos+4)
        if(kind===0x6163544c)return url
        if(kind===0x49444154){found=true;break}
      }
      if(!found)return url
    }else if(header[0]!==255||header[1]!==216||header[2]!==255)return url
    if(signal?.aborted)return
    // The full-size JPEG can overlap the waveform worker on first play.
    // Request native JPEG scaling for the Linux Lightweight sleeve too.
    // Abort closes this decoder if the restored track is replaced mid-load.
    const sleeve=size>112&&aspect===1&&player.platform==='linux'&&surface.mode()==='light'
    const small=!png&&(size<=112||sleeve)?await smallJpeg(blob,size,signal,sleeve).catch(()=>null):null
    if(signal?.aborted){small?.close();return}
    // Avoid upscaling small static PNGs before immediately reducing them again.
    // The width is the unsigned IHDR field, after the signature and chunk header.
    const compactPng=png&&efficientLinuxDesktop()&&header.length>=24
    const widthHint=compactPng?new DataView(header.buffer,header.byteOffset,header.byteLength).getUint32(16):0
    const resizeWidth=widthHint?Math.min(widthHint,2*size):2*size
    const image=small||await createImageBitmap(blob,{resizeWidth,resizeQuality:'medium'})
    try{
      if(signal?.aborted)return
      const w=image.displayWidth||image.width,h=image.displayHeight||image.height
      const width=Math.min(w,h*aspect),height=width/aspect
      const canvas=document.createElement('canvas')
      canvas.width=Math.min(size,Math.round(width))
      canvas.height=Math.max(1,Math.round(canvas.width/aspect))
      const ctx=canvas.getContext('2d',{alpha:png,willReadFrequently:true})
      ctx.imageSmoothingQuality='high'
      ctx.drawImage(image,(w-width)/2,(h-height)/2,width,height,0,0,canvas.width,canvas.height)
      image.close()
      const jpeg=await new Promise(resolve=>canvas.toBlob(resolve,png?'image/png':'image/jpeg',size>112 ? .96 : .9))
      canvas.width=canvas.height=0
      if(!jpeg)return url
      return new Promise(resolve=>{
        const reader=new FileReader()
        reader.onload=()=>resolve(reader.result)
        reader.onerror=()=>resolve(url)
        reader.readAsDataURL(jpeg)
      })
    }finally{image.close()}
}
const rowCover=(()=>{
  const cache=new Map(),waiting=new Map()
  let firstBatch=true,startupReleased=false
  const limit=()=>surface.mode()==='gaming'?16:surface.mode()==='light'?32:128
  function trim(){while(cache.size>limit())cache.delete(cache.keys().next().value)}
  window.addEventListener('wave-mode',trim)
  let running=0,epoch=0,settle,queued=false,lastMove=-Infinity,fastUntil=0
  function schedule(){
    queued=false
    const now=performance.now()
    const fast=fastUntil>now
    if(surface.mode()==='standard'&&!fast)return pump()
    for(const [url,targets] of waiting){
      if(!targets.busy&&!targets.some(img=>img.isConnected))waiting.delete(url)
    }
    clearTimeout(settle)
    settle=setTimeout(()=>{settle=null;pump()},surface.mode()==='gaming'?95:surface.mode()==='light'?55:40)
  }
  async function pump(){
    if(settle||running>=(surface.saving()?1:2))return
    // In Gaming Mode release startup resources before the first full
    // image decode can overlap the parsed library. The normal end-of-batch
    // cleanup still releases the temporary full-size image buffers.
    if(firstBatch&&!startupReleased&&all.length>500&&surface.mode()==='gaming'&&!scrollIdle&&
       !audio.paused&&audio.readyState>=3&&player.releaseArtwork){
      startupReleased=true
      player.releaseArtwork()
    }
    const generation=epoch
    for(const [url,targets] of waiting){
      if(targets.busy)continue
      if(!targets.some(img=>img.isConnected)){waiting.delete(url);continue}
      running++
      targets.busy=true
      const size=surface.mode()==='standard'?112:Math.min(112,Math.ceil(48*devicePixelRatio))
      // The sleeve is already a square display copy. Avoid decoding the
      // full source again for the same visible row.
      const sleeve=jacket?.url===url&&jacket.size>=size?jacket:null
      const copy=sleeve&&(sleeve.src||await sleeve.ready)
      if(generation!==epoch||!targets.some(img=>img.isConnected)){
        running--
        if(generation===epoch)waiting.delete(url)
        return pump()
      }
      const result=copy||await thumbnail(url,size).catch(()=>url)
      running--
      if(generation!==epoch)return pump()
      waiting.delete(url)
      if(!copy)cache.set(url,result)
      trim()
      for(const img of targets)if(img.isConnected)img.src=result
      return pump()
    }
    // Drop unused load-time resources once the first visible covers are
    // ready. Keep the thumbnails, and never flush on scrolling or track skips.
    if(firstBatch&&!running&&!waiting.size){
      firstBatch=false
      if(surface.mode()==='gaming'||all.length>500||efficientLinuxDesktop())player.releaseArtwork?.()
    }
  }
  window.addEventListener('wave-park',()=>{clearTimeout(settle);settle=null;epoch++;cache.clear();waiting.clear()})
  function request(img,url){
    if(cache.has(url)){
      const hit=cache.get(url)
      cache.delete(url)
      cache.set(url,hit)
      img.src=hit
      return
    }
    if(!url.startsWith('file:///')){img.src=url;return}
    if(!waiting.has(url))waiting.set(url,[])
    const targets=waiting.get(url)
    targets.push(img)
    // drawRow attaches the new image synchronously after this call.
    if(!queued){queued=true;queueMicrotask(schedule)}
  }
  // Avoid starting full file decodes for covers crossing the screen in a
  // wheel fling. Cache hits remain synchronous, even at the highest speed.
  request.moving=(distance)=>{
    const now=performance.now()
    if(distance>=24&&now-lastMove<40)fastUntil=now+40
    lastMove=now
  }
  // The settings preview reuses its two image nodes across songs. Detach
  // them from an outstanding list request without aborting the list's work.
  request.detach=(img,url)=>{
    const targets=waiting.get(url)
    if(!targets)return
    const i=targets.indexOf(img)
    if(i!==-1)targets.splice(i,1)
  }
  request.cached=url=>cache.get(url)
  request.shouldWait=url=>fastUntil>performance.now()&&url.startsWith('file:///')&&!cache.has(url)
  return request
})()
function rowInfo(t){
  if(order==='short'||order==='long'||$('query').value.toLowerCase().includes('length')){
    const sec=Math.floor(lengths.duration(t))
    if(sec)return Math.floor(sec/60)+':'+String(sec%60).padStart(2,'0')
  }
  return (t.stableCopy||t.lazerCopy)&&filter!=='lazer'&&filter!=='stable'?'stable · lazer':tr(t.source)
}
function addThumbnail(thumb,url){
  const img=new Image()
  img.alt=''
  img.decoding='async'
  img.onerror=()=>img.remove()
  rowCover(img,url)
  thumb.append(img)
}
function drawRow(t,index,spares){
  if(!t.hiddenRef&&!scrollIdle)audioMatches.request(t)
  // Reuse ordinary local rows only within the same scroll event. Special
  // rows keep their own controls. Nothing is retained outside the viewport.
  const plain=(t.source==='lazer'||t.source==='stable')&&
    !t.recordings&&!t.versions&&!t.pool&&!t.hiddenRef&&!t.phoneVersion&&!t.featureId&&
    (filter==='Все'||filter==='stable'||filter==='lazer')
  const reuse=plain&&spares?.pop()
  const row=reuse||tag('div','','row')
  if(!reuse)row.tabIndex=0
  else row.classList.remove('located')
  row.track=t
  row.dataset.index=index
  row.style.top=index*rowHeight+'px'
  row.classList.toggle('selected',music.sameTrack(t,current))
  row.title=[music.artist(t)+' — '+music.title(t),t.mapper].filter(Boolean).join(' · ')
  let historyLabel=''
  if((t.lazerPlays||t.lazerPlayed)&&!t.pool&&!t.hiddenRef&&filter!=='artist'&&filter!=='profile'){
    const mix=shelf.activeMix()
    if(t.lazerPlays&&(mix==='lazerFrequent'||order==='lazerPlays'&&shelf.group()==='Все')){
      historyLabel='×'+t.lazerPlays.toLocaleString(language())
      row.title+=' · '+tr('Сыграно в lazer')+' '+historyLabel
    }else if(t.lazerPlayed&&(mix==='lazerRecent'||order==='lazerPlayed'&&shelf.group()==='Все')){
      historyLabel=new Date(t.lazerPlayed).toLocaleDateString(language())
      row.title+=' · '+tr('Последняя игра в lazer')+' '+historyLabel
    }
  }
  const parts=row.localParts
  const label=String(t.albumNumber||index+1).padStart(2,'0')
  const number=parts?.number||tag('span',label,'index')
  const thumb=parts?.thumb||tag('span','','thumb')
  if(parts){
    number.textContent=label
    thumb.replaceChildren()
  }else row.append(number,thumb)
  // A fling can pass hundreds of local files. Don't create throwaway
  // image nodes or queue decodes for them. Slow scrolling is unaffected.
  if(t.cover&&!(plain&&scrollIdle&&rowCover.shouldWait(t.cover)))
    addThumbnail(thumb,t.pool&&t.source==='превью'?t.cover.replace('cover.jpg','list.jpg'):t.cover)
  if(parts){
    parts.meta.firstChild.textContent=music.title(t)
    parts.meta.lastChild.textContent=music.artist(t)+(historyLabel?' · '+historyLabel:'')
    parts.info.textContent=rowInfo(t)
    const liked=music.contains(fav,t)
    parts.heart.classList.toggle('active',liked)
    parts.heart.setAttribute('aria-pressed',String(liked))
    return row
  }
  const meta=tag('div','','meta'),heart=tag('button')
  meta.append(tag('div',music.title(t)),tag('small',music.artist(t)))
  if((t.recordings||t.rate&&t.versions)&&!t.pool){
    const ratio=t.recordings?recordingRate(t):''
    const details=t.recordings?clock(t.seconds)+(ratio?' · '+ratio:''):t.rate.bpm+' BPM'+(t.rate.original?' · 1×':'')
    const artist=tag('span',music.artist(t)+(t.split&&t.mapper?' · '+t.mapper:''))
    meta.lastChild.className='recordingLine'
    meta.lastChild.replaceChildren(artist,' · '+details)
  }
  if(filter==='artist'&&(t.mapPlays||t.myPlays)){
    const amount=t.mapPlays||t.myPlays
    const count=new Intl.NumberFormat(language(),{notation:'compact',maximumFractionDigits:1}).format(amount)
    meta.lastChild.className='recordingLine'
    meta.lastChild.replaceChildren(tag('span',music.artist(t)),' · '+count)
    row.title+=' · '+tr(t.mapPlays?'Игры на карте osu!':'Мои прослушивания')+' '+amount.toLocaleString(language())
  }
  if(historyLabel)meta.lastChild.append(' · '+historyLabel)
  if(t.hiddenRef){
    row.tabIndex=-1
    const restore=tag('button',tr('Восстановить'),'restoreTrack')
    restore.setAttribute('aria-label',restore.textContent+' · '+music.title(t))
    restore.onclick=()=>restoreTrack(t.hiddenRef)
    row.append(meta,restore)
    return row
  }
  heart.innerHTML=icon('heart')
  heart.title=tr('В любимые')
  heart.setAttribute('aria-label',heart.title)
  heart.classList.toggle('active',music.contains(fav,t))
  heart.setAttribute('aria-pressed',String(heart.classList.contains('active')))
  heart.onclick=e=>{e.stopPropagation();favorite(row.track)}
  row.onclick=()=>{
    const t=row.track
    if(roomSession?.following())return roomSession.pick(t)
    if(music.sameTrack(t,current) && !audio.paused)return audio.pause()
    if(t.audio===current?.audio && t.pool===current.pool){
      const from=shelf.queueOrigin(t)
      if(lineup.active()?.playlist!==t.playlist||lineup.active()?.pool!==t.pool||!sessionReady||
        JSON.stringify(lineup.origin())!==JSON.stringify(from)){
        lineup.start(visible,t,from)
        saveOrder()
        queuePanel.draw(true)
      }
      start()
    }else startList(visible,t)
  }
  row.onkeydown=e=>{
    if(e.target!==row)return
    if(e.key==='Enter')row.click()
    if(e.key==='ArrowDown'||e.key==='ArrowUp'){
      e.preventDefault()
      const next=Number(row.dataset.index)+(e.key==='ArrowDown'?1:-1)
      if(!visible[next])return
      list.querySelector('[data-index="'+next+'"]')?.focus()
    }
  }
  if(t.pool)tournaments.decorate(row,t,meta)
  else{
    if(t.ref?.count&&filter==='profile')meta.lastChild.textContent+=' · ×'+t.ref.count
    const info=tag('small',rowInfo(t))
    row.append(meta,info)
    if(plain)row.localParts={number,thumb,meta,info,heart}
    if(t.phoneVersion&&t.setId&&!t.localAudio&&!phoneSets().has(t.setId))
      row.append(tournaments.button('import','Скачать на osu!',()=>mapCommand('official',t.setId)))
    if(t.source==='превью'&&t.setId)row.append(tournaments.button('site','Открыть на osu!',()=>player.map('set',t.setId)))
    if(t.featureId)row.append(tournaments.button('site','Открыть на osu!',()=>player.artistData('open',t.artist,{group:'profile',label:'osu! Featured Artist'})))
    heart.classList.add('heart')
    row.append(heart)
  }
  const versions=versionButton(t)
  if(versions)meta.after(versions)
  row.append(shelf.button(row))
  queuePanel.attach(row)
  return row
}

// Only decode the cover art near the viewport, even in a five-digit library.
const list=$('list')
const rowHeight=64
const rows=tag('div','','rows')
window.addEventListener('wave-park',()=>{
  clearTimeout(scrollIdle)
  scrollIdle=null
  list.classList.remove('scrolling')
  // The spacer keeps the scroll position while the row images are released.
  rows.replaceChildren()
  $('image').removeAttribute('src')
  setMiniArt(null)
  for(const t of phoneArt.keys())if(t!==current){
    t.cover=''
    t.artChecked=false
    phoneArt.delete(t)
  }
})
window.addEventListener('wave-restore',()=>{
  if(pendingMatches)applyMatches()
  viewport()
  refreshArtwork()
})
let previousTop=0,linuxSleeveHeight=0,linuxListHeight=0
function viewport(event,firstPage=false){
  if(surface.parked()||!visible.length)return
  const height=firstPage?linuxListHeight:list.clientHeight
  if(!height)return
  // Sample the sleeve while layout is already clean. Restoring the title
  // and the library changes the DOM before refreshArtwork() runs on Linux.
  if(!firstPage&&player.platform==='linux'&&!linuxSleeveHeight)linuxSleeveHeight=$('sleeve').clientHeight
  const top=firstPage?0:list.scrollTop,mode=surface.mode()
  if(event?.type==='scroll'){
    rowCover.moving(Math.abs(top-previousTop))
    if(!scrollIdle){
      list.classList.add('scrolling')
      audioMatches.leaveViewport(current,lineup.nextTrack())
    }
    clearTimeout(scrollIdle)
    scrollIdle=setTimeout(endScroll,50)
  }
  previousTop=top
  const extra=mode==='gaming'?0:mode==='light'?1:3
  const start=Math.max(0,Math.floor(top/rowHeight)-extra)
  const end=Math.min(visible.length,Math.ceil((top+height)/rowHeight)+extra)
  // The children are ordered, including after a jump backwards. Usually
  // just one edge changes. Avoid a fresh Set and a DOM scan each frame.
  const scrolling=event?.type==='scroll'
  if(scrolling&&rows.childElementCount===end-start&&Number(rows.firstChild?.dataset.index)===start)return
  let spares
  function drop(row){
    if(scrolling&&row.localParts&&!row.contains(document.activeElement)&&!row.matches(':active')){
      spares??=[]
      spares.push(row)
    }
    row.remove()
  }
  while(rows.firstChild&&+rows.firstChild.dataset.index<start)drop(rows.firstChild)
  while(rows.lastChild&&+rows.lastChild.dataset.index>=end)drop(rows.lastChild)
  if(scrolling){
    // Scroll events only shift a contiguous range. A library update can
    // leave holes between retained rows and always takes the full path.
    const first=rows.firstChild?+rows.firstChild.dataset.index:start
    const after=rows.lastChild?+rows.lastChild.dataset.index+1:start
    for(let i=first-1;i>=start;i--)rows.prepend(drawRow(visible[i],i,spares))
    for(let i=after;i<end;i++)rows.append(drawRow(visible[i],i,spares))
  }else{
    let cursor=rows.firstChild
    for(let i=start;i<end;i++){
      if(cursor&&Number(cursor.dataset.index)===i)cursor=cursor.nextSibling
      else rows.insertBefore(drawRow(visible[i],i,spares),cursor)
    }
  }
  if(phoneRevision)queueMicrotask(fetchPhoneArt)
}
function endScroll(){
  scrollIdle=null
  list.classList.remove('scrolling')
  if(pendingMatches)applyMatches()
  if(!surface.parked()){
    for(const row of rows.children){
      const thumb=row.localParts?.thumb
      if(thumb&&!thumb.firstChild&&row.track.cover)addThumbnail(thumb,row.track.cover)
      if(!row.track.hiddenRef)audioMatches.request(row.track)
    }
  }
}
list.onscroll=viewport
window.addEventListener('wave-mode',viewport)
new ResizeObserver(entries=>{
  if(player.platform==='linux')linuxListHeight=Math.round(entries[0].contentRect.height)
  viewport(entries)
}).observe(list)
function render(preserve=false,locate=false,incremental=false,fromIndex=false){
  const {q,limits}=libraryTools.parse($('query').value.toLowerCase().trim())
  // Reading scrollTop flushes all pending layout, even before the first
  // row exists. A fresh Linux list has no position or anchor to preserve.
  const top=player.platform==='linux'&&!preserve?0:list.scrollTop
  const anchor=visible[Math.floor(top/rowHeight)]?.audio
  if(shelf.layout(preserve)){
    lengths.stop()
    chartFilters.display(0)
    visible=[]
    rows.replaceChildren()
    return
  }
  const pool=tournaments.active()
  const bySource=filter==='stable'||filter==='lazer'
  let songs=filter==='phone'?phoneRows:filter==='hidden'?journal.list():pool?tournaments.tracks():shelf.tracks()
  if(filter==='fav'&&phoneRows.length){
    const local=new Set(songs.map(music.favoriteKey))
    songs=songs.concat(phoneRows.filter(t=>music.contains(fav,t)&&!local.has(music.favoriteKey(t))))
  }
  if(filter==='phone'&&order==='title')songs=songs.slice().sort((a,b)=>collator.compare(music.title(a),music.title(b)))
  const alias=filter==='Все'&&artists.search(q,[])
  const performer=alias&&artists.identify(alias)
  visible=music.distinct((bySource?songs.map(t=>music.forSource(t,filter)):songs)
    .filter(t=>t&&(filter==='hidden'||!journal.hidden(t))&&(!q||music.matches(t,q)||performer&&artists.matches(performer,t))))
  visible=chartFilters.apply(visible)
  const timed=limits.length||order==='short'||order==='long'
  if(!fromIndex){
    if(timed)lengths.scan(visible.slice())
    else lengths.stop()
  }
  if(limits.length)visible=visible.filter(t=>libraryTools.matches(lengths.duration(t),limits))
  if(order!=='recent'&&order!=='title')visible.sort(libraryTools.compare(order,music,collator,lengths.duration))
  $('sort').setAttribute('aria-busy',String(lengths.busy()))
  shelf.artistResult(q)
  chartFilters.display(visible.length)
  $('playList').disabled=!visible.length
  $('saveMix').disabled=!visible.length
  $('count').textContent=visible.length.toLocaleString(language())
  const keep=incremental&&rows.parentNode===list&&filter==='Все'&&!pool&&visible.length
  if(keep){
    const mounted=new Map([...rows.children].map(row=>[row.track,row]))
    visible.forEach((track,index)=>{
      const row=mounted.get(track)
      if(!row)return
      mounted.delete(track)
      row.dataset.index=index
      row.style.top=index*rowHeight+'px'
      row.querySelector('.index').textContent=String(track.albumNumber||index+1).padStart(2,'0')
    })
    for(const row of mounted.values())row.remove()
    // An incremental import may change the relative order of retained rows.
    let cursor=rows.firstChild
    for(const row of [...rows.children].sort((a,b)=>a.dataset.index-b.dataset.index)){
      if(row===cursor)cursor=cursor.nextSibling
      else rows.insertBefore(row,cursor)
    }
  }else rows.replaceChildren()
  rows.style.height=visible.length*rowHeight+'px'
  if(!keep)list.replaceChildren(rows)
  // Find the playing file before mounting rows. It can be thousands of
  // rows away, and multiple recordings can share a title or a beatmap set.
  const target=locate&&current?visible.findIndex(t=>music.sameTrack(t,current)):-1
  const i=preserve&&top>0?visible.findIndex(t=>t.audio===anchor):-1
  // A new library starts at the top. Do not flush layout between inserting
  // the list and restoring the title. ResizeObserver runs before first paint
  // and corrects the range after layout if the list has changed size.
  const firstPage=efficientLinuxDesktop()&&!loaded&&
    !preserve&&!locate&&visible.length>0&&previousTop===0&&!rows.childElementCount
  if(!firstPage){
    if(target>=0)list.scrollTop=target*rowHeight-(list.clientHeight-rowHeight)/2
    else list.scrollTop=i>=0?i*rowHeight+top%rowHeight:preserve?top:0
  }
  viewport(undefined,firstPage)
  if(target>=0)rows.querySelector('[data-index="'+target+'"]')?.classList.add('located')
  if(!visible.length){
    if(filter!=='phone'&&!all.length&&(waitingForDrive||busy)&&filter==='Все'&&libraryUI.scanning())return
    if(!all.length&&waitingForDrive&&filter==='Все')return
    if(filter==='phone'&&!phoneRevision){
      list.append(tag('p',tr(phoneLive?'Ждём библиотеку телефона. Если передача выключена, включите её в «На компьютере».':'Подключитесь через Connect, чтобы увидеть треки на телефоне.')))
      if(!phoneLive)list.append(Object.assign(tag('button','Connect','pink'),{onclick:()=>$('phoneConnect').click()}))
      return
    }
    let message='Треков не найдено'
    if(filter==='phone'&&!phoneRows.length)message='На телефоне нет скачанных треков'
    else if(filter==='hidden'&&!q)message='Скрывайте треки через меню «…». Вернуть их можно здесь.'
    else if(filter==='collections'&&!q)message='В этой коллекции нет доступных треков'
    else if(shelf.emptyList())message='Добавьте треки из библиотеки'
    else if(shelf.group()==='Все'&&!all.length)message='Укажите папку с картами osu!'
    else if(filter==='fav'&&!q)message='Отметьте любимые треки сердечком.'
    list.append(tag('p',tr(message)))
    const name=shelf.featuredArtist()
    if(name&&!q){
      const maps=tag('button',tr('Смотреть карты на osu!'))
      maps.insertAdjacentHTML('beforeend',icon('site'))
      maps.onclick=()=>player.artistData('open',name,{group:'profile',label:'osu! Beatmaps'})
      list.append(maps)
    }
    if(shelf.emptyList())list.append(Object.assign(tag('button',tr('Добавить треки'),'pink'),{onclick:()=>$('addSongs').click()}))
    if(shelf.group()==='Все'&&!all.length&&filter!=='hidden')list.append(Object.assign(tag('button',tr('Добавить папку'),'pink'),{onclick:()=>load('add')}))
  }
}
// Only an explicit paste opens a link. Do not monitor the clipboard or intercept text edits.
document.addEventListener('paste',event=>{
  if(event.defaultPrevented||document.querySelector('dialog[open]')||
    event.target!==$('query')&&(event.target.isContentEditable||event.target.matches('input,textarea,select')))return
  const value=event.clipboardData?.getData('text/plain')?.trim()
  if(!value?.startsWith(trackPrefix))return
  event.preventDefault()
  withTrackLinks(links=>links.open(value))
})
$('query').addEventListener('keydown',event=>{
  const value=event.target.value.trim()
  if(event.key!=='Enter'||!value.startsWith(trackPrefix))return
  event.preventDefault()
  event.target.value=''
  render(false,true)
  withTrackLinks(links=>links.open(value))
})
$('query').oninput=()=>render(false,!$('query').value.trim())
$('locateTrack').onclick=()=>{
  const track=all.find(t=>music.sameTrack(t,current))
  if(!track)return
  const undo=chartFilters.include(track)
  shelf.navigate('Все','',true)
  if(undo)toast(tr('Чтобы показать трек, фильтры сброшены'),undo)
}
const collator=new Intl.Collator('ru',{numeric:true,sensitivity:'base'})
let installedPhoneSets
function phoneSets(){
  if(installedPhoneSets)return installedPhoneSets
  installedPhoneSets=new Set()
  for(const t of all)if(t.audio?.startsWith('file:')){
    for(const copy of music.copies(t)){
      installedPhoneSets.add(copy.setId)
      for(const c of copy.charts||[])if(c.setId)installedPhoneSets.add(c.setId)
    }
  }
  return installedPhoneSets
}
function sortLibrary(){
  installedPhoneSets=null
  const select=$('sortChoice')
  const modes=Object.entries(libraryTools.labels).filter(([v])=>!v.startsWith('lazer')||all.some(t=>t[v]>0))
  const preferred=localStorage.order
  order=modes.some(([v])=>v===preferred)?preferred:'recent'
  select.replaceChildren(...modes.map(([v,k])=>new Option(tr(k),v)))
  select.value=order
  $('sort').querySelector('span').textContent=tr(libraryTools.labels[order])
  all.sort(libraryTools.compare(order==='title'?'title':'recent',music,collator,lengths.duration))
}
$('sortChoice').onchange=()=>{
  localStorage.order=order=$('sortChoice').value
  sortLibrary()
  window.dispatchEvent(new Event('connect-library'))
  render()
}
sortLibrary()
const sourcesPanel=createSources()
let loaded=false,collectionSnapshot='',lastResult
const versionChoices=JSON.parse(localStorage.waveVersions||'{}')
function versionButton(t){
  const n=(t?.recordings||t?.versions)?.length
  if(!n||n<2)return
  const b=tag('button','','versionSwitch')
  const ending=n%100>=11&&n%100<=14?'версий':n%10===1?'версия':[2,3,4].includes(n%10)?'версии':'версий'
  const unit=language()==='ja'?'種類':language()==='ru'?' '+ending:' versions'
  b.append(String(n),tag('span',unit))
  b.insertAdjacentHTML('beforeend',icon('chevron'))
  b.title=tr('Версии трека')+' · '+music.title(t)+' · '+n+unit
  b.setAttribute('aria-label',b.title)
  b.setAttribute('aria-haspopup','dialog')
  b.setAttribute('aria-controls','versionDialog')
  b.onclick=e=>{e.stopPropagation();chooseVersion(t)}
  return b
}
function recordingRate(t,files=t.recordings){
  const ratio=files.some(v=>v.original&&v.fileRate===1)?t.fileRate:t.markedRate
  return ratio?Number(ratio.toFixed(3))+'×':''
}
function chooseVersion(track){
  const box=$('versionDialog'),list=$('versionList'),id=track.recordingId||track.rate.id
  const rates=!!track.versions||track.recordings?.some(v=>v.fileRate)
  const known=track.versions?track.versions.some(v=>v.rate.original||v.rate.ratio===1):
    track.recordings.some(v=>v.original&&v.fileRate===1)
  $('rateHint').hidden=!rates||!known
  $('unknownRateHint').hidden=!rates||known
  $('recordingHint').hidden=!!rates
  $('versionTitle').textContent=music.title(track)
  list.replaceChildren()
  function option(label,detail,value,checked){
    const b=tag('button','','versionChoice')
    b.setAttribute('aria-pressed',String(checked))
    b.append(tag('span',label),tag('small',detail))
    b.title=[label,detail].filter(Boolean).join(' · ')
    if(checked)b.insertAdjacentHTML('beforeend',icon('check'))
    b.onclick=()=>{
      if(track.recordings){
        for(const row of track.recordings)if(row.rate)delete versionChoices[row.rate.id]
      }
      if(value==null)delete versionChoices[id]
      else versionChoices[id]=value
      localStorage.waveVersions=JSON.stringify(versionChoices)
      box.close()
      load('versions')
    }
    list.append(b)
  }
  if(track.recordings){
    const tempo=v=>v.rate?.bpm||v.charts?.[0]?.bpm
    const label=v=>recordingRate(v,track.recordings)||(rates&&tempo(v)?tempo(v)+' BPM':clock(v.seconds))
    const details=v=>[rates&&label(v)!==clock(v.seconds)&&clock(v.seconds),(known||v.markedRate)&&tempo(v)&&tempo(v)+' BPM',v.mapper,v.source,v.setId&&'#'+v.setId].filter(Boolean).join(' · ')
    const auto=track.recordings[0]
    option(tr('Автоматически'),(rates?label(auto)+' · ':'')+details(auto),null,versionChoices[id]==null)
    for(const v of track.recordings)option(label(v),details(v),v.audio,versionChoices[id]===v.audio)
  }else{
    const auto=music.defaultVersion(track.versions)
    option(tr('Автоматически'),(auto.rate.original||auto.rate.ratio===1?'1× · ':'')+auto.rate.bpm+' BPM',null,versionChoices[id]==null)
    for(const v of track.versions){
      const value=v.mapId||v.audio
      const info=v.rate.ratio?v.rate.ratio+'× · ':''
      option(v.rate.bpm+' BPM',info+v.rate.version,value,versionChoices[id]===value)
    }
  }
  option(tr('Показать все версии'),'', 'split',track.split===true)
  box.showModal()
}
function sameEntry(a,b){
  if(!a||!b)return a===b
  return a.audio===b.audio && a.title===b.title && a.cover===b.cover && a.artist===b.artist &&
    a.added===b.added && a.lazerPlays===b.lazerPlays && a.lazerPlayed===b.lazerPlayed && a.mapper===b.mapper && a.map===b.map && a.visuals===b.visuals &&
    ((!a.otherCovers&&!b.otherCovers)||JSON.stringify(a.otherCovers)===JSON.stringify(b.otherCovers))&&
    a.setId===b.setId && a.mapId===b.mapId && a.source===b.source && a.audioBytes===b.audioBytes &&
    a.titleUnicode===b.titleUnicode && a.artistUnicode===b.artistUnicode &&
    JSON.stringify(a.charts)===JSON.stringify(b.charts)&&
    JSON.stringify(a.versions?.map(v=>v.audio))===JSON.stringify(b.versions?.map(v=>v.audio))&&
    a.audioModified===b.audioModified&&JSON.stringify(a.recordings)===JSON.stringify(b.recordings)
}
async function load(action){
  const automatic=action==='auto'
  const regroup=action==='versions'||action==='matches'
  if(busy){
    if(automatic)pending=true
    return
  }
  busy=true
  const background=automatic||action===undefined&&!!lastResult?.revision
  libraryUI.begin(background?'auto':action,all.length)
  $('resumeRetry').disabled=true
  if(!background)$('refresh').classList.add('busy')
  if(!automatic&&!regroup)sourcesPanel.reset()
  sourcesPanel.lock(true)
  try{
    let result=regroup?lastResult:await player.library(action,lastResult?.revision)
    if(!result)return
    if(result.deferred){
      if(result.manualLibrary){
        sourcesPanel.displayMode(true)
        if(!lastResult?.tracks?.length)list.replaceChildren(Object.assign(tag('button',tr('Проверить сейчас'),'pink'),{onclick:()=>load('refresh')}))
      }
      window.dispatchEvent(new Event('connect-library'))
      return
    }
    if(result.notice)return sourcesPanel.message(result.notice)
    const unchanged=!regroup&&result.revision&&result.revision===lastResult?.revision
    if(!regroup&&result.revision){
      const {data,lists,...status}=result
      let payload
      if(unchanged)payload={tracks:lastResult.tracks,collections:lastResult.collections}
      else if(Array.isArray(data)){
        const tracks=[]
        // Repeated difficulty tags are read-only. Intern just within this
        // snapshot so replacing the library never retains the old vocabulary.
        const share=music.tagPool()
        // Keep only a short-lived dictionary of recurring names. Strings
        // are immutable, unlike the chart records used by per-track edits.
        const names=new Map()
        function sharedName(value){
          if(!value||typeof value!=='string'||value.length>80)return value
          const known=names.get(value)
          if(known!==undefined)return known
          if(names.size<4096)names.set(value,value)
          return value
        }
        // The reply belongs to this load only. Release each decoded slice
        // immediately when the bridge supplies a mutable array.
        const mutable=!Object.isFrozen(data)
        let decoder
        for(let part=0;part<data.length;part++){
          // Primed IPC replies own one buffer per batch. Tray restores and
          // ordinary scans still supply the original plain JSON strings.
          const chunk=data[part]
          let batch
          if(ArrayBuffer.isView(chunk)){
            decoder??=new TextDecoder('utf-8',{fatal:true})
            batch=JSON.parse(decoder.decode(chunk))
            if(chunk.byteLength===chunk.buffer.byteLength)chunk.buffer.transfer?.(0)
          }else batch=JSON.parse(chunk)
          if(mutable)data[part]=null
          for(const row of batch){
            if(row.artist)row.artist=sharedName(row.artist)
            if(row.mapper)row.mapper=sharedName(row.mapper)
            // The first lazer chart hash is also the tail of its map URL.
            // Share the string backing without changing the wire format.
            const first=row.charts?.[0]
            if(row.source==='lazer'&&typeof first?.file==='string'&&first.file.length===64&&
               typeof row.map==='string'&&row.map.endsWith(first.file))
              first.file=row.map.slice(-64)
            for(const chart of row.charts||[]){
              if(chart.name)chart.name=sharedName(chart.name)
              if(chart.lang)chart.lang=share(chart.lang)
              if(chart.genre)chart.genre=share(chart.genre)
            }
          }
          tracks.push(...batch)
        }
        payload={tracks,collections:lists===undefined?undefined:JSON.parse(lists)}
      }else payload=JSON.parse(data)
      if(!unchanged&&result.delta){
        // A deferred first verification has no scanner positions yet. Keep
        // existing rows mounted if the verified metadata is identical.
        const old=result.verified&&new Map(lastResult.tracks.map(t=>[t.audio,t]))
        payload.tracks=payload.tracks.map(t=>{
          if(typeof t==='number')return lastResult.tracks[t]
          const previous=old&&old.get(t.audio)
          return previous&&JSON.stringify(previous)===JSON.stringify(t)?previous:t
        })
      }
      result={...status,...payload}
    }
    if(action==='cache'&&result.tracks.length&&!result.tracks.some(t=>t.charts)){
      list.replaceChildren(tag('p',tr('Читаем карты…')))
      return
    }
    const sameSources=unchanged&&JSON.stringify(result.offlineRoots)===JSON.stringify(lastResult.offlineRoots)
    lastResult=result
    if(!regroup&&action!=='cache'){
      window.dispatchEvent(new CustomEvent('wave-skins',{detail:{automatic}}))
      // First verification may be identical to the cached list.
      if(unchanged&&(!automatic||result.verified))window.dispatchEvent(new Event('connect-library'))
    }
    const {errors}=result
    hasDownloads=!!result.hasDownloads
    sourcesPanel.update(result)
    if(!background||errors.length)libraryUI.group(result)
    if(errors.length&&!automatic&&!regroup)toast(tr('Не все папки прочитаны. Подробности в настройках папок.'))
    if(sameSources&&loaded&&!waitingForDrive&&(automatic||action===undefined))return
    const savedCovers=localStorage.trackCovers
    if(savedCovers)music.restoreCovers(result.tracks,savedCovers)
    const local=music.dedupe(result.tracks,versionChoices)
    const groups=audioMatches.prepare(local.unique)
    const {unique:tracks,alias}=music.mergeRecordings(local,groups,versionChoices,action==='versions'?null:current)
    sourcesPanel.count(tracks.length)
    if(music.migrateHearts(fav,tracks,previewLikes,localStorage.last)){
      localStorage.favorites=JSON.stringify([...fav])
      localStorage.previewLikes=JSON.stringify(previewLikes)
    }
    if(alias.has(localStorage.last))localStorage.last=alias.get(localStorage.last).audio
    const old=automatic&&new Map(all.map(t=>[t.audio,t]))
    const previousPaths=automatic&&music.paths(all)
    const incoming=automatic?tracks.filter(t=>!previousPaths.has(t.audio)&&!previousPaths.has(t.stableCopy?.audio)):[]
    const collections=result.collections||[]
    const snapshot=JSON.stringify(collections)
    if(automatic && !waitingForDrive && snapshot===collectionSnapshot && !incoming.length && tracks.length===all.filter(t=>t.source!=='превью').length &&
      tracks.every(t=>{
        const prev=old.get(t.audio)
        return sameEntry(prev,t)&&sameEntry(prev?.stableCopy,t.stableCopy)
      }))return
    const previews=all.filter(t=>t.source==='превью')
    if(previews.length){
      const installed=new Set(result.tracks.map(t=>t.setId).filter(Boolean))
      all=[...previews.filter(t=>!installed.has(t.setId)),...tracks]
    }else all=tracks.slice()
    sortLibrary()
    journal.sync(all)
    chartFilters.sync(all,result.tracks)
    const byPath=current||collections.some(c=>c.songs.length)?music.paths(all):null
    shelf.syncCollections(collections,byPath)
    collectionSnapshot=snapshot
    let lookup
    const resolve=row=>(lookup??=music.index(all))(row)
    // Keep a heart on the local copy after installing a song first heard
    // in the Featured Artists directory. Ambiguous titles stay previews.
    let updatedLikes=false
    for(const [key,row] of Object.entries(previewLikes)){
      if(!(row.featureId||row.shared)||!fav.has(key))continue
      const local=resolve(row)
      if(!local||local.source==='превью')continue
      fav.delete(key)
      fav.add(music.favoriteKey(local))
      delete previewLikes[key]
      updatedLikes=true
    }
    if(updatedLikes){
      localStorage.favorites=JSON.stringify([...fav])
      localStorage.previewLikes=JSON.stringify(previewLikes)
    }
    const refreshed=t=>{
      const preferred=action==='versions'&&alias.get(t.audio)
      const found=t.ref?resolve(t.ref):preferred||byPath.get(t.audio)||alias.get(t.audio)||resolve(music.ref(t))
      if(!found||journal.hidden(found)||found.source==='превью'&&t.source!=='превью')return
      return t.pool||t.playlist?{...found,pool:t.pool,playlist:t.playlist}:found
    }
    // Keep the entire sequence intact while its current drive is missing.
    // A playable duplicate on another drive can still resolve immediately.
    const disconnected=offline(current?.audio)
    if(disconnected){
      saveOrder()
      sessionReady=false
    }
    const replacement=current&&!disconnected&&lineup.refresh(refreshed)
    render(loaded,false,automatic)
    const restoring=disconnected||!current&&(all.length||waitingForDrive||offline(localStorage.last))
    if(restoring)restoreSession()
    else if(!current){caption();update();queuePanel.draw(true)}
    else if(!replacement)select(undefined)
    else if(current.audio!==replacement.audio){
      if(replacement.recordings&&music.sameTrack(current,replacement)||current.rate&&current.rate.id===replacement.rate?.id){
        select(replacement,!audio.paused,music.position(current,replacement,restorePosition??audio.currentTime))
      }else if(!audio.error&&current.source!=='превью'&&replacement.source!=='превью'&&music.key(current)===music.key(replacement)){
        // Keep playing the current audio buffer when lazer imports the same song.
        current=replacement
        localStorage.last=current.audio
        caption()
        update()
      }else select(replacement,!audio.paused&&replacement.source!=='превью')
    }
    else{
      current=replacement
      caption()
      update()
    }
    // restoreSession selects the track and already persists the complete queue.
    if(current&&!restoring)saveOrder()
    queuePanel.draw()
    if(loaded && incoming.length && automatic && innerWidth>600){
      toast(tr('Новых треков в библиотеке')+' · '+incoming.length)
    }
    loaded=true
    if(!unchanged)window.dispatchEvent(new Event('connect-library'))
  }catch(e){libraryUI.fail(e.message);sourcesPanel.message(e.message);render(true)}
  finally{
    busy=false
    libraryUI.finish(action,all.length)
    chartFilters.showTempo()
    $('resumeRetry').disabled=false
    sourcesPanel.draw()
    $('refresh').classList.remove('busy')
    guide.sync()
    if(pending){pending=false;load('auto')}
  }
}
$('refresh').onclick=()=>load('refresh')
$('settings').onclick=$('librarySettings').onclick=()=>{sourcesPanel.draw();$('folders').showModal()}
$('rescan').onclick=()=>load('refresh')
$('add').onclick=()=>load('add')
$('online').onclick=()=>$('web').showModal()
// The UI only formats snapshots. Network work and speed sampling stay in main.
let mapTransfer,updateTransfer
function fileAmount(bytes){
  if(!bytes)return '0 '+tr('МБ')
  return bytes<1e6?Math.ceil(bytes/1000)+' '+tr('КБ'):(bytes/1e6).toFixed(1)+' '+tr('МБ')
}
function fileRate(speed){
  if(!speed)return '— '+tr('МБ/с')
  return speed<100000?Math.ceil(speed/1000)+' '+tr('КБ/с'):(speed/1e6).toFixed(1)+' '+tr('МБ/с')
}
function filePercent(bar,info,label){
  bar.max=100
  bar.setAttribute('aria-label',label)
  if(info.percent==null)bar.removeAttribute('value')
  else bar.value=info.percent
}
function drawFileMeter(el,info,label){
  el.hidden=false
  if(!el.firstElementChild)el.append(tag('b'),tag('span'),tag('progress'),tag('small'))
  const [percent,amount,bar,rate]=el.children
  percent.textContent=info.percent==null?'':info.percent+'%'
  amount.textContent=fileAmount(info.bytes)+(info.total>0?' / '+fileAmount(info.total):'')
  filePercent(bar,info,label)
  rate.hidden=info.state!=='loading'
  rate.textContent=fileRate(info.speed)+(info.speed?'   ·   '+(info.speed*8e-6).toFixed(1)+' '+tr('Мбит/с'):'')
}
function drawTransferNotice(){
  const target=$('transferNotice'),info=mapTransfer||updateTransfer
  target.hidden=!info
  if(!info)return
  const [name,percent,speed,bar]=target.children
  name.textContent=info.name||'osu!wave'
  percent.textContent=info.percent==null?'':info.percent+'%'
  speed.textContent=info.state==='loading'?fileRate(info.speed):tr(info.state==='connecting'?'Подключение к GitHub…':'Проверяем файл…')
  filePercent(bar,info,name.textContent)
}
$('transferNotice').onclick=()=>{
  if(mapTransfer){if(!$('web').open)$('web').showModal()}
  else $('reviewUpdate').click()
}
function mapStatus(info){
  const {state,name,left}=info
  const labels={cancelled:'Загрузка отменена',loading:'Загрузка',importing:'Импорт',error:'Не удалось загрузить карту. Попробуйте импорт .osz.',
    exists:'Уже в библиотеке',added:'Добавлено в библиотеку',busy:'Дождитесь завершения загрузки'}
  const status=tr(labels[state])
  const jobs=$('mapJobs')
  const active=state==='loading'
  const other=state==='busy'||state==='exists'
  let row=Array.from(jobs.children).find(el=>el.dataset.name===name&&el.dataset.active==='true'&&!other)
  if(!row){
    const first=jobs.firstElementChild
    row=first?.dataset.name===name&&first.dataset.active!=='true'?first:tag('article')
  }
  if(!active||row.dataset.active!=='true'){
    row.dataset.name=name
    row.replaceChildren(tag('b',name),tag('small',status+(left?' · '+tr('В очереди')+' '+left:'')))
    if(active)row.append(tag('div','','fileMeter'))
    jobs.prepend(row)
  }
  row.dataset.active=String(active)
  if(active){
    mapTransfer=info
    drawFileMeter(row.lastElementChild,info,name)
  }else if(!other&&mapTransfer?.name===name)mapTransfer=null
  $('stopMap').hidden=!mapTransfer
  drawTransferNotice()
  if(jobs.childElementCount>30)jobs.lastElementChild.remove()
  if(!$('web').open&&['error','exists','added'].includes(state))toast(status)
}
function mapCommand(action,id){
  return player.mapStore(action,id).catch(()=>mapStatus({state:'error',name:'osu!'}))
}
$('pickMaps').onclick=()=>mapCommand('files')
$('stopMap').onclick=()=>mapCommand('cancel')
function mapSetNumber(text){
  return text.match(/^(?:https?:\/\/osu\.ppy\.sh\/(?:beatmapsets|s)\/)?(\d{1,10})(?:[/?#].*)?$/i)?.[1]
}
$('openMaps').onclick=()=>{
  const text=$('url').value.trim()
  const id=mapSetNumber(text)
  if(text.startsWith(trackPrefix))return withTrackLinks(links=>{
    const ref=links.parse(text)
    if(!ref)return $('message').textContent=tr('Неверная ссылка на трек')
    $('message').textContent=''
    return mapCommand('official',ref.setId)
  })
  if(text&&!(Number(id)>0))return $('message').textContent=tr('Проверьте ссылку или номер набора карт.')
  $('message').textContent=''
  mapCommand('official',id?Number(id):undefined)
}
document.querySelector('#web form').onsubmit=async e=>{
  e.preventDefault()
  const text=$('url').value.trim()
  if(text.startsWith(trackPrefix)){
    $('web').close()
    $('message').textContent=''
    return withTrackLinks(links=>links.open(text))
  }
  const id=mapSetNumber(text)
  $('message').textContent=tr('Ищем превью…')
  try{
    const existing=Number(id)>0&&all.find(x=>x.source!=='превью'&&music.copies(x).some(row=>row.setId===Number(id)))
    if(existing){
      $('web').close()
      $('message').textContent=''
      return startList([existing],existing)
    }
    const t=id && await player.preview(id)
    if(!t)throw Error()
    t.added=Date.now()
    all=[t,...all.filter(x=>x.audio!==t.audio)]
    $('query').value=''
    document.querySelector('[data-filter="Все"]').click()
    $('web').close()
    $('message').textContent=''
    startList([t],t)
  }catch{$('message').textContent=tr('Превью недоступно. Проверьте ссылку и подключение.')}
}
function caption(){
  drawTone()
  audioMatches.request(current)
  audioMatches.request(lineup.nextTrack())
  visuals.track(current)
  theater.track(current)
  nightcore.track(current?.map)
  hitPlayer.track(current)
  $('locateTrack').hidden=!current||!all.some(t=>music.sameTrack(t,current))
  $('title').textContent=$('title').title=music.title(current)||'osu!wave'
  $('originalLine').textContent=$('originalLine').title=music.subtitle(current)
  $('originalLine').hidden=!$('originalLine').textContent
  for(const label of document.querySelectorAll('.miniLabel')){
    label.firstElementChild.textContent=$('title').textContent
    label.lastElementChild.textContent=music.artist(current)
  }
  $('artist').textContent=$('artist').title=music.artist(current)||tr('Выберите трек')
  $('artist').disabled=!music.artist(current)
  if(!$('artist').disabled)$('artist').title=tr('К исполнителю')+' · '+music.artist(current)
  const versions=versionButton(current)
  $('currentVersions').replaceChildren(...(versions?[versions]:[]))
  if(!surface.parked())refreshArtwork()
  if(apiActive)queueMicrotask(publishLocal)
}
const miniImage=$('miniSample').firstElementChild
// Keep Linux's dedicated MPRIS sleeve. Windows can reuse the player image
// and leave the wide settings preview unloaded while that pane is hidden.
const mediaSleeve=transport?.mediaArtwork?(player.platform==='linux'?miniImage:$('image')):null
let miniSource,miniVisible=false,miniJob
function setMiniArt(src){
  if(mediaSleeve===miniImage){
    if(efficientLinuxDesktop()&&mediaSleeve.getAttribute('src')===(src||null)&&
       (!src||!mediaSleeve.complete||mediaSleeve.naturalWidth))return
    if(src)mediaSleeve.src=src
    else mediaSleeve.removeAttribute('src')
    return
  }
  if(src===miniSource)return
  miniSource=src
  if(miniVisible)paintMiniArt()
}
function paintMiniArt(){
  miniJob?.abort()
  miniJob=null
  miniImage.removeAttribute('src')
  const src=miniSource
  if(!miniVisible||!src)return
  if(!src.startsWith('file:///')){miniImage.src=src;return}
  const cached=rowCover.cached(src)
  if(cached&&cached!==src)miniImage.src=cached
  const task=miniJob=new AbortController()
  thumbnail(src,Math.min(640,Math.ceil(320*devicePixelRatio)),task.signal,420/150)
    .catch(()=>src).then(copy=>{
      if(task!==miniJob)return
      miniJob=null
      if(copy)miniImage.src=copy
    })
}
if(mediaSleeve!==miniImage)new ResizeObserver(([entry])=>{
  const shown=entry.contentRect.width>0
  if(shown===miniVisible)return
  miniVisible=shown
  paintMiniArt()
}).observe($('miniSample'))
function publishArtwork(){
  // The local deck stays loaded while a guest listens to the host. A delayed
  // sleeve load from that deck must not overwrite the room's metadata.
  if(roomSession?.following()){
    const track=roomSession.mediaTrack()
    if(!track)return transport.mediaArtwork(null)
    return transport.mediaArtwork(track.title,track.artist,track.cover)
  }
  if(!current)return transport.mediaArtwork(null)
  const url=current.cover
  const src=jacket?.url===url?jacket?.src:url
  const matches=src&&mediaSleeve.getAttribute('src')===src
  const image=matches&&mediaSleeve.complete&&mediaSleeve.currentSrc===mediaSleeve.src?mediaSleeve:null
  // The mini player may be showing a personal wallpaper instead of the track.
  const unavailable=surface.parked()||(!matches&&miniArtwork.matches&&mediaSleeve!==miniImage)
  transport.mediaArtwork(music.title(current),music.artist(current),url,unavailable?undefined:image)
}
mediaSleeve?.addEventListener('load',publishArtwork)
let jacket
function resetJacket(){
  jacket?.controller.abort()
  jacket=null
}
window.addEventListener('wave-park',resetJacket)
window.addEventListener('wave-mode',refreshArtwork)
const miniArtwork=matchMedia('(max-width:600px)')
miniArtwork.addEventListener('change',refreshArtwork)
new ResizeObserver(([entry])=>{
  if(player.platform==='linux')linuxSleeveHeight=entry.contentRect.height
  if(jacket&&jacket.size<1024&&(linuxSleeveHeight||$('sleeve').clientHeight)*devicePixelRatio>jacket.size)refreshArtwork()
}).observe($('sleeve'))
function refreshArtwork(){
  if(surface.parked())return
  const url=current?.cover
  // Fit the desktop copy to the physical sleeve. Keep the original URL
  // for mini backgrounds, the theatre, full-size view and file export.
  const standard=surface.mode()==='standard'
  const compact=(!standard||!!player.releaseArtwork)&&!miniArtwork.matches&&url?.startsWith('file:///')
  // A first Linux desktop cover can start at the display minimum. The existing
  // sleeve observer requests a larger copy as soon as the real size is known.
  const pendingSize=!loaded&&efficientLinuxDesktop()
  const size=compact?Math.min(1024,Math.max(standard?512:384,Math.ceil((linuxSleeveHeight||(pendingSize?0:$('sleeve').clientHeight))*devicePixelRatio/64)*64)):0
  function show(src){
    // A cached sleeve can survive a mode switch. Keep zoom and export on the original.
    if(src&&compact)$('image').dataset.original=url
    else delete $('image').dataset.original
    setMiniArt(src)
    themes.setTrack(src===url?current:{...current,cover:src})
  }
  if(jacket?.url===url&&jacket?.size===size){
    if(jacket.src)show(jacket.src)
    return
  }
  resetJacket()
  if(!compact)return show(url)
  const request=jacket={url,size,controller:new AbortController()}
  show(null)
  request.ready=thumbnail(url,size,request.controller.signal).catch(()=>request.controller.signal.aborted?null:url)
  request.ready.then(src=>{
    if(jacket!==request||current?.cover!==url)return
    request.src=src
    show(src)
  })
}
let sessionReady=!!returning,sessionWarning=false,lastPosition=0,restorePosition,waitingForDrive=false
function offline(url){
  return typeof url==='string'&&lastResult?.offlineRoots?.some(root=>url.startsWith(root))
}
$('resumeRetry').onclick=()=>load('refresh')
$('resumeSkip').onclick=()=>restoreSession(true)
function saveOrder(){
  roomSession?.queueChanged()
  audio.reconcile()
  drawTone()
  if(!sessionReady||!current||current.phoneVersion||current.source==='превью')return
  try{
    // The two clients can identify the same recording by different difficulties.
    const alternate=current.source==='stable'?all.find(t=>t.stableCopy?.audio===current.audio)?.audio:undefined
    localStorage.waveQueue=JSON.stringify({...lineup.snapshot(alternate),repeat:$('repeat').classList.contains('active')})
    savePosition()
  }catch{
    if(!sessionWarning)toast(tr('Не удалось сохранить очередь'))
    sessionWarning=true
  }
}
let restoringData=false
function savePosition(){
  if(restoringData)return
  if(!sessionReady||!current||current.phoneVersion||current.source==='превью'||restorePosition!=null||!audio.readyState||audio.error)return
  try{
    localStorage.wavePosition=JSON.stringify({id:music.key(current),map:current.mapId,audio:current.audio,title:music.title(current),
      family:current.rate?.id,bpm:current.rate?.bpm,
      time:audio.ended?0:audio.currentTime})
    lastPosition=Date.now()
  }catch{}
}
function restoreSession(skip=false){
  let restored,position
  const available=all.filter(t=>!journal.hidden(t)&&t.source!=='превью')
  if(!sessionReady){
    let saved,p
    try{saved=JSON.parse(localStorage.waveQueue)}catch{}
    try{p=JSON.parse(localStorage.wavePosition)}catch{}
    const wait=!skip&&offline(saved?.activeAudio||localStorage.last)
    if(!Number.isFinite(p?.time)||p.time<0)p=undefined
    try{restored=lineup.restore(saved,available,wait)}catch{}
    if(restored===null||(!restored&&wait)){
      if(!waitingForDrive){
        waitingForDrive=true
        const label=p?.title&&p.audio===(saved?.activeAudio||localStorage.last)?clock(p.time)+' · '+p.title:''
        $('resumeTrack').textContent=$('resumeTrack').title=label
        $('resumeSource').hidden=false
        queuePanel.close()
        lineup.start([])
        select(undefined)
        render(true)
      }
      return
    }
    if(restored){
      audio.loop=saved.repeat===true
      $('repeat').classList.toggle('active',audio.loop)
      $('shuffle').classList.toggle('active',lineup.shuffled())
    }
    if(restored&&p?.time>0){
      if(restored.recordings&&!restored.split&&music.copies(restored).some(t=>t.audio===p.audio))position=music.position(p,restored,p.time)
      else if(p.family&&p.family===restored.rate?.id&&p.bpm>0&&restored.rate.bpm>0)position=p.time*p.bpm/restored.rate.bpm
      else if(p.audio===restored.audio||p.id===music.key(restored)&&p.map===restored.mapId||
        p.audio===saved.activeAudio&&saved.alternate===restored.audio)position=p.time
    }
  }
  if(!restored){
    const last=localStorage.last
    const savedTrack=last&&available.find(t=>t.audio===last)
    lineup.start(available,savedTrack||available.find(t=>t.cover)||available[0],{kind:'Все'})
  }
  waitingForDrive=false
  $('resumeSource').hidden=true
  sessionReady=true
  select(lineup.active(),false,position)
  if(!all.length)render(true)
}
function startList(list,track){
  if(roomSession?.following())return roomSession.pick(track)
  if(!track||journal.hidden(track))return toast(tr('Трек скрыт'))
  select(lineup.start(list.filter(t=>!journal.hidden(t)),track,shelf.queueOrigin(track)),true,undefined,true)
}
// The first row can be the file already opened by restoreSession. Reuse it
// only before the very first play, never after a seek, retry or track change.
let primedTrack
function forgetPrimed(){primedTrack=undefined}
for(const name of ['play','seeking','error'])audio.addEventListener(name,forgetPrimed)
let linkedStart=false
function select(t,play=false,position,manual=false,link){
  linkedStart=!!link&&position!=null
  // A click can beat loadedmetadata on the primed local file. Let play()
  // continue that request, rather than cancelling it and loading twice.
  const reuse=primedTrack&&t===primedTrack&&current===t&&manual&&play&&position==null&&
    audio.src===t.audio&&audio.paused&&(audio.readyState>=2||audio.networkState===HTMLMediaElement.NETWORK_LOADING)&&
    !audio.currentTime&&!audio.seeking&&!audio.ended&&!audio.error&&!audio.mixing&&!segment.active()
  forgetPrimed()
  if(t){
    waitingForDrive=false
    $('resumeSource').hidden=true
    sessionReady=true
  }
  account.tick()
  segment.clear()
  phoneLoading=null
  phoneProgress()
  if(phoneObject.startsWith('blob:'))URL.revokeObjectURL(phoneObject)
  phoneObject=''
  current=t
  const savedMod=trackPrefs.open(t)
  const setting=link?.mod||savedMod
  apiRevision++
  if(t?.phoneVersion)queueMicrotask(fetchPhoneArt)
  restorePosition=position
  account.reset()
  caption()
  if(t){
    if(!t.phoneVersion&&t.source!=='превью')localStorage.last=t.audio
    if(t.phoneVersion){
      audio.pause()
      audio.removeAttribute('src')
      audio.load()
    }else{
      const first=!audio.src&&!play&&t.audio.startsWith('file:')
      if(reuse&&!trackPrefs.bounds())audio.reconcile()
      else if(manual)audio.manual(t.audio)
      else audio.src=t.audio
      // Assigning src already loads the local deck. Reopening the same file
      // also restarts waveform decoding and discards buffered audio.
      // When the user selects the restored file before metadata arrives,
      // select() has already discarded its saved position. Keep the pending
      // load. A real seek below still invalidates it before any later click.
      if(first&&(!position||(efficientLinuxDesktop()&&!link))&&!trackPrefs.bounds())primedTrack=t
    }
    if(!roomSession?.overridesRate()&&(setting.id!==speed||setting.keep!==audio.preservesPitch||setting.rate!==speeds[speed]))
      applySpeed(setting,false)
    else audio.playbackRate=speeds[speed]
    if(play&&!linkedStart)start()
  }else{
    audio.pause()
    audio.removeAttribute('src')
    audio.load()
    if(!waitingForDrive)for(const key of ['waveQueue','wavePosition','last'])localStorage.removeItem(key)
  }
  drawTrackChoice()
  update()
  queuePanel.draw(true)
  saveOrder()
}
audio.addEventListener('loadedmetadata',()=>{
  if(linkedStart){
    linkedStart=false
    const at=restorePosition
    restorePosition=undefined
    if(!Number.isFinite(audio.duration)||at>=audio.duration)return toast(tr('Метка времени за пределами трека'))
    // An explicit timestamp wins for this play only. Keep the saved A–B loop intact.
    const pair=trackPrefs.bounds()
    if(!pair||at<pair[0]||at>=pair[1]||!segment.recall(at))audio.currentTime=at
    savePosition()
    start()
    return
  }
  if(segment.recall(restorePosition)){
    restorePosition=undefined
    savePosition()
    return
  }
  if(restorePosition==null)return
  if(restorePosition<audio.duration-.5){
    if(restorePosition&&efficientLinuxDesktop())forgetPrimed()
    audio.currentTime=restorePosition
  }
  restorePosition=undefined
  savePosition()
})
audio.addEventListener('timeupdate',()=>{if(Date.now()-lastPosition>5000)savePosition()})
for(const name of ['pause','seeked'])audio.addEventListener(name,savePosition)
window.addEventListener('pagehide',savePosition)
function updatePlayButton(){
  const playing=roomSession?.following()?roomSession.guestPlaying():!audio.paused
  $('play').innerHTML=icon(playing?'pause':'play')
}
function update(){
  document.body.classList.toggle('playing',!audio.paused)
  updatePlayButton()
  syncHearts()
  for(const row of rows.children){
    row.classList.toggle('selected',music.sameTrack(row.track,current))
    const button=row.querySelector('.heart')
    if(button){
      const on=music.contains(fav,row.track)
      button.classList.toggle('active',on)
      button.setAttribute('aria-pressed',String(on))
    }
  }
  publish()
}
function heartTarget(){
  return roomSession?.following()?roomSession.localState().track:current
}
let lastGuest=false
function syncHearts(){
  lastGuest=!!roomSession?.following()
  const target=heartTarget()
  const liked=!!target&&music.contains(fav,target)
  for(const id of ['like','miniLike']){
    const b=$(id)
    b.classList.toggle('active',liked)
    b.disabled=!target
    b.setAttribute('aria-pressed',String(liked))
    b.title=tr(liked?'Убрать из любимых':'В любимые')
    b.setAttribute('aria-label',b.title)
  }
}
function publishLocal(force=false){
  if(roomSession?.following()||lastGuest)syncHearts()
  if(!apiActive)return
  const room=roomSession?.following()?roomSession.localState():null
  const track=room?room.track:current
  const song=room?room.song:current
  const source=room?'room:'+room.key:apiRevision+':'+current?.audio
  if(source!==apiSource||!song){
    apiSource=source
    apiTrackId=null
  }
  if(song&&!apiTrackId)apiTrackId=crypto.randomUUID()
  const seconds=room?room.duration:audio.duration
  const durationMs=song&&Number.isFinite(seconds)?Math.round(seconds*1000):0
  const positionMs=song?Math.round(1000*((room?room.position:audio.currentTime)||0)):0
  const state={
    trackId:apiTrackId,audio:track?.audio,cover:track?.cover,coverOwner:track?.coverOwner,
    title:room?room.song?.title:current&&music.title(current),
    artist:room?room.song?.artist:current&&music.artist(current),
    liked:track?music.contains(fav,track):null,guest:!!room,
    playing:room?room.playing:!!current&&!audio.paused&&!audio.ended&&!audio.error&&audio.readyState>=3,
    volume:audio.muted?0:Math.round(audio.volume*100),
    rate:room?room.rate:audio.playbackRate,speed:room?room.speed:speed,
    preservesPitch:room?room.preserve:audio.preservesPitch,tone:room?room.tone:current?tonePrefs.value(current):0,
    canSeek:!room&&durationMs>0&&!audio.error&&audio.readyState>=1,durationMs
  }
  const sampledAt=Date.now()
  if(!force&&apiLast&&Object.keys(state).every(k=>state[k]===apiLast[k])){
    const elapsed=sampledAt-apiLast.sampledAt
    const expected=apiLast.positionMs+(state.playing?elapsed*state.rate:0)
    if(Math.abs(positionMs-expected)<150&&(!state.playing||elapsed<5000))return
  }
  apiLast={...state,positionMs,sampledAt}
  player.localStatus(apiLast)
}
function publish(){
  publishLocal()
  window.dispatchEvent(new Event('capsule-track'))
  if(playbackSession){
    const session=playbackSession
    const title=music.title(current),artist=music.artist(current)
    if(mediaSleeve)publishArtwork()
    else if(!current)session.metadata=null
    else if(typeof MediaMetadata!=='undefined'&&(session.metadata?.title!==title||session.metadata?.artist!==artist)){
      session.metadata=new MediaMetadata({title,artist})
    }
    session.playbackState=!current?'none':audio.paused?'paused':'playing'
  }
  player.status({
    liked:current?music.contains(fav,current):null,
    title:current?music.title(current):null,artist:current?music.artist(current):null,
    label:current?music.artist(current)+' — '+music.title(current):'osu!wave',
    playing:!audio.paused,saving:surface.saving(),still:document.documentElement.classList.contains('still'),speed,rate:audio.playbackRate,cover:current?.cover,
    volume:audio.muted?0:Math.round(audio.volume*100)
  })
}
$('animations').addEventListener('input',publish)
$('defaults').addEventListener('click',publish)
// The OS projects from the last position and playback rate between updates.
let lastMediaPosition=0,linuxClock
function publishPosition(){
  const session=playbackSession
  if(!session?.setPositionState)return
  const duration=audio.duration,position=audio.currentTime,playbackRate=audio.playbackRate
  lastMediaPosition=performance.now()
  try{
    if(!current||audio.error||audio.ended||!Number.isFinite(duration)||duration<=0||
       !Number.isFinite(position)||!Number.isFinite(playbackRate)||playbackRate<=0){
      session.setPositionState()
      linuxClock=null
    }else{
      session.setPositionState({duration,playbackRate,position:Math.max(0,Math.min(position,duration))})
      if(player.platform==='linux'&&transport?.mediaArtwork)linuxClock={position,playbackRate,at:lastMediaPosition}
    }
  }catch{ /* Some platforms expose metadata only. */ }
}
for(const name of ['playing','pause','seeked','ratechange','durationchange','emptied','ended','error'])
  audio.addEventListener(name,publishPosition)
audio.addEventListener('timeupdate',()=>{
  if(!audio.paused&&performance.now()-lastMediaPosition>=900){
    // MPRIS advances the supplied position. Correct a stalled clock, but don't
    // broadcast identical projections to the Linux desktop on every tick.
    const expected=linuxClock&&linuxClock.position+(performance.now()-linuxClock.at)*linuxClock.playbackRate/1000
    if(!linuxClock||Math.abs(audio.currentTime-expected)>.12)publishPosition()
  }
  if(apiActive&&!audio.paused&&Date.now()-apiLast.sampledAt>=1000)publishLocal()
})
for(const name of ['playing','waiting','seeked','ratechange','durationchange','emptied','ended','error'])
  audio.addEventListener(name,()=>publishLocal(name==='seeked'))
async function start(){
  if(roomSession?.following())return roomSession.control('play')
  const track=current
  if(track?.phoneVersion&&!phoneObject&&!await loadPhone(track))return
  const {blocked,busy,suspended}=outputs.state()
  if(suspended)return
  if(blocked||busy){
    const ready=await outputs.ready()
    if(track!==current)return
    if(!ready){
      if(outputs.state().blocked&&!outputs.state().suspended)toast(tr('Выберите доступный аудиовыход у громкости'))
      return
    }
  }
  try{await audio.play()}catch(e){if(e.name!=='AbortError')toast(tr('Не удалось воспроизвести трек'))}
}
function step(n,manual=true){
  if(roomSession?.following())return roomSession.skip(n)
  const next=lineup.step(n)
  if(next)select(next,true,undefined,manual)
}
$('next').onclick=()=>step(1)
$('prev').onclick=()=>step(-1)
$('play').onclick=()=>{
  if(roomSession?.following())return roomSession.control()
  if(current)return audio.paused?start():audio.pause()
  if(innerWidth<600)player.window('full')
  else if(waitingForDrive)load('refresh')
  else if(all.length){
    if(all.every(t=>journal.hidden(t)))shelf.navigate('hidden')
    else{restoreSession();if(current)start()}
  }
  else if(!busy)$('folders').showModal()
}
$('miniLike').onclick=$('like').onclick=()=>favorite(heartTarget())
$('shuffle').onclick=()=>{
  lineup.shuffle($('shuffle').classList.toggle('active'))
  queuePanel.draw(true)
  saveOrder()
}
$('repeat').onclick=()=>{
  const wasSegment=segment.active()
  segment.clear()
  audio.loop=wasSegment||!audio.loop
  $('repeat').classList.toggle('active',audio.loop)
  saveOrder()
}
for(const name of ['play','pause'])audio.addEventListener(name,update)
audio.addEventListener('ended',()=>{
  if(segment.restart())return start()
  if(current?.ref||current?.source!=='превью'||lineup.remaining())step(1,false)
})
audio.addEventListener('error',()=>{if(linkedStart){linkedStart=false;restorePosition=undefined}if(current)toast(tr('Файл недоступен или формат не поддерживается'))})
function clock(s){return Math.floor(s/60)+':'+String(Math.floor(s%60)).padStart(2,'0')}
function paint(el){el.style.setProperty('--progress',el.value/el.max*100+'%')}
let seekDrag
const progressDesktop=(player.softwareDisplay||player.performanceMode)&&matchMedia('(min-width:601px)')
if(progressDesktop){
  const refreshRail=()=>{lastRailAt=0;progress()}
  progressDesktop.addEventListener('change',refreshRail)
  window.addEventListener('wave-mode',refreshRail)
  for(const name of ['pause','seeked','ratechange'])audio.addEventListener(name,refreshRail)
  $('seek').addEventListener('pointerenter',refreshRail)
  if(player.softwareDisplay)$('seek').addEventListener('focus',refreshRail)
}
let lastRailAt=0
function setRailClock(el,value){
  if(el.textContent===value)return
  // Keep the text node and the surrounding flex items in place.
  if(progressDesktop&&el.firstChild?.nodeType===3&&el.firstChild===el.lastChild)el.firstChild.data=value
  else el.textContent=value
}
function progress(event){
  if(surface.hidden())return
  const d=Number.isFinite(audio.duration)?audio.duration:0
  const dragging=seekDrag?.revision===apiRevision
  const position=dragging?d*$('seek').valueAsNumber/1000:audio.ended?0:audio.currentTime
  const elapsed=clock(position/speeds[speed]),duration=clock(d/speeds[speed])
  let canvasStep=null
  if(player.softwareDisplay&&progressDesktop.matches&&surface.mode()!=='standard'){
    // A hidden native range still schedules layout. Coalesce only tiny,
    // passive updates of a plain rail on software-rendered Linux desktops.
    // Never sample the audio, room sync or interactive scrubbing at this rate.
    const now=performance.now(),rail=$('seek')
    if(event?.type==='timeupdate'&&lastRailAt&&d>0&&position<d-1&&
       !dragging&&!audio.seeking&&!audio.paused&&$('seekHead').hidden&&$('abRegion').hidden&&
       $('elapsed').textContent===elapsed&&$('duration').textContent===duration&&
       Math.abs(1000*position/d-rail.valueAsNumber)<8&&!rail.matches(':hover,:focus')){
      if(now-lastRailAt<450)return
      // Only the canvas is visible in Lightweight. Between clock changes
      // keep drawing its normal steps without laying out the native thumb.
      // Pointer entry, focus and explicit seeks always resync the input.
      if(surface.mode()==='light')canvasStep=Math.round(1000*position/d)
    }
    lastRailAt=now
  }
  setRailClock($('elapsed'),elapsed)
  setRailClock($('duration'),duration)
  if(!dragging&&canvasStep===null)$('seek').value=d?1000*position/d:0
  // The full-size canvas already paints this progress. Keep the range
  // value for interaction and paint the CSS rail only where it is visible.
  if(!progressDesktop?.matches||surface.mode()==='gaming')paint($('seek'))
  surface.moveMarker(d?position/d:0,!dragging&&!audio.seeking&&!audio.paused)
  surface.draw(false,canvasStep)
}
for(const name of ['timeupdate','durationchange','emptied'])audio.addEventListener(name,progress)
window.addEventListener('wave-visibility',progress)
function seekTo(seconds){
  if(roomSession?.following()||!current||audio.error||!audio.readyState||!Number.isFinite(audio.duration)||
     !Number.isFinite(seconds)||seconds<0||seconds>audio.duration+.0005)return
  const time=Math.min(seconds,audio.duration)
  restorePosition=undefined
  if(segment.outside(time))segment.clear()
  audio.currentTime=time
  progress()
}
// Keep timeupdate from overwriting the native range during a scrub.
$('seek').onpointerdown=e=>{
  if(e.button!==0||seekDrag||roomSession?.following())return
  seekDrag={id:e.pointerId,revision:apiRevision}
  surface.moveMarker()
}
function finishSeek(e){
  if(!seekDrag||e.type!=='blur'&&e.pointerId!==seekDrag.id)return
  const same=seekDrag.revision===apiRevision
  seekDrag=undefined
  if(same&&e.type==='pointerup')seekTo(audio.duration*$('seek').valueAsNumber/1000)
  progress()
}
for(const name of ['pointerup','pointercancel','blur'])window.addEventListener(name,finishSeek,name!=='blur')
$('seek').oninput=()=>{
  if(seekDrag)return progress()
  seekTo(audio.duration*$('seek').valueAsNumber/1000)
}
const modButtons=['ht','nm','dt','nc','dc']
function setSpeed(id,roomPitch,customPitch){
  const keep=id==='custom'?(customPitch??$('keepPitch').checked):id!=='nc'&&id!=='dc'
  if(roomPitch!==undefined)return applySpeed({id,rate:speeds[id],keep:roomPitch})
  if(roomSession?.following())return roomSession.requestRate(speeds[id],keep)
  roomSession?.clearRate()
  applySpeed(trackPrefs.choose(id,speeds[id],keep))
}
function applySpeed({id,rate,keep},refresh=true){
  speed=id
  if(id==='custom')speeds.custom=rate
  audio.preservesPitch=keep
  audio.defaultPlaybackRate=audio.playbackRate=rate
  nightcore.enable(id==='nc'||id==='custom'&&!keep&&rate>1)
  for(const key of modButtons){
    $(key).classList.toggle('active',key===id)
    $(key).setAttribute('aria-pressed',String(key===id))
  }
  drawRate(id,rate)
  segment.redraw()
  $('miniSpeed').textContent=id==='nm'||id==='custom'?rate+'×':id.toUpperCase()
  $('miniSpeed').classList.toggle('active',id!=='nm')
  if(refresh){progress();update()}
}
for(const id of modButtons)$(id).onclick=()=>setSpeed(id===speed?'nm':id)
$('miniSpeed').onclick=()=>setSpeed({nm:'dt',dt:'nc',nc:'ht',ht:'dc'}[speed]||'nm')
const miniSound=$('miniSound'),miniVolume=$('miniVolume')
function drawSound(){
  const value=audio.muted?0:Math.round(audio.volume*100)
  $('mute').innerHTML=icon(audio.muted?'silent':'volume')
  $('mute').title=tr(audio.muted?'Включить весь звук':'Отключить весь звук')
  const mute=$('theaterMute'),level=$('theaterVolume')
  mute.innerHTML=icon(value?'volume':'silent')
  mute.title=$('mute').title
  mute.setAttribute('aria-label',mute.title)
  level.value=value
  level.title=tr('Громкость')+' '+value+'%'
  level.setAttribute('aria-valuetext',value+'%')
  paint(level)
  miniSound.innerHTML=icon(value?'volume':'silent')
  miniVolume.value=value
  miniVolume.title=tr('Громкость')+' '+value+'%'
  miniVolume.setAttribute('aria-valuetext',value+'%')
  miniSound.title=miniVolume.title+' · '+tr(miniVolume.hidden?'Показать ползунок':'Скрыть ползунок')
  miniSound.setAttribute('aria-label',miniSound.title)
  paint(miniVolume)
}
function showMiniVolume(open){
  miniVolume.hidden=!open
  miniSound.setAttribute('aria-expanded',String(open))
  drawSound()
}
miniSound.onclick=()=>showMiniVolume(miniVolume.hidden)
function changeVolume(value,keepMute=false){
  $('volume').value=value
  applyMusicVolume(keepMute)
}
miniVolume.oninput=()=>changeVolume(miniVolume.value)
$('theaterMute').onclick=()=>$('mute').click()
$('theaterVolume').oninput=e=>changeVolume(e.target.value)
for(const control of [miniSound,miniVolume,$('theaterSound')]){
  control.onwheel=e=>{
    if(!e.deltaY||e.ctrlKey)return
    e.preventDefault()
    changeVolume(+miniVolume.value-2*Math.sign(e.deltaY))
  }
}
matchMedia('(max-width:600px)').addEventListener('change',()=>showMiniVolume(false))
// Preview 47 applied two multipliers. Keep the audible music level on upgrade.
if(localStorage.waveMusicVolume!=null){
  const old=Number(localStorage.waveMusicVolume)
  if(old>=0&&old<=100)localStorage.volume=Math.round(Number(localStorage.volume??40)*old/100)
  localStorage.removeItem('waveMusicVolume')
}
$('volume').value=localStorage.volume??40
function applyMusicVolume(keepMute){
  audio.volume=$('volume').value/100
  localStorage.volume=$('volume').value
  if(!keepMute&&audio.muted)audio.muted=false
  hitPlayer.musicLevel(+$('volume').value)
  paint($('volume'))
  drawSound()
}
$('volume').oninput=()=>applyMusicVolume(false)
applyMusicVolume(!!returning)
$('mute').onclick=()=>{
  audio.muted=!audio.muted
  drawSound()
}
audio.addEventListener('volumechange',publish)
const communityDisplay=$('communityDisplay')
const communityStatus=$('community').querySelector('small')
let communityCount=null
function drawCommunity(){
  const allowed=communityDisplay.value==='online'
  $('community').hidden=communityDisplay.value==='hidden'
  communityStatus.hidden=!allowed||!Number.isSafeInteger(communityCount)||communityCount<0
  communityStatus.querySelector('b').textContent=communityStatus.hidden?'':String(communityCount)
}
function applyCommunity(){
  drawCommunity()
  player.window(communityDisplay.value==='online'?'community-start':'community-stop')
}
communityDisplay.value=['link','hidden'].includes(localStorage.communityDisplay)?localStorage.communityDisplay:'online'
communityDisplay.onchange=()=>{
  localStorage.communityDisplay=communityDisplay.value
  applyCommunity()
}
applyCommunity()
const discordToggle=$('discord')
discordToggle.checked=localStorage.discordPresence==='true'
let discordState='idle'
function drawDiscord(){
  const messages={
    off:'Трек, исполнитель, обложка osu!, мод и прогресс',
    idle:'Включите трек, чтобы показать статус',
    connecting:'Подключаемся к Discord…',
    connected:'Статус передан в Discord',
    offline:'Запустите Discord на компьютере. Подключимся автоматически.',
    error:'Discord не принял статус. Если ошибка повторится, перезапустите Discord.'
  }
  const state=discordToggle.checked?discordState:'off'
  $('discordStatus').dataset.state=state
  $('discordStatus').textContent=tr(messages[state])
}
function shareTrack(){
  if(!discordToggle.checked)return
  const playing=current&&!audio.paused&&!audio.ended&&!audio.error&&audio.readyState>=2
  if(!playing&&discordState!=='idle'){
    discordState='idle'
    drawDiscord()
  }
  player.presence(playing?{
    title:music.title(current),artist:music.artist(current),speed,setId:current.setId,
    duration:audio.duration,position:audio.currentTime,rate:audio.playbackRate,room:roomSession?.invitation()
  }:null,true)
}
discordToggle.onchange=()=>{
  roomSession?.discordChanged()
  localStorage.discordPresence=discordToggle.checked
  discordState='idle'
  drawDiscord()
  if(discordToggle.checked)shareTrack()
  else player.presence(null)
}
for(const name of ['playing','pause','ended','error','emptied','seeked','ratechange','durationchange'])
  audio.addEventListener(name,shareTrack)
drawDiscord()
if(discordToggle.checked)shareTrack()
player.listen((id,value)=>{
  if(id==='reviewUpdate')$('reviewUpdate').click()
  else if(id==='communityOnline'){
    communityCount=value
    drawCommunity()
  }
  else if(id==='windowVisible')surface.setVisible(value)
  else if(id==='performanceMode')surface.setMode(value)
  else if(id==='windowTray')surface.setTray(value)
  else if(id==='suspend'){
    roomSession?.stop()
    outputs.suspend()
    saveOrder()
    account.save()
  }
  else if(id==='resume'){
    outputs.wake()
    publish()
    window.dispatchEvent(new Event('wave-resume'))
  }
  else if(id==='mediaKey')handleMedia?.(value,'global')
  else if(id==='miniIdle'){
    if(value==='pass'){
      showMiniVolume(false)
      document.activeElement?.blur()
    }
    document.body.classList.toggle('mini-idle',!!value)
  }
  else if(id==='discordState'&&value==='joinUnsupported')roomSession?.unsupported()
  else if(id==='discordState'){discordState=value;drawDiscord()}
  else if(id==='roomJoin')roomSession?.invite(value)
  else if(id==='roomFriends')roomSession?.friends(value)
  else if(id==='lastfm')scrobbler.update(value)
  else if(id==='libraryProgress')libraryUI.progress(value)
  else if(id==='mapProgress')mapStatus(value)
  else if(id==='updateProgress')return // Handled by settings.js, never a button command.
  else if(id==='sync')load('auto')
  else if(id==='plasmaStarting')toast(tr('Подключение капсулы к панели KDE…'))
  else if(id==='plasmaSetup')toast(tr('Добавьте виджет osu!wave на панель KDE в режиме редактирования'))
  else if(id==='plasmaFailed')toast(tr('Не удалось запустить виджет KDE'))
  else if(id==='gnomeSetup')toast(tr('Включите расширение в настройках капсулы и в GNOME Extensions.'))
  else if(id==='panelUnavailable')toast(tr('Не найдена подходящая панель. Проверьте размещение капсулы или режим XWayland.'))
  else if(id==='capsuleAlign'){
    Array.from($('capsuleAlign').children).find(button=>button.dataset.align===value)?.click()
  }
  else if(id==='capsulePosition'){
    $('capsulePosition').value=value
    $('capsulePosition').oninput()
  }
  else if(id==='capsuleVisible')window.dispatchEvent(new CustomEvent('capsule-visible',{detail:value}))
  else if(id==='barState'){
    $('bar').setAttribute('aria-pressed',String(value))
    $('bar').title=tr(value?'Скрыть с панели задач':'Показать на панели задач')
  }
  else if(id==='taskbar'){
    $('taskbar').checked=value
    $('taskbar').oninput()
  }
  else if(id==='apiActive'){
    apiActive=value
    apiLast=null
    publishLocal()
  }
  else if(id==='seek'){
    if(value.trackId===apiTrackId&&apiSource===apiRevision+':'+current?.audio)seekTo(value.positionMs/1000)
  }
  else if(id==='apiPlay'||id==='apiPause'){
    if(roomSession?.following())roomSession.control(id==='apiPlay'?'play':'pause')
    else if(current&&(id==='apiPlay')===audio.paused)$('play').click()
  }
  else if(id==='like'&&roomSession?.following())favorite(roomSession.localState().track)
  else if(id==='volume')changeVolume(value)
  else if(Object.hasOwn(speeds,id))setSpeed(id)
  else $(id).click()
})
document.onkeydown=e=>{
  if(e.key==='Escape'&&!miniVolume.hidden){
    showMiniVolume(false)
    miniSound.focus()
    return
  }
  if(e.target.matches('input,select')||document.querySelector('dialog[open]'))return
  if(e.code==='Space'&&!e.target.matches('button')){
    e.preventDefault()
    $('play').click()
  }
}
const guide=createGuide()
shelf.init()
visuals.init()
theater.init()
account.init()
applySpeed(trackPrefs.open(current))
if(returning?.loop){
  $('repeat').classList.toggle('active',returning.repeat)
  segment.recall(audio.currentTime)
}
// Show the last local snapshot first, then reconcile in the background.
load('cache').then(()=>load()).then(async()=>{
  if(returning){
    const {page}=returning
    returning=null
    await shelf.navigate(page.filter,page.query)
    list.scrollTop=page.top
    viewport()
    if(!segment.active())$('repeat').classList.toggle('active',audio.loop)
    $('shuffle').classList.toggle('active',lineup.shuffled())
    progress()
  }
  transport?.connected()
  guide.auto()
})
function parkDesktop(top){
  // Sessions with a live peer, a device transfer or a map-specific scheduler
  // must not lose their existing controllers when the window disappears.
  if(!transport||busy||!current||!sessionReady||!current.audio.startsWith('file:')||
    lineup.active()?.audio!==current.audio||roomSession?.active()||apiActive||
    audio.seeking||audio.mixing||segment.active()||$('enableAB').checked||
    $('hits').checked||$('drums').checked&&!audio.preservesPitch&&audio.playbackRate>1||outputs.state().busy||
    !['Все','stable','lazer','fav'].includes(filter)||chartFilters.active()||
    document.querySelector('dialog[open],:popover-open')||!$('stageView').hidden||!$('queuePane').hidden||
    !window.dispatchEvent(new Event('wave-before-detach',{cancelable:true})))return
  const queue=lineup.transfer(surface.mode()==='gaming')
  if(queue.entries.some(e=>!e.track.audio?.startsWith('file:')))return
  saveOrder()
  const page={filter,query:$('query').value,top}
  const snapshot={queue,page,...account.handoff(),scrobbles:scrobbler.snapshot(),names:music.displayNames(),speed,speeds,drums:$('drums').checked,saving:surface.saving(),...surface.baseMotion(),
    still:document.documentElement.classList.contains('still'),display:capsuleView.read(JSON.parse(localStorage.capsuleDisplay||'{}'))}
  window.dispatchEvent(new CustomEvent('capsule-visible',{detail:false}))
  transport.detach(snapshot)
}
setTimeout(()=>player.updates('ready').catch(()=>{}),8000)
