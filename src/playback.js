function bindSegment(){
  const toggle=$('abToggle'),region=$('abRegion'),option=$('enableAB'),info=$('abInfo')
  const marker=(id,time)=>{
    const el=$(id)
    el.hidden=time===null
    if(el.hidden)return
    el.max=audio.duration
    el.value=time
    el.setAttribute('aria-valuetext',clock(time/audio.playbackRate))
  }
  const loop=createSegment(audio,(a,b)=>{
    const at=time=>{
      const secs=time/audio.playbackRate
      return clock(secs)+(b!==null&&b-a<2?'.'+Math.floor(secs*10)%10:'')
    }
    option.disabled=!Number.isFinite(audio.duration)||audio.duration<.25
    if(option.disabled)option.checked=false
    $('abControls').hidden=!option.checked
    toggle.hidden=b!==null
    info.hidden=b===null
    info.textContent=b===null?'':tr('Повтор')+'  '+at(a)+' – '+at(b)
    toggle.textContent=a===null?tr('Поставить A'):'A  '+at(a)+'   ·   '+tr('Поставить B')
    toggle.title=tr(a===null?'Поставить A для повтора фрагмента':'Поставить B')
    region.hidden=a===null
    audio.loop=b===null&&$('repeat').classList.contains('active')
    $('repeat').classList.toggle('suspended',b!==null)
    if(region.hidden)return
    marker('markA',a)
    marker('markB',b)
    region.style.setProperty('--from',100*a/audio.duration+'%')
    region.style.setProperty('--to',100*(b??a)/audio.duration+'%')
  })
  toggle.onclick=()=>{
    if(!option.checked||loop.active())return
    if(!loop.mark())toast(tr(region.hidden?'Поставьте A раньше конца трека':'Поставьте B позже A'))
    else if(loop.active())trackPrefs.saveBounds(loop.points())
  }
  function disable(){
    option.checked=false
    loop.clear()
  }
  function forget(){
    if(trackPrefs.bounds())trackPrefs.saveBounds()
    disable()
  }
  function recall(position){
    if(!loop.restore(trackPrefs.bounds(),position))return false
    option.checked=true
    audio.reconcile()
    loop.redraw()
    return true
  }
  option.onchange=()=>{
    if(!option.checked)return forget()
    audio.reconcile()
    if(!recall())loop.redraw()
    $('speedMenu').hidePopover()
    toggle.focus()
  }
  $('abClear').onclick=forget
  for(const key of ['A','B'])$('mark'+key).oninput=e=>{
    loop.move(key,e.target.valueAsNumber)
    if(loop.active())trackPrefs.saveBounds(loop.points())
  }
  return {...loop,recall,clear:disable}
}

function drawTone(){
  const slider=$('toneShift'),shift=tonePrefs.value(current),local=$('toneLocal')
  const next=audio.loop||segment.active()?current:lineup.nextTrack()
  const disabled=!wavePitch.key(current)
  const fmt=n=>n>0?'+'+n:String(n)
  slider.value=shift
  slider.style.setProperty('--progress',(shift+12)/24*100+'%')
  slider.setAttribute('aria-valuetext',fmt(shift)+' '+tr('Полутоны').toLowerCase())
  $('toneValue').textContent=fmt(shift)
  local.checked=tonePrefs.local(current)
  local.disabled=slider.disabled=disabled
  $('toneDown').disabled=disabled||shift<=-12
  $('toneUp').disabled=disabled||shift>=12
  $('toneReset').disabled=disabled||shift===0
  const hint=$('toneHint')
  hint.textContent=disabled?tr('Только для локальных треков'):shift&&audio.pitchUnavailable?tr('Обработка звука недоступна'):
    tr('Общий тон')+' '+fmt(tonePrefs.base())+' · '+tr('Следующий трек')+' '+(wavePitch.key(next)?fmt(tonePrefs.value(next)):'—')
  hint.title=music.title(next)
  $('speedToggle').classList.toggle('shifted',!!shift)
}

