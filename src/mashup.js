// Local audition only. Neither lane goes through the queue or writes playback history.
function openMashup(){
  if($('mashup'))return
  if(roomSession?.following()||roomSession?.hosting()){
    toast(tr('Отключитесь от Listen Together для сведения'))
    return
  }
  const dialog=tag('dialog')
  dialog.id='mashup'
  dialog.setAttribute('aria-labelledby','mashTitle')
  dialog.innerHTML=`
    <h2 id="mashTitle"></h2><button class="exit">${icon('close')}</button><p></p>
    <div class="mxStyle" role="group"><button>Vinyl</button><button>Studio</button></div>
    <div class="mxEditor">
      <div class="mxLanes"></div>
      <div class="mxTicks"></div><div class="mxScale"><i></i></div>
      <input id="mxSeek" type="range" min="0" step="any" value="0">
      <input id="mxPan" type="range" min="0" step="any" value="0" disabled>
    </div>
    <div class="mxModes"><button aria-pressed="true"></button><button aria-pressed="false">Fade</button><button aria-pressed="false">Rise</button>
      <div class="mxZoom" role="group">
        <button id="mxCenter" aria-pressed="false">${icon('locate')}</button>
        <button id="mxLess">${icon('min')}</button><button id="mxFit">1×</button><button id="mxMore">${icon('plus')}</button>
      </div>
      <output></output></div>
    <div class="mxTools">
      <label><span></span><input id="mxOffset" type="number" step="0.01" value="0"></label>
      <button id="mxLink" aria-pressed="false"></button>
      <button id="mxReset">${icon('refresh')}</button>
      <label><span></span><input id="mxBalance" type="range" min="0" max="100" value="50"><output>50 / 50</output></label>
    </div>
    <div class="mxTransport"><output></output><p class="mxHelp"></p><button id="mxPlay"></button></div>
    <div role="status"></div>
    <div class="mxOutput" hidden><span role="alert"></span><button id="mxRetry"></button><button id="mxDefault"></button></div>`
  document.body.append(dialog)
  const find=s=>dialog.querySelector(s)
  const seek=find('#mxSeek'),offset=find('#mxOffset'),balance=find('#mxBalance')
  const play=find('#mxPlay'),message=find('[role=status]'),scale=find('.mxScale')
  const exit=find('.exit')
  find('h2').textContent=tr('Мешап')
  find('p').textContent=tr('Два локальных трека · Оригинальная скорость')
  const link=find('#mxLink')
  let linked=false
  function linkState(){
    link.setAttribute('aria-pressed',String(linked))
    link.innerHTML=icon(linked?'link':'unlink')
    link.title=tr(linked?'Разъединить дорожки':'Связать дорожки')
    link.setAttribute('aria-label',tr('Связать дорожки'))
    link.append(tr(linked?'Связаны':'Раздельно'))
    find('.mxHelp').textContent=tr(linked?'Двигайте обе дорожки вместе':'Тяните дорожку для сдвига, край для растяжения')
  }
  link.onclick=()=>{linked=!linked;linkState()}
  linkState()
  find('#mxReset').title=tr('Сбросить сдвиг и скорость обеих дорожек')
  find('#mxReset').onclick=()=>{
    for(const lane of lanes){lane.start=0;setRate(lane,1)}
    overview()
    mode(false)
    layout()
  }
  const ticks=Array.from({length:5},()=>find('.mxTicks').appendChild(tag('span')))
  find('.mxTools span').textContent=tr('Сдвиг B, сек')
  find('.mxTools label:last-child span').textContent=tr('Баланс A / B')
  seek.setAttribute('aria-label',tr('Позиция микса'))
  exit.title=tr('Закрыть')
  exit.onclick=()=>dialog.close()
  const lanes=[]
  const styles=find('.mxStyle')
  styles.setAttribute('aria-label',tr('Оформление'))
  const [vinylButton,studioButton]=styles.children
  let studio=localStorage.mashupView==='studio'
  function showStyle(){
    dialog.classList.toggle('mxStudio',studio)
    vinylButton.setAttribute('aria-pressed',String(!studio))
    studioButton.setAttribute('aria-pressed',String(studio))
    for(const lane of lanes){
      lane.painted=null
      paint(lane)
    }
  }
  showStyle()
  styles.onclick=e=>{
    if(!e.target.matches('button')||studio===(e.target===studioButton))return
    studio=!studio
    showStyle()
    localStorage.mashupView=studio?'studio':'vinyl'
  }
  const [mix,fade,rise]=dialog.querySelectorAll('.mxModes>button')
  const center=find('#mxCenter'),pan=find('#mxPan'),fit=find('#mxFit'),less=find('#mxLess'),more=find('#mxMore')
  for(const [el,label] of [[center,'Держать стык в центре'],[fit,'Показать весь микс'],[less,'Отдалить'],[more,'Приблизить'],[pan,'Прокрутить шкалу']]){
    el.title=tr(label)
    el.setAttribute('aria-label',el.title)
  }
  center.append(tr('Стык'))
  find('.mxZoom').setAttribute('aria-label',tr('Масштаб'))
  scale.title=tr('Колесо меняет масштаб, Shift и колесо сдвигают шкалу')
  const region=find('.mxScale i')
  mix.textContent=tr('Наложение')
  let fading=false,from=0,to=0,left=0,span=1,zoom=false
  let manual=0,centered=false
  const clamp=(n,max)=>Math.max(0,Math.min(max,n))
  const minimum=()=>Math.min(total,Math.max(.5,total/512))
  function overview(){
    centered=false
    manual=0
    zoom=false
  }
  function magnify(factor,anchor=.5){
    if(gesture||!total||seek.disabled)return
    const width=Math.min(total,Math.max(minimum(),span*factor))
    const middle=(from+to)/2
    if(width>=total||(centered&&factor>1&&width>2*Math.min(middle,total-middle)))overview()
    else{
      left+=anchor*(span-width)
      manual=width
      zoom=false
    }
    layout(false,true)
  }
  function scrollToTime(start){
    if(gesture||pan.disabled)return
    manual=span
    centered=zoom=false
    left=start
    layout(false,true)
  }
  pan.oninput=()=>scrollToTime(pan.valueAsNumber)
  fit.onclick=()=>{overview();layout(false,true)}
  more.onclick=()=>magnify(.5)
  less.onclick=()=>magnify(2)
  center.onclick=()=>{
    if(centered)overview()
    else{centered=true;manual=0;zoom=false}
    layout(false,true)
  }
  scale.addEventListener('wheel',e=>{
    if(seek.disabled||gesture)return
    const dx=e.deltaX||e.deltaY
    if(!dx)return
    e.preventDefault()
    if(e.shiftKey||Math.abs(e.deltaX)>Math.abs(e.deltaY))return scrollToTime(left+Math.sign(dx)*span*.15)
    const r=scale.getBoundingClientRect()
    magnify(e.deltaY<0 ? .8 : 1.25,clamp((e.clientX-r.left)/r.width,1))
  },{passive:false})
  function mode(on,resetView=true){
    fading=on
    if(resetView&&!centered)overview()
    zoom=!!on&&!centered&&!manual
    mix.setAttribute('aria-pressed',String(!on))
    fade.setAttribute('aria-pressed',String(on===fade))
    rise.setAttribute('aria-pressed',String(on===rise))
  }
  mix.onclick=()=>{mode(false);layout()}
  fade.onclick=rise.onclick=e=>{
    const [a,b]=lanes
    mode(e.currentTarget)
    if(b.start<=a.start||b.start+b.length<a.start+a.length||b.start>=a.start+a.length){
      a.start=0
      b.start=a.length-Math.min(8,a.length*.8,b.length*.8)
    }
    time=Math.max(0,b.start-1)
    layout()
  }
  function envelopeAt(lane,t){
    if(!fading)return 1
    const ratio=Math.max(0,Math.min(1,(t-from)/(to-from)))
    if(fading===rise)return lane.key==='A'?1-ratio**6:ratio**2
    return lane.key==='A'?Math.cos(ratio*Math.PI/2):Math.sin(ratio*Math.PI/2)
  }
  function paint(lane){
    const {canvas,length,start,clip,width}=lane
    if(!length||width<=0)return
    const closeUp=span<length*.4
    if(closeUp&&lane.peaks&&!lane.detail&&!lane.detailRequested){
      lane.detailRequested=true
      waveform(lane,lane.el,true)
    }
    const peaks=closeUp&&lane.detail||lane.peaks
    const step=Math.max(2,Math.round((studio?4:5)*span/width))
    const id=fading?[clip,width,length,fading.textContent,from,to,start,step].join('/'):
      width===length?step:[clip-start,width,length,step].join('/')
    if(id===lane.painted&&lane.data===peaks)return
    lane.painted=id
    lane.data=peaks
    const w=canvas.width,h=canvas.height,ctx=canvas.getContext('2d')
    ctx.clearRect(0,0,w,h)
    if(peaks){
      ctx.fillStyle=studio?'#eef0f7':lane.key==='A'?'#ff91b8':'#bbadff'
      for(let x=0;x<w;x+=step){
        const n=Math.min(peaks.length-1,Math.max(0,((clip-start)+width*x/w)*peaks.length/length))
        const i=Math.floor(n)
        const v=peaks[i]+((peaks[i+1]??peaks[i])-peaks[i])*(n-i)
        const height=Math.max(1,v*h*.76/(peaks===lane.detail?255:1))
        ctx.globalAlpha=.35+.55*envelopeAt(lane,clip+width*x/w)
        ctx.fillRect(x,(h-height)/2,step*(studio ? .54 : .65),height)
      }
      ctx.globalAlpha=1
    }
    if(fading){
      ctx.lineWidth=studio?1.65:3
      ctx.strokeStyle=studio?(lane.key==='A'?'#78e3cc':'#ffb071'):(lane.key==='A'?'#ff98ba':'#cabbff')
      ctx.beginPath()
      for(let x=0;x<=w;x+=2)ctx.lineTo(x,h-9-(h-18)*envelopeAt(lane,clip+width*x/w))
      ctx.save()
      ctx.lineWidth=studio?3.5:6
      ctx.strokeStyle='#100f1590'
      ctx.stroke()
      ctx.restore()
      ctx.stroke()
    }
  }
  let pending=Promise.resolve()
  function waveform(lane,el,zoomed=false){
    if(lane.length>1200)return
    pending=pending.then(async()=>{
      if(disposed||lane.el!==el||document.hidden)return
      const result=await surface.analyze(el.src,zoomed?'zoom':'mix')
      if(disposed||lane.el!==el||!result)return
      lane.peaks=result.peaks
      lane.detail=result.detail
      paint(lane)
    }).catch(()=>{})
  }
  let total=0,time=0,timer=0,playing=false,disposed=false,leader=null,lastTick=0
  // Starts and lengths are mix seconds. The media elements use source seconds.
  function setRate(lane,rate){
    lane.rate=Math.max(.5,Math.min(2,rate))
    if(!gesture?.dragged){
      lane.el.preservesPitch=true
      lane.el.playbackRate=lane.rate
    }
    lane.length=lane.duration/lane.rate
  }
  const local=t=>t?.audio?.startsWith('file:')
  const label=t=>music.artist(t)+' — '+music.title(t)
  const pct=(input,v)=>input.style.setProperty('--progress',v+'%')
  // Keep the main level for a solo lane and equal power in overlap.
  // Limit the sum at high master volumes, even for correlated sources.
  function setMixGain(){
    const [a,b]=lanes
    const x=time>=a.start&&time<a.start+a.length?a.gain*envelopeAt(a,time):0
    const y=time>=b.start&&time<b.start+b.length?b.gain*envelopeAt(b,time):0
    const norm=Math.max(1,x+y,Math.hypot(x,y)/(audio.volume||1))
    if(a.el&&a.el.volume!==x/norm)a.el.volume=x/norm
    if(b.el&&b.el.volume!==y/norm)b.el.volume=y/norm
  }
  function levels(){
    const b=balance.valueAsNumber
    pct(balance,b)
    find('.mxTools output').textContent=(100-b)+' / '+b
    for(const lane of lanes){
      const gain=lane.volume.valueAsNumber
      lane.out.textContent=gain+'%'
      pct(lane.volume,gain)
      lane.gain=audio.muted?0:audio.volume*gain/100*Math.min(1,(lane===lanes[0]?100-b:b)/50)
    }
    setMixGain()
    if(audition)audition.el.volume=audio.muted?0:audio.volume
  }
  function display(){
    seek.value=time
    const ratio=Math.max(0,Math.min(1,(time-left)/span))
    pct(seek,ratio*100)
    scale.style.setProperty('--mxHead',ratio*100+'%')
    scale.classList.toggle('outside',time<left||time>left+span)
    find('.mxTransport output').textContent=clock(time)+' / '+clock(total)
  }
  function state(){
    play.innerHTML=icon(playing?'pause':'play')
    play.append(tr(playing?'Пауза микса':'Воспроизвести микс'))
  }
  function pause(){
    playing=false
    clearInterval(timer)
    leader=null
    for(const lane of lanes)lane.el?.pause()
    state()
  }
  function sync(force=false){
    setMixGain()
    let next=null
    for(const lane of lanes){
      const el=lane.el
      if(!el||!lane.length||!Number.isFinite(el.duration))continue
      const t=time-lane.start
      const active=t>=0&&t<lane.length
      if(!active||!playing)el.pause()
      const target=Math.max(0,Math.min(el.duration,t*lane.rate))
      if(force||(!el.seeking&&(Math.abs(el.currentTime-target)>.075||
        (!active&&target===el.duration&&el.currentTime<target-.001))))el.currentTime=target
      if(!active||!playing)continue
      next??=lane
      if(el.paused&&(force||!el.ended))el.play().catch(err=>{
        if(!disposed&&playing&&el===lane.el&&err.name!=='AbortError'){
          pause()
          message.textContent=tr('Файл недоступен или формат не поддерживается')
        }
      })
    }
    leader=next
    lastTick=performance.now()
    display()
  }
  function tick(){
    if(!playing||leader?.el.seeking)return
    // A linked shift may introduce a silent lead-in or a gap.
    if(!leader)time+=(performance.now()-lastTick)/1000
    else time=leader.start+(leader.el.ended?leader.length:leader.el.currentTime/leader.rate)
    if(time>left+span&&time<total){
      if(zoom){zoom=false;layout(false);return}
      if(manual&&!centered&&time-left-span<.15){left=time;layout(false);return}
    }
    if(time>=total-.001){time=total;pause();display();return}
    sync()
  }
  function viewport(){
    const moving=gesture?.dragged
    // Keep both starts in mix time. Centering changes only the viewing
    // window, so the linked and separate editing tools remain independent.
    if(!moving){
      if(centered){
        const middle=(from+to)/2
        span=Math.min(total,manual||Math.max(minimum(),Math.abs(to-from)*1.6,Math.min(3,total)),
          Math.max(minimum(),2*Math.min(middle,total-middle)))||1
        left=clamp(middle-span/2,total-span)
      }else if(manual){
        span=Math.min(total,Math.max(minimum(),manual))||1
        left=clamp(left,total-span)
      }else{
        const pad=zoom?Math.max(.5,(to-from)*.26):0
        left=zoom?Math.max(0,from-pad):0
        span=(zoom?Math.min(total,to+pad):total)-left||1
      }
    }else if(centered&&!gesture.stretch&&gesture.items.length===1){
      left=clamp((from+to-span)/2,total-span)
    }
    const ready=lanes.every(l=>l.length>0)
    pan.disabled=!ready||span>=total-.001
    pan.max=Math.max(0,total-span)
    pan.value=left
    pan.style.setProperty('--window',Math.min(100,span*100/(total||1))+'%')
    center.setAttribute('aria-pressed',String(centered))
    center.disabled=fit.disabled=!ready
    less.disabled=pan.disabled
    more.disabled=!ready||span<=minimum()+.001
    fit.textContent=Number(Math.max(1,total/span).toFixed(1))+'×'
  }
  function layout(force=true,viewOnly=false){
    const [a,b]=lanes
    const shift=b.start-a.start
    offset.min=Math.min(-b.length,shift)
    offset.max=Math.max(a.length,shift)
    if(document.activeElement!==offset)offset.value=Number(shift.toFixed(2))
    total=Math.max(...lanes.map(lane=>lane.start+lane.length))
    from=Math.max(a.start,b.start)
    to=Math.min(a.start+a.length,b.start+b.length)
    if(fading&&(from>=to||a.start>b.start||a.start+a.length>b.start+b.length))mode(false,false)
    fade.disabled=rise.disabled=!a.length||!b.length
    viewport()
    find('p').textContent=lanes.every(l=>l.rate===1)?tr('Два локальных трека · Оригинальная скорость'):
      lanes.map(l=>l.key+'  '+l.rate.toFixed(2)+'×').join('   ·   ')
    region.hidden=to<=from
    region.style.left=100*(from-left)/span+'%'
    region.style.width=100*Math.max(0,to-from)/span+'%'
    find('.mxModes output').textContent=to>from?tr('Перекрытие')+' · '+(to-from).toFixed(2)+' s':''
    if(!viewOnly)levels()
    ticks.forEach((tick,i)=>{const at=left+span*i/4;tick.textContent=clock(at)+(span<8?'.'+String(Math.floor(at*100)%100).padStart(2,'0'):'')})
    seek.min=left
    seek.max=left+span
    time=Math.min(time,total)
    outputState()
    seek.disabled=offset.disabled=link.disabled=find('#mxReset').disabled=!lanes.every(lane=>lane.length>0)
    for(const lane of lanes){
      lane.clip=Math.max(lane.start,left)
      lane.width=Math.max(0,Math.min(lane.start+lane.length,left+span)-lane.clip)
      if(gesture?.dragged&&!zoom&&!manual&&!centered){
        lane.clip=lane.start
        lane.width=lane.length
      }
      lane.grip.hidden=lane.width<=0||lane.start+lane.length>left+span+.001
      lane.grip.setAttribute('aria-valuenow',String(Math.round(100/lane.rate)))
      lane.bar.style.marginLeft=100*(lane.clip-left)/span+'%'
      lane.bar.style.width=100*lane.width/span+'%'
      lane.caption.textContent=lane.key+' · '+clock(lane.length)
      paint(lane)
      lane.bar.title=lane.track?label(lane.track)+' · '+clock(lane.length):''
      lane.bar.hidden=!lane.length
    }
    if(viewOnly||gesture?.dragged)display()
    else sync(force)
  }
  // A file can be edited before its output is ready. Never silently fall back
  // to the system speakers when a specific headset was selected.
  const panel=find('.mxOutput'),retry=find('#mxRetry'),useDefault=find('#mxDefault')
  retry.textContent=tr('Повторить подключение')
  useDefault.textContent=tr('Системный выход для микса')
  let systemMix=false,refreshing=false,previewFailed=false,revision=0
  function outputState(){
    if(disposed)return
    play.disabled=refreshing||lanes.some(l=>!l.length||l.route!=='ready')
    const failed=previewFailed||lanes.some(l=>l.route==='failed')
    panel.hidden=!failed&&!refreshing
    if(panel.hidden)return
    panel.querySelector('span').textContent=tr('Не удалось подключить аудиовыход')
    retry.disabled=useDefault.disabled=refreshing
    useDefault.hidden=systemMix||!outputs.state().selected
  }
  async function connect(target){
    const {el}=target,token=revision
    const valid=()=>!disposed&&el===target.el&&token===revision
    target.route='pending'
    try{
      if(!systemMix&&!await outputs.ready())throw Error()
      if(!valid())return false
      const id=systemMix?'':outputs.state().selected
      if(!target.bridge&&id!==(el.sinkId||'')){
        try{
          await el.setSinkId(id)
        }catch(error){
          if(!valid()||!id)throw error
          // The test tone uses this already routed context. A renderer may
          // reject setSinkId on its own elements even when the bus works.
          const ctx=outputs.effects()
          if(!ctx||ctx.sinkId!==id)throw error
          target.bridge=ctx.createMediaElementSource(el)
        }
      }
      if(target.bridge){
        const ctx=target.bridge.context
        if(ctx.state==='suspended')await ctx.resume()
        if(!valid())return false
        if(ctx.state!=='running'||ctx.sinkId!==id||ctx!==outputs.effects())throw Error()
        target.bridge.connect(ctx.destination)
      }
      if(!valid())return false
      target.route='ready'
      return true
    }catch{
      if(valid())target.route='failed'
      return false
    }
  }
  function interrupted(){
    stopPreview()
    pause()
    if(systemMix||!outputs.state().blocked&&!outputs.state().busy)return
    revision++
    for(const lane of lanes)if(lane.el)lane.route='failed'
    outputState()
  }
  async function reconnect(system){
    stopPreview()
    pause()
    refreshing=true
    outputState()
    if(!system){
      try{await outputs.refresh()}catch{
        refreshing=false
        outputState()
        return
      }
    }
    if(disposed)return
    revision++
    systemMix=system
    previewFailed=false
    refreshing=false
    for(const lane of lanes){
      if(!lane.el||!lane.length||!Number.isFinite(lane.el.duration))continue
      // A MediaElementSource stays bound to its original context for life.
      if(system&&lane.bridge){
        dropAudio(lane)
        attach(lane)
      }else connect(lane).then(outputState)
    }
    outputState()
  }
  retry.onclick=()=>reconnect(false)
  useDefault.onclick=()=>reconnect(true)
  function dropAudio(lane){
    const el=lane.el
    lane.route=null
    lane.el=null
    lane.bridge?.disconnect()
    lane.bridge=null
    el.onloadedmetadata=el.onerror=null
    el.pause()
    el.removeAttribute('src')
    el.load()
    el.remove()
  }
  function release(lane){
    if(!lane.el)return
    dropAudio(lane)
    lane.peaks=lane.detail=null
    lane.detailRequested=false
    lane.painted=lane.data=null
    lane.duration=lane.length=0
    lane.rate=1
  }
  let audition
  function stopPreview(){
    if(!audition)return
    const {el,button}=audition
    el.ontimeupdate=el.onended=null
    dropAudio(audition)
    audition=null
    button.innerHTML=icon('play')
    button.setAttribute('aria-pressed','false')
  }
  function preview(t,button){
    const same=audition?.button===button
    stopPreview()
    if(same)return
    pause()
    const el=new Audio()
    const sample=audition={el,button}
    button.innerHTML=icon('pause')
    button.setAttribute('aria-pressed','true')
    el.volume=audio.muted?0:audio.volume
    message.textContent=''
    el.onerror=()=>{
      if(audition?.el!==el)return
      stopPreview()
      message.textContent=tr('Файл недоступен или формат не поддерживается')
    }
    el.onended=stopPreview
    el.onloadedmetadata=async()=>{
      const ready=await connect(sample)
      if(audition!==sample)return
      previewFailed=!ready
      outputState()
      if(!ready)return stopPreview()
      try{
        const start=Math.min(45,el.duration*.25)
        el.currentTime=start
        el.ontimeupdate=()=>{if(el.currentTime>=start+12)stopPreview()}
        await el.play()
      }catch{el.onerror?.()}
    }
    el.src=t.audio
  }
  function closePickers(){
    stopPreview()
    for(const lane of lanes){
      if(lane.picker.hidden)continue
      lane.picker.hidden=true
      lane.name.setAttribute('aria-expanded','false')
      clearTimeout(lane.searchTimer)
      lane.list.replaceChildren()
    }
  }
  dialog.addEventListener('pointerdown',e=>{
    dialog.classList.remove('mxTransportKey')
    if(!e.target.closest('.mxPicker,.mxName'))closePickers()
  })
  function choose(lane,t){
    closePickers()
    overview()
    pause()
    release(lane)
    lane.list.hidden=true
    lane.track=t
    lane.title.textContent=music.title(t)
    lane.artist.textContent=music.artist(t)
    lane.image?.remove()
    if(t.cover){
      const img=lane.image=tag('img')
      img.alt=''
      img.onerror=()=>img.remove()
      lane.sleeve.append(img)
      rowCover(img,t.cover)
    }
    lane.name.title=label(t)
    lane.picker.hidden=true
    message.textContent=''
    attach(lane)
  }
  function attach(lane){
    lane.detailRequested=!!lane.detail
    const el=lane.el=document.createElement('audio')
    el.hidden=true
    dialog.append(el)
    layout()
    levels()
    el.onerror=()=>{
      if(lane.el!==el)return
      pause()
      release(lane)
      layout()
      message.textContent=lane.key+' · '+tr('Файл недоступен или формат не поддерживается')
    }
    el.onloadedmetadata=async()=>{
      if(!Number.isFinite(el.duration)||el.duration<=0)return el.onerror()
      lane.duration=el.duration
      setRate(lane,lane.rate)
      if(!lane.peaks)waveform(lane,el)
      layout()
      await connect(lane)
      outputState()
    }
    el.preload='auto'
    el.src=lane.track.audio
  }
  for(const key of ['A','B']){
    const row=tag('div','','mxLane')
    row.innerHTML='<b>'+key+'</b><button class="mxName"></button><input type="range" min="0" max="100" value="100"><output></output><div class="mxPicker" hidden><input type="search"><div></div></div>'
    find('.mxLanes').append(row)
    const bar=tag('div')
    scale.append(bar)
    const picker=row.querySelector('.mxPicker'),list=picker.querySelector('div'),query=picker.querySelector('input')
    const lane={key,bar,picker,list,name:row.querySelector('button'),volume:row.querySelector('input'),out:row.querySelector('output'),start:0,length:0,rate:1}
    lanes.push(lane)
    lane.canvas=bar.appendChild(tag('canvas'))
    lane.canvas.width=1200
    lane.canvas.height=144
    lane.caption=bar.appendChild(tag('span'))
    lane.grip=bar.appendChild(tag('button','','mxGrip'))
    lane.grip.title=key+' · '+tr('Растянуть дорожку')
    lane.grip.setAttribute('role','slider')
    lane.grip.setAttribute('aria-label',lane.grip.title)
    lane.grip.setAttribute('aria-valuemin','50')
    lane.grip.setAttribute('aria-valuemax','200')
    query.placeholder=tr('Выберите трек из библиотеки')
    const info=tag('span')
    lane.title=tag('strong',query.placeholder)
    lane.artist=tag('small')
    info.append(lane.title,lane.artist)
    lane.sleeve=tag('span','','mxSleeve')
    lane.sleeve.append(tag('i','','vinyl'))
    lane.name.append(lane.sleeve,info)
    lane.name.insertAdjacentHTML('beforeend',icon('chevron'))
    query.setAttribute('aria-label',key+' · '+query.placeholder)
    lane.volume.setAttribute('aria-label',key+' · '+tr('Громкость'))
    lane.volume.oninput=levels
    let pages=[0]
    function search(page=0){
      if(!page)pages=[0]
      stopPreview()
      list.hidden=false
      list.replaceChildren()
      const q=query.value.trim().toLowerCase()
      if(page){
        const prev=tag('button','‹  '+tr('Предыдущая страница'))
        prev.onclick=()=>search(page-1)
        list.append(prev)
      }
      let count=0
      for(let index=pages[page];index<all.length;index++){
        const t=all[index]
        if(!local(t)||q&&!label(t).toLowerCase().includes(q))continue
        if(count++===40){
          const next=tag('button',tr('Следующая страница')+'  ›')
          pages[page+1]=index
          next.onclick=()=>search(page+1)
          list.append(next)
          break
        }
        const result=tag('div','','mxResult'),button=tag('button')
        button.title=label(t)
        const art=tag('img'),info=tag('span')
        art.alt=''
        art.loading='lazy'
        art.decoding='async'
        const thumb=tag('div','','mxThumb')
        if(t.cover){
          art.onerror=()=>art.remove()
          thumb.append(art)
          rowCover(art,t.cover)
        }
        info.append(tag('strong',music.title(t)),tag('small',music.artist(t)))
        button.append(thumb,info)
        const listen=tag('button','','mxListen')
        listen.title=tr('Прослушать фрагмент')+' · 12 s · '+button.title
        listen.setAttribute('aria-label',listen.title)
        listen.innerHTML=icon('play')
        listen.onclick=()=>preview(t,listen)
        result.append(button,listen)
        button.onclick=()=>{choose(lane,t);lane.name.focus()}
        list.append(result)
      }
      if(!list.childElementCount)list.textContent=tr('Нет локальных треков по этому запросу')
      list.scrollTop=0
    }
    lane.name.setAttribute('aria-expanded','false')
    query.oninput=()=>{
      stopPreview()
      clearTimeout(lane.searchTimer)
      list.replaceChildren()
      lane.searchTimer=setTimeout(()=>{if(!disposed&&!picker.hidden)search()},100)
    }
    query.onkeydown=e=>{
      if(e.key==='Enter'){e.preventDefault();clearTimeout(lane.searchTimer);search();list.querySelector('button')?.click()}
      if(e.key==='Escape'){e.preventDefault();e.stopPropagation();closePickers();lane.name.focus()}
    }
    lane.name.onclick=()=>{
      const open=picker.hidden
      closePickers()
      if(open){lane.name.setAttribute('aria-expanded','true');picker.hidden=false;query.value='';search();query.focus()}
    }
    lane.grip.onkeydown=e=>{
      if(!['ArrowLeft','ArrowRight','ArrowDown','ArrowUp','Home'].includes(e.key)||offset.disabled)return
      e.preventDefault()
      e.stopPropagation()
      const delta=e.key==='Home'?lane.duration-lane.length:lane.length*(['ArrowLeft','ArrowDown'].includes(e.key)?-.02:.02)
      transform(snapshot(lane,true),delta)
      layout()
    }
    bar.onpointerdown=e=>{
      if(offset.disabled||e.button!==0||gesture)return
      gesture={...snapshot(lane,e.target===lane.grip),id:e.pointerId,x:e.clientX,y:e.clientY,secondsPerPx:span/scale.clientWidth}
      bar.setPointerCapture(e.pointerId)
    }
  }
  function snapshot(lane,stretch){
    const group=linked?lanes:[lane]
    return {stretch,lane,anchor:Math.min(...group.map(l=>l.start)),
      items:group.map(l=>({track:l,start:l.start,length:l.length,rate:l.rate}))}
  }
  function transform(g,delta){
    if(g.stretch){
      const base=g.items.find(i=>i.track===g.lane)
      const extent=base.start+base.length-g.anchor
      const factor=Math.max(...g.items.map(i=>i.rate/2),Math.min(...g.items.map(i=>i.rate*2),1+delta/extent))
      for(const i of g.items){
        i.track.start=g.anchor+(i.start-g.anchor)*factor
        setRate(i.track,i.rate/factor)
      }
    }else{
      // A single lane can move before the current zero. Rebase the
      // ruler only on drop, leaving the other lane still during the drag.
      const limit=Math.max(...lanes.map(l=>l.length))
      const move=Math.max(g.items.length===1?-g.anchor-limit:-g.anchor,Math.min(delta,limit))
      for(const i of g.items)i.track.start=i.start+move
    }
  }
  let gesture
  scale.onpointerdown=e=>{
    if(!gesture&&!seek.disabled&&e.button===0){
      gesture={id:e.pointerId,x:e.clientX,y:e.clientY}
      scale.setPointerCapture(e.pointerId)
    }
  }
  scale.onpointermove=e=>{
    const g=gesture
    if(!g?.lane||g.id!==e.pointerId||disposed)return
    if(!g.dragged){
      if(Math.abs(e.clientX-g.x)<(g.stretch?2:5))return
      g.dragged=true
      g.resume=playing
      if(playing)pause()
    }
    g.delta=(e.clientX-g.x)*g.secondsPerPx
    if(!g.frame)g.frame=requestAnimationFrame(()=>{
      g.frame=0
      if(gesture!==g||disposed)return
      transform(g,g.delta)
      layout(false)
    })
  }
  function finishGesture(e){
    const g=gesture
    if(!g||g.id!==e.pointerId)return
    if(g.frame){
      cancelAnimationFrame(g.frame)
      transform(g,g.delta)
    }
    gesture=null
    if(g.dragged){
      const origin=Math.min(0,...lanes.map(l=>l.start))
      for(const lane of lanes){
        lane.start-=origin
        if(g.stretch&&lane.el)setRate(lane,lane.rate)
      }
      time-=origin
      if(manual&&!centered)left-=origin
      layout()
      if(g.resume&&!document.hidden)play.click()
      return
    }
    if(e.type!=='pointerup'||g.stretch||Math.hypot(e.clientX-g.x,e.clientY-g.y)>=5)return
    const rect=scale.getBoundingClientRect()
    seek.value=left+span*(e.clientX-rect.left)/rect.width
    seek.oninput()
  }
  scale.onpointercancel=scale.onpointerup=scale.onlostpointercapture=finishGesture
  offset.oninput=()=>{
    if(!Number.isFinite(offset.valueAsNumber))return
    const [a,b]=lanes
    const shift=Math.max(Number(offset.min),Math.min(Number(offset.max),offset.valueAsNumber))
    a.start=Math.max(0,-shift)
    b.start=Math.max(0,shift)
    layout()
  }
  offset.onchange=()=>{offset.value=Number((lanes[1].start-lanes[0].start).toFixed(2))}
  balance.oninput=levels
  seek.oninput=()=>{time=seek.valueAsNumber;sync(true)}
  play.onclick=()=>{
    closePickers()
    if(playing)return pause()
    if(time>=total||(zoom||centered)&&(time<left||time>=left+span))time=left
    audio.pause()
    playing=true
    state()
    sync(true)
    if(playing)timer=setInterval(tick,30)
  }
  dialog.onkeydown=e=>{
    dialog.classList.toggle('mxTransportKey',e.code==='Space'&&!e.target.matches('input[type=search]'))
    if(e.key==='Escape'&&find('.mxPicker:not([hidden])')){
      e.preventDefault()
      closePickers()
      return
    }
    if(e.code==='Space'&&!e.target.matches('input[type=search]')){
      e.preventDefault()
      e.stopPropagation()
      if(!e.repeat)play.click()
    }
  }
  function mainStarted(){if(!audio.paused)dialog.close()}
  function hide(){if(document.hidden){stopPreview();pause()}}
  function cleanup(){
    if(disposed)return
    disposed=true
    if(gesture?.frame)cancelAnimationFrame(gesture.frame)
    gesture=null
    closePickers()
    observer.disconnect()
    pause()
    lanes.forEach(release)
    audio.removeEventListener('output-interrupted',interrupted)
    audio.removeEventListener('play',mainStarted)
    audio.removeEventListener('volumechange',levels)
    document.removeEventListener('visibilitychange',hide)
    window.removeEventListener('pagehide',cleanup)
    dialog.remove()
  }
  audio.pause()
  audio.addEventListener('output-interrupted',interrupted)
  audio.addEventListener('play',mainStarted)
  audio.addEventListener('volumechange',levels)
  document.addEventListener('visibilitychange',hide)
  window.addEventListener('pagehide',cleanup)
  // The dialog close event can be deferred until the next visible frame.
  const observer=new MutationObserver(()=>{if(!dialog.open)cleanup()})
  observer.observe(dialog,{attributes:true,attributeFilter:['open']})
  levels()
  state()
  layout()
  if(local(current))choose(lanes[0],current)
  dialog.showModal()
  if(local(current))lanes[1].name.focus()
}