function bindMixer(){
  const music=$('musicDial'),hits=$('hitDial'),level=$('hitVolume'),enabled=$('hits')
  function draw(input){
    const dial=input.parentNode
    dial.style.setProperty('--arc',input.value*2.7+'deg')
    dial.querySelector('output').value=input.value+'%'
    input.setAttribute('aria-valuetext',input.value+'%')
  }
  function refresh(){
    hits.value=level.value
    $('mixHits').checked=enabled.checked
    $('mixHint').hidden=!enabled.checked||!level.disabled
    draw(hits)
  }
  audio.addEventListener('volumechange',()=>{
    music.value=Math.round(audio.volume*100)
    draw(music)
  })
  music.oninput=()=>changeVolume(music.value)
  $('mixSettings').onclick=()=>{
    $('mixMenu').hidePopover()
    $('audioTab').click()
    if(!$('preferences').open)$('appearance').click()
    $('hits').focus({preventScroll:true})
    $('hits').closest('label').scrollIntoView({block:'center'})
  }
  hits.oninput=()=>{
    level.value=hits.value
    level.oninput()
    draw(hits)
  }
  $('mixHits').onchange=()=>{
    if(enabled.checked!==$('mixHits').checked)enabled.click()
    refresh()
  }
  $('mixReset').onclick=()=>{
    music.value=40
    music.oninput()
    hits.value=$('hitSync').value==='linked'?40:35
    hits.oninput()
  }
  for(const input of [music,hits]){
    const dial=input.parentNode
    function set(value){
      input.value=Math.round(value)
      input.oninput()
    }
    function move(e){
      const box=dial.getBoundingClientRect()
      const x=e.clientX-box.left-box.width/2,y=e.clientY-box.top-box.height/2
      if(Math.hypot(x,y)<box.width*.18)return
      const angle=Math.atan2(x,-y)*180/Math.PI
      if(Math.abs(angle)>135&&Math.sign(angle)!==Math.sign(input.valueAsNumber-50))return
      set(50+angle/2.7)
    }
    dial.onpointerdown=e=>{
      if(e.button!==0)return
      e.preventDefault()
      input.focus()
      dial.setPointerCapture(e.pointerId)
      move(e)
    }
    dial.onpointermove=e=>{if(dial.hasPointerCapture(e.pointerId))move(e)}
    dial.onwheel=e=>{e.preventDefault();set(input.valueAsNumber-2*Math.sign(e.deltaY))}
  }
  level.addEventListener('input',refresh)
  level.addEventListener('wave-hit-level',refresh)
  enabled.addEventListener('change',refresh)
  refresh()
  return refresh
}
function bindSoundMenus(){
  const refreshMix=bindMixer()
  $('mashOpen').onclick=async()=>{
    $('mixMenu').hidePopover()
    if(typeof openMashup==='undefined'){
      const script=document.createElement('script')
      script.src='mashup.js'
      script.onload=()=>{script.remove();openMashup()}
      script.onerror=()=>{script.remove();toast(tr('Ошибка загрузки'))}
      document.head.append(script)
    }else openMashup()
  }
  function anchor(menu,button){
    const position=()=>{
      if(!menu.matches(':popover-open'))return
      const box=button.getBoundingClientRect()
      if(!box.width)return menu.hidePopover()
      const x=menu.id==='speedMenu'?$('mods').getBoundingClientRect().left:
        menu.id==='mixMenu'?box.left-16:box.right-menu.offsetWidth
      menu.style.left=Math.max(10,Math.min(innerWidth-menu.offsetWidth-10,x))+'px'
      menu.style.top=Math.max(10,box.top-menu.offsetHeight-9)+'px'
    }
    menu.ontoggle=()=>{
      if(menu.matches(':popover-open')){
        position()
        if(menu.id==='outputMenu')outputs.refresh()
        if(menu.id==='speedMenu'){drawTone();drawTrackChoice()}
        if(menu.id==='mixMenu')refreshMix()
      }else if(menu.id==='outputMenu')outputs.cancelTest()
    }
    new ResizeObserver(position).observe(menu)
    window.addEventListener('resize',position)
  }
  anchor($('outputMenu'),$('outputToggle'))
  anchor($('mixMenu'),$('mixToggle'))
  anchor($('speedMenu'),$('speedToggle'))
  $('outputRefresh').onclick=()=>outputs.refresh()
  $('testOutput').onclick=()=>outputs.test()
  const input=$('rateNumber')
  const custom=value=>{
    if(roomSession?.following())return roomSession.requestRate(playbackRate(value),$('keepPitch').checked)
    speeds.custom=playbackRate(value)
    setSpeed('custom',undefined,$('keepPitch').checked)
  }
  input.onfocus=()=>input.select()
  input.onchange=()=>{
    if(/^\d+(?:[.,]\d+)?$/.test(input.value.trim()))custom(input.value)
    else input.value=audio.playbackRate
  }
  input.onkeydown=e=>{
    if(e.key==='Enter')input.blur()
    if(e.key==='Escape')input.value=audio.playbackRate
  }
  $('rateSlider').oninput=e=>custom(e.target.value/100)
  $('keepPitch').onchange=()=>custom(roomSession?.following()?input.value:audio.playbackRate)
  $('rememberMod').onchange=e=>{
    if(roomSession?.following()||!trackPrefs.available())return drawTrackChoice()
    roomSession?.clearRate()
    applySpeed(trackPrefs.remember(e.target.checked,speed,speeds[speed],audio.preservesPitch))
  }
  function tone(n){
    tonePrefs.edit(current,$('toneLocal').checked,n)
    audio.refreshPitch()
    drawTone()
    publishLocal()
  }
  $('toneShift').oninput=e=>tone(e.target.valueAsNumber)
  $('toneUp').onclick=()=>tone(tonePrefs.value(current)+1)
  $('toneDown').onclick=()=>tone(tonePrefs.value(current)-1)
  $('toneReset').onclick=()=>tone(0)
  $('toneLocal').onchange=e=>tone(e.target.checked?tonePrefs.value(current):tonePrefs.base())
}

function drawRate(id,rate){
  $('rateNumber').value=rate
  const slider=$('rateSlider')
  slider.value=Math.round(rate*100)
  slider.style.setProperty('--progress',(slider.value-25)/175*100+'%')
  slider.setAttribute('aria-valuetext',rate+'×')
  $('keepPitch').checked=audio.preservesPitch
  $('speedToggle').classList.toggle('active',id==='custom')
  drawTrackChoice()
}
function drawTrackChoice(){
  const personal=$('rememberMod')
  personal.disabled=!trackPrefs.available()||!!roomSession?.following()
  personal.checked=!personal.disabled&&trackPrefs.local()
  $('abHint').hidden=personal.disabled
}

function outputRenderer(){
  let bus,lastList
  return state=>{
    const {choices,system,selected,busy,blocked,supported,warning}=state
    const signature=[busy,blocked,selected].join()
    if(bus!==signature){
      bus=signature
      nightcore.sync()
      hitPlayer.sync()
    }
    const list=$('outputs')
    const key=JSON.stringify([language(),choices,system,selected,supported])
    if(lastList!==key){
      lastList=key
      list.replaceChildren()
      function item(id,name,detail){
        const row=tag('button'),label=tag('span',name)
        if(detail)label.append(tag('small',detail))
        row.append(label)
        row.title=name
        row.setAttribute('aria-pressed',String(selected===id))
        if(selected===id)row.insertAdjacentHTML('beforeend',icon('check'))
        row.onclick=()=>outputs.select(id)
        list.append(row)
      }
      item('',tr('Как в системе'),system)
      if(supported)for(const d of choices)item(d.id,d.label)
    }
    for(const row of list.children)row.disabled=busy
    $('outputRefresh').disabled=busy
    $('outputToggle').classList.toggle('active',!!selected||blocked)
    $('outputWarning').hidden=!warning
    $('outputWarning').textContent=tr(warning)
    $('testOutput').disabled=blocked||busy||audio.muted||!audio.volume
    $('outputHint').textContent=tr(supported&&choices.length?
      'Сначала подключите наушники или колонку по Bluetooth в настройках системы.':
      'Выберите выход в настройках звука системы')
  }
}

if(typeof module!=='undefined')module.exports=require('./decks.js')
