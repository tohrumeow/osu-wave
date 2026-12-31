(()=>{
  const names={play:'Играть / пауза',prev:'Предыдущий',next:'Следующий',ht:'HT · Half Time',
    nm:'1×',dt:'DT · Double Time',nc:'NC · Nightcore',mini:'Мини-плеер',bar:'Капсула на панели задач',full:'Библиотека'}
  let bindings={...shortcuts.defaults,...JSON.parse(localStorage.keys||'{}')}
  let openStudioCapsule,openSettingsCapsule
  if(!['win32','linux'].includes(player.platform)){
    $('studioBar').hidden=true
    delete names.bar
    $('bar').hidden=$('barFromMini').hidden=$('taskbarRow').hidden=$('capsuleTab').hidden=true
  }else{
    let display=capsuleView.read()
    try{display=capsuleView.read(JSON.parse(localStorage.capsuleDisplay))}catch{}
    const dialog=$('capsuleOptions'),slider=$('capsulePosition'),rail=$('capsuleRail')
    $('panelPlacementRow').hidden=player.platform!=='win32'&&!(player.platform==='linux'&&!player.plasma)
    $('panelPlacement').onchange=()=>change({panel:$('panelPlacement').value})
    const sizes=$('capsuleSizes').querySelectorAll('button')
    const finishes=$('capsuleFinishes').querySelectorAll('button')
    function publishCapsule(){
      player.capsuleDisplay(display.finish==='auto'?{...display,finish:document.documentElement.dataset.look||'Desktop'}:display)
    }
    const themes=$('capsuleThemes').querySelectorAll('button')
    const alignment=$('capsuleAlign').querySelectorAll('button')
    const partButtons=$('capsuleParts').querySelectorAll('[data-part] button')
    for(const b of partButtons)b.onclick=()=>change({parts:{...display.parts,[b.parentNode.dataset.part]:b.value}})
    $('capsulePreset').onclick=()=>change({parts:display.parts?.frame?{frame:display.parts.frame}:null})
    function renderCapsule(){
      $('panelPlacement').value=display.panel||'auto'
      if(player.plasma){
        $('capsuleAlign').parentElement.hidden=slider.hidden=true
        slider.nextElementSibling.textContent=tr(player.gnome?'Включите расширение osu!wave в GNOME Extensions. После первой установки может потребоваться повторный вход в систему.':'Капсула появится автоматически. Переместить её можно в режиме редактирования панели KDE.')
      }
      capsuleView.draw(player.plasma?{...display,position:50}:display,true)
      const parts=capsuleView.parts(display)
      for(const b of partButtons)b.setAttribute('aria-pressed',String(parts[b.parentNode.dataset.part]===b.value))
      $('capsulePreset').disabled=!Object.keys(display.parts||{}).some(key=>key!=='frame')
      refreshSignal()
      for(const b of finishes)b.setAttribute('aria-pressed',String(b.dataset.finish===(display.finish||'')))
      for(const b of sizes)b.setAttribute('aria-pressed',String(b.dataset.size===display.size))
      for(const b of themes)b.setAttribute('aria-pressed',String(b.dataset.theme===display.theme))
      for(const b of alignment)b.setAttribute('aria-pressed',String(b.dataset.align===display.align))
      slider.value=display.position
      slider.style.setProperty('--progress',display.position+'%')
      slider.setAttribute('aria-valuetext',display.position===0?tr('Слева'):display.position===100?tr('Справа'):display.position+'%')
      $('capsuleTint').hidden=display.theme!=='custom'
      $('capsuleColor').value=display.color
      $('capsuleThemes').style.setProperty('--capsule-color',display.color)
    }
    function change(next){
      display=capsuleView.read({...display,...next})
      localStorage.capsuleDisplay=JSON.stringify(display)
      publishCapsule()
      renderCapsule()
    }
    for(const button of sizes)button.onclick=()=>change({size:button.dataset.size})
    for(const button of themes)button.onclick=()=>change({theme:button.dataset.theme,finish:null})
    for(const button of alignment)button.onclick=()=>{
      change({align:button.dataset.align})
      if(display.align==='free')slider.focus()
    }
    slider.oninput=()=>change({position:slider.valueAsNumber,align:'free'})
    $('capsuleColor').oninput=()=>change({color:$('capsuleColor').value,finish:null})
    $('capsuleReset').onclick=()=>change({...capsuleView.read(),parts:null,finish:null,panel:null})
    $('capsuleDone').onclick=()=>$('capsuleControls').closest('dialog').close()
    // Share one live preview, including its drag handler, across all three views.
    let drawn=false,sampleUrl,sampleGlow
    function showCapsule(panel){
      const controls=$('capsuleControls')
      if(controls.parentNode!==panel)panel.append(controls)
      if(!drawn){renderCapsule();drawn=true}
      if(panel===dialog&&!dialog.open)dialog.showModal()
      // The resize observer synchronizes the sample when the rail appears.
      if(previewVisible)syncSample()
    }
    function sampleArt(src){
      if(src===sampleUrl)return
      sampleGlow?.remove()
      sampleGlow=null
      for(const img of [$('barGlow'),$('barCover')]){
        if(sampleUrl)rowCover.detach(img,sampleUrl)
        img.removeAttribute('src')
        if(src)rowCover(img,src)
      }
      sampleUrl=src
    }
    // Bake the small halo once per visible cover. Live CSS blur in this
    // clipped preview otherwise compiles several GPU passes on first paint.
    const glow=$('barGlow')
    glow.addEventListener('load',()=>{
      if(!previewVisible||!sampleUrl||!glow.naturalWidth)return
      const canvas=document.createElement('canvas')
      canvas.width=112
      canvas.height=86
      const ctx=canvas.getContext('2d',{willReadFrequently:true})
      if(!ctx)return
      const side=Math.min(glow.naturalWidth,glow.naturalHeight)
      ctx.filter='blur(11px)'
      ctx.drawImage(glow,(glow.naturalWidth-side)/2,(glow.naturalHeight-side)/2,side,side,0,0,86,86)
      canvas.className='sampleGlow'
      sampleGlow?.remove()
      sampleGlow=canvas
      glow.after(canvas)
    })
    function syncSample(){
      capsuleView.track(current?music.title(current):'osu!wave',current?music.artist(current):'osu!')
      rail.classList.toggle('playing',!audio.paused)
      $('barPlay').innerHTML=icon(audio.paused?'play':'pause')
      sampleArt(current?.cover||'../mobile/android/res/drawable-nodpi/jacket0.png')
    }
    window.addEventListener('capsule-track',()=>{if(previewVisible)syncSample()})
    $('capsuleOpen').onclick=()=>showCapsule(dialog)
    openSettingsCapsule=()=>showCapsule($('capsulePane'))
    openStudioCapsule=()=>showCapsule($('studioCapsule'))
    if(!player.plasma)capsuleView.drag(rail,()=>({travel:rail.clientWidth-$('pill').offsetWidth,position:display.position}),
      position=>change({position,align:'free'}))
    // Sample the music bus only while a visible face needs a live spectrum.
    let hostVisible=false,previewVisible=false,meter,timer,previewStart
    function sendSignal(){
      const progress=!audio.ended&&audio.duration>0?Math.max(0,Math.min(1,audio.currentTime/audio.duration)):0
      const bins=meter?.read()
      // Remote previews bypass Web Audio. Indicate playback without routing them through a silent analyser.
      const levels=bins?capsuleView.bands(bins):!audio.paused&&!surface.saving()&&capsuleView.needsMeter(display)
        ?surface.clipLevels(19,255)??Array.from({length:19},(_,i)=>Math.round(140+95*Math.sin(i*1.6+audio.currentTime*6))):null
      if(previewVisible)capsuleView.signal(progress,levels)
      if(hostVisible)player.capsuleSignal(progress,levels)
    }
    function refreshSignal(){
      const active=previewVisible||hostVisible
      const wantMeter=(hostVisible||previewVisible&&!previewStart)&&capsuleView.needsMeter(display)&&!audio.paused&&!surface.saving()
      if(wantMeter&&meter){sendSignal();return}
      clearInterval(timer)
      timer=null
      meter?.close()
      meter=null
      if(!active)return
      if(wantMeter){
        try{meter=audio.spectrum()}catch{}
        timer=setInterval(sendSignal,capsuleView.sampleMs)
      }
      sendSignal()
    }
    function updatePreview(){
      // The sample moves between dialogs. A closed owner cannot be visible
      // and asking for its width during the initial Linux layout is costly.
      const closed=player.platform==='linux'&&(player.softwareDisplay||surface.mode()!=='standard')&&rail.closest('dialog:not([open])')
      const visible=!closed&&rail.offsetWidth>0&&!surface.hidden()
      if(visible!==previewVisible){
        previewVisible=visible
        if(!visible)sampleArt(null)
        clearTimeout(previewStart)
        // Avoid creating a Web Audio graph for a tab skipped within one
        // spectrum sample. The actual taskbar capsule always starts at once.
        previewStart=visible&&!hostVisible&&!meter&&capsuleView.needsMeter(display)&&!surface.saving()?
          setTimeout(()=>{previewStart=null;refreshSignal()},80):null
      }
      if(previewVisible)syncSample()
      refreshSignal()
    }
    new ResizeObserver(updatePreview).observe(rail)
    window.addEventListener('wave-visibility',updatePreview)
    window.addEventListener('capsule-visible',e=>{hostVisible=e.detail;refreshSignal()})
    window.addEventListener('wave-appearance',refreshSignal)
    for(const name of ['playing','pause','ended','emptied'])audio.addEventListener(name,refreshSignal)
    for(const name of ['timeupdate','seeked','durationchange'])audio.addEventListener(name,()=>{
      if((previewVisible||hostVisible)&&(display.parts?.wave==='progress'||(!timer&&capsuleView.needsMeter(display)&&!audio.paused&&!surface.saving())))sendSignal()
    })
    for(const button of finishes)button.onclick=()=>change({finish:button.dataset.finish})
    window.addEventListener('wave-look',()=>{
      if(display.finish==='auto'){publishCapsule();renderCapsule()}
    })
    publishCapsule()
  }
  const studioTabs=['studioPlayer','studioMini','studioBar','studioCommunity']
  let widgets
  if(!player.widgetCatalog)$('studioCommunity').hidden=true
  function studioTab(id){
    for(const key of studioTabs){
      const b=$(key),selected=key===id
      b.classList.toggle('active',selected)
      b.setAttribute('aria-pressed',String(selected))
      $(b.getAttribute('aria-controls')).hidden=!selected
    }
    if(id==='studioBar')openStudioCapsule?.()
    if(id==='studioCommunity'){
      widgets??=createWidgetBrowser()
      widgets.open()
    }else widgets?.close()
  }
  for(const key of studioTabs)$(key).onclick=()=>studioTab(key)
  $('studio').addEventListener('close',()=>studioTab('studioPlayer'))
  studioTab('studioPlayer')
  let editing=null,failed=[],revision=0
  $('lang').value=language()
  $('global').checked=localStorage.global!=='false'
  let held='',typing=false,requested={}
  $('globalTyping').checked=localStorage.globalTyping==='true'
  $('mediaKeys').checked=localStorage.mediaKeys!=='false'
  const testing=()=>$('mediaHelp').open&&$('preferences').open&&!$('keyPane').hidden
  const reserved=combo=>$('mediaKeys').checked&&shortcuts.systemKey(combo)
  const conflict=(combo,id)=>reserved(combo)&&shortcuts.conflict(combo,id)
  const hint='Нажмите кнопку и любую клавишу. Повторный клик отменяет ввод. × снимает назначение.'
  function eligible(combo){
    return !reserved(combo)&&shortcuts.valid(combo)&&(!shortcuts.typing(combo)||$('globalTyping').checked)
  }
  function draw(){
    $('keyList').replaceChildren()
    $('typingRow').hidden=!$('global').checked||!Object.values(bindings).some(shortcuts.typing)
    $('typingWarning').hidden=$('typingRow').hidden||!$('globalTyping').checked
    $('reservedWarning').hidden=!Object.keys(names).some(id=>conflict(bindings[id],id))
    $('keyHint').textContent=tr(editing?'Нажмите сочетание':failed.length?'Клавиши уже заняты':hint)
    for(const [id,title] of Object.entries(names)){
      const row=tag('div'),button=tag('button',editing===id?'…':shortcuts.format(bindings[id]))
      button.dataset.key=id
      button.classList.toggle('recording',editing===id)
      button.classList.toggle('failed',failed.includes(id))
      button.title=tr(failed.includes(id)?'Клавиши уже заняты':'Нажмите сочетание')
      button.onclick=()=>{
        $('mediaHelp').open=false
        editing=editing===id?null:id
        apply()
      }
      const clear=tag('button','×','clearKey')
      clear.title=tr('Снять назначение')+' · '+tr(title)
      clear.setAttribute('aria-label',clear.title)
      clear.disabled=!bindings[id]
      clear.onclick=()=>{bindings[id]='';editing=null;apply()}
      const label=tag('span',tr(title))
      if(conflict(bindings[id],id)){
        label.append(tag('small',tr('Отключено')))
      }else if(bindings[id]&&!reserved(bindings[id])&&$('global').checked&&(!eligible(bindings[id])||failed.includes(id))){
        label.append(tag('small',tr('В плеере')))
      }
      row.append(label,button,clear)
      $('keyList').append(row)
    }
  }
  async function apply(change){
    const token=++revision
    $('miniPass').disabled=true
    held=''
    localStorage.globalTyping=$('globalTyping').checked
    if(!change)localStorage.keys=JSON.stringify(bindings)
    localStorage.global=$('global').checked
    draw()
    requested=$('global').checked&&!editing&&!typing&&!testing()?
      Object.fromEntries(Object.entries(bindings).filter(([id,key])=>names[id]&&eligible(key))):{}
    const result=await player.setup(language(),requested).catch(()=>Object.keys(requested))
    if(token===revision){
      if(change&&result.includes(change.id)){
        bindings[change.id]=change.previous
        const restore=apply()
        const restoring=revision
        await restore
        if(restoring===revision)$('keyHint').textContent=tr('Сочетание занято. Прежняя настройка сохранена.')
        return
      }
      if(change)localStorage.keys=JSON.stringify(bindings)
      failed=result
      draw()
      drawRecovery()
      if(failed.length&&!$('preferences').open)toast(tr('Клавиши уже заняты')+' · '+failed.map(id=>bindings[id]).join(', '))
    }
  }
  $('lang').onchange=()=>{
    editing=null
    localStorage.lang=$('lang').value
    setLanguage(localStorage.lang)
    drawAudio()
    segment.redraw()
    drawDiscord()
    scrobbler.draw()
    drawUpdate()
    drawSound()
    account.updateMenu()
    themes.translate()
    updateMini()
    tournaments.options()
    sortLibrary()
    caption()
    render(true)
    guide.sync()
    queuePanel.draw()
    apply()
  }
  const initial={pinned:false,fullscreen:false,auto:true,delay:1.6,text:true,position:'bottom-center',opacity:80,width:420,alpha:100}
  let mini={...initial}
  try{Object.assign(mini,JSON.parse(localStorage.miniDisplay||'{}'))}catch{}
  for(const key of ['width','alpha','delay','opacity']){
    const input=$('mini'+key[0].toUpperCase()+key.slice(1))
    input.value=Number.isFinite(mini[key])?mini[key]:initial[key]
    mini[key]=input.valueAsNumber
  }
  function drawRecovery(){
    const key=requested.full
    const safe=!!key&&!failed.includes('full')&&!shortcuts.systemKey(key)
    $('miniPass').disabled=!safe
    $('miniKeys').hidden=safe
    $('miniRecovery').textContent=safe?
      tr('Чтобы вернуть управление, нажмите {key} или выберите «Вернуть управление» в меню значка плеера.').replace('{key}',shortcuts.format(key)):
      tr('Для выхода нужна доступная глобальная клавиша «Библиотека».')
  }
  player.miniSupport().then(support=>{
    if(player.platform==='linux'){
      $('panelPlacementRow').hidden=!support.position||player.plasma
      if(support.compat&&!support.forced&&!$('linuxCompat')){
        const label=document.createElement('label'),input=document.createElement('input')
        input.type='checkbox'
        input.id='linuxCompat'
        input.checked=support.preferred
        label.append(tr('Режим XWayland для управления окнами (после перезапуска)'),input)
        input.onchange=async()=>{
          input.disabled=true
          try{if(!await player.linuxDesktop('compat',input.checked))input.checked=!input.checked}
          catch{input.checked=!input.checked}
          finally{input.disabled=false}
        }
        $('miniCompositor').after(label)
      }
      if(support.gnome&&!$('gnomeSetup')){
        const button=document.createElement('button')
        button.id='gnomeSetup'
        button.textContent=tr('Установить расширение панели GNOME')
        button.onclick=async()=>{
          button.disabled=true
          const result=await player.linuxDesktop('panel').catch(()=>false)
          button.textContent=tr(result==='enabled'?'Расширение включено':result==='installed'?'Включите osu!wave в GNOME Extensions':'Не удалось установить расширение')
          button.disabled=result==='enabled'
        }
        $('panelPlacementRow').before(button)
      }
    }
    $('miniFullscreen').closest('label').hidden=!support.fullscreen
    $('miniAlpha').closest('label').hidden=!support.alpha
    $('miniClickDetails').hidden=!support.pass
    $('miniResetPosition').hidden=$('miniPin').hidden=$('miniPinned').closest('label').hidden=!support.position
    $('miniCompositor').hidden=support.position
    if(!support.position||player.platform==='linux'){
      document.addEventListener('pointerenter',()=>player.miniInside(true))
      document.addEventListener('pointerleave',()=>player.miniInside(false))
    }
  })
  function updateMini(action){
    $('miniFullscreen').checked=mini.fullscreen===true
    $('miniPinned').checked=mini.pinned
    $('miniPin').setAttribute('aria-pressed',String(mini.pinned))
    $('miniAuto').checked=mini.auto
    $('miniText').checked=mini.text
    $('miniDelay').value=mini.delay
    $('miniOpacity').value=mini.opacity
    $('miniPosition').value=mini.position
    for(const key of ['width','alpha']){
      const input=$('mini'+key[0].toUpperCase()+key.slice(1))
      input.value=mini[key]
      input.style.setProperty('--progress',100*(mini[key]-input.min)/(input.max-input.min)+'%')
    }
    $('widthValue').textContent=mini.width+' px'
    $('alphaValue').textContent=mini.alpha+'%'
    $('miniSample').style.width=100*mini.width/588+'%'
    $('miniSample').style.opacity=mini.alpha/100
    $('miniDelay').disabled=!mini.auto
    $('miniText').disabled=!mini.auto
    $('miniOpacity').disabled=$('miniPosition').disabled=!mini.auto||!mini.text
    $('delayValue').textContent=new Intl.NumberFormat(language(),{style:'unit',unit:'second',unitDisplay:'short',maximumFractionDigits:1}).format(mini.delay)
    $('opacityValue').textContent=mini.opacity+'%'
    $('miniDelay').style.setProperty('--progress',mini.delay*10+'%')
    $('miniOpacity').style.setProperty('--progress',mini.opacity+'%')
    document.documentElement.style.setProperty('--mini-opacity',mini.auto&&mini.text?mini.opacity/100:0)
    document.documentElement.dataset.caption=mini.position
    player.miniDelay(mini.auto?Math.round(mini.delay*1000):-1,mini.pinned,mini.width,mini.alpha,action,mini.fullscreen===true)
    localStorage.miniDisplay=JSON.stringify(mini)
  }
  for(const field of Object.keys(initial)){
    const input=$('mini'+field[0].toUpperCase()+field.slice(1))
    input.oninput=()=>{
      mini[field]=input.type==='checkbox'?input.checked:input.type==='range'?input.valueAsNumber:input.value
      updateMini()
    }
  }
  $('miniDefaults').onclick=()=>{mini={...initial};updateMini('reset')}
  let resetNotice
  $('miniResetPosition').onclick=()=>{
    updateMini('reset')
    clearTimeout(resetNotice)
    $('miniResetPosition').textContent=tr('Положение сброшено')
    resetNotice=setTimeout(()=>$('miniResetPosition').textContent=tr('Сбросить положение'),1500)
  }
  $('miniClickDetails').ontoggle=()=>{
    if($('miniClickDetails').open)$('miniClickDetails').scrollIntoView({block:'nearest'})
  }
  $('miniOpen').onclick=()=>{$('preferences').close();player.window('mini')}
  $('miniKeys').onclick=()=>{$('keyTab').click();$('global').focus()}
  $('miniPass').onclick=async()=>{
    const key=requested.full
    $('miniPass').disabled=true
    const opened=await player.miniPass(key).catch(()=>false)
    if(opened)$('preferences').close()
    else $('miniRecovery').textContent=tr('Не удалось включить сквозные клики. Проверьте сочетание для библиотеки.')
    if(!opened)$('miniKeys').hidden=false
    else drawRecovery()
  }
  for(const grip of document.querySelectorAll('.miniGrip')){
    let start,frame
    grip.onpointerdown=e=>{
      if(e.button!==0||!e.isPrimary)return
      e.preventDefault()
      grip.setPointerCapture(e.pointerId)
      start={x:e.screenX,w:window.innerWidth}
    }
    grip.onlostpointercapture=()=>{start=null}
    grip.onpointermove=e=>{
      if(!start||!grip.hasPointerCapture(e.pointerId))return
      const sign=grip.dataset.edge==='right'?1:-1
      const w=Math.round(start.w+(e.screenX-start.x)*sign)
      const next=Math.max(360,Math.min(w,588))
      if(next===mini.width)return
      mini.width=next
      frame??=requestAnimationFrame(()=>{
        frame=null
        updateMini(grip.dataset.edge)
      })
    }
  }
  $('miniPin').onclick=()=>{mini.pinned=!mini.pinned;updateMini()}
  updateMini()
  const bands=sound.frequencies.map((hz,i)=>{
    const column=tag('div'),input=tag('input'),value=tag('output')
    input.type='range'
    input.id='band'+i
    input.min=-9
    input.max=9
    input.setAttribute('aria-label',hz+' Hz')
    input.setAttribute('aria-orientation','vertical')
    value.htmlFor.add(input.id)
    column.append(value,input,tag('span',hz>=1000?hz/1000+'k':hz))
    $('bands').append(column)
    input.oninput=()=>{
      const custom=bands.map(b=>b.input.valueAsNumber)
      changeAudio({custom,preset:'custom'})
    }
    return {input,value}
  })
  function drawAudio(){
    const {fade,normalize,eq,custom,preset}=audio.prefs
    const seconds=new Intl.NumberFormat(language(),{style:'unit',unit:'second',unitDisplay:'short',maximumFractionDigits:1})
    $('manualFade').checked=audio.prefs.manualFade
    $('fadeTime').value=fade
    paint($('fadeTime'))
    $('fadeValue').textContent=fade?seconds.format(fade):tr('Выкл.')
    $('fadeTime').setAttribute('aria-valuetext',$('fadeValue').textContent)
    $('fadeMax').textContent=seconds.format(12)
    $('normalize').checked=normalize
    $('eqEnabled').checked=eq
    $('equalizer').hidden=!eq
    $('eqPreset').value=preset
    const values=sound.presets[preset]||custom
    bands.forEach(({input,value},i)=>{
      const db=values[i]
      input.value=db
      value.textContent=(db>0?'+':'')+db
      input.setAttribute('aria-valuetext',db+' dB')
      input.title=sound.frequencies[i]+' Hz · '+value.textContent+' dB'
      input.style.setProperty('--pos',(db+9)/18*100+'%')
    })
  }
  function changeAudio(update){
    audio.configure(update)
    drawAudio()
  }
  $('manualFade').onchange=()=>changeAudio({manualFade:$('manualFade').checked})
  $('fadeTime').oninput=()=>changeAudio({fade:$('fadeTime').valueAsNumber})
  $('normalize').onchange=()=>changeAudio({normalize:$('normalize').checked})
  $('eqEnabled').onchange=()=>changeAudio({eq:$('eqEnabled').checked})
  $('eqPreset').onchange=()=>changeAudio({preset:$('eqPreset').value})
  $('eqReset').onclick=()=>changeAudio({preset:'flat',custom:sound.presets.flat})
  drawAudio()
  const panes=['look','player','audio','mini','capsule','key','update']
  const prefs=$('preferences'),query=$('settingQuery'),matches=$('settingMatches')
  // Keep the actual deck interactive. Child dialogs still use the modal layer.
  function showPreferences(){
    if(prefs.open)return
    $('appearance').setAttribute('aria-expanded','true')
    for(const panel of document.querySelectorAll('main>section'))panel.inert=true
    prefs.show()
  }
  $('appearance').onclick=()=>prefs.open?prefs.close():showPreferences()
  window.addEventListener('keydown',e=>{
    if(e.key!=='Escape'||e.defaultPrevented||!prefs.open||e.isComposing||
       document.querySelector(':modal,:popover-open'))return
    e.preventDefault()
    prefs.close()
  })
  const help=$('playerHelp')
  $('helpOpen').onclick=()=>help.showModal()
  $('discordHelp').onclick=()=>{
    const instructions=$('discordInstructions')
    for(const entry of help.querySelectorAll('details'))entry.open=entry===instructions
    help.showModal()
    instructions.querySelector('summary').focus()
    instructions.scrollIntoView({block:'nearest'})
  }
  $('guideReplay').onclick=()=>{help.close();prefs.close();guide.start()}
  $('helpLibrary').onclick=()=>{help.close();$('librarySettings').click()}
  $('helpDiscord').onclick=()=>{help.close();reveal('look','discord')}
  $('helpUpdates').onclick=()=>{help.close();reveal('update','autoUpdates')}
  $('helpPrivacy').onclick=()=>$('privacy').showModal()
  let highlighted,flashTimer
  function clearSearch(){
    query.value=''
    matches.hidden=true
    matches.replaceChildren()
    prefs.style.removeProperty('height')
    highlighted?.classList.remove('settingFound')
    highlighted=null
    clearTimeout(flashTimer)
  }
  let activePane='look'
  function tab(name){
    // Reset scroll before mutating the document. Doing it after mounting
    // the capsule forces a layout of both the outgoing and incoming panes.
    if(prefs.open)prefs.scrollTop=0
    if(query.value||!matches.hidden||highlighted)clearSearch()
    if(name!==activePane){
      if(activePane==='key')$('mediaHelp').open=false
      if(activePane==='mini')$('miniClickDetails').open=false
      $(activePane+'Tab').classList.remove('active')
      $(activePane+'Pane').hidden=true
      $(name+'Tab').classList.add('active')
      $(name+'Pane').hidden=false
      if(name==='player')surface.markerMenu()
      activePane=name
    }
    if(name==='capsule')openSettingsCapsule?.()
    if(editing){editing=null;apply()}
    if(name==='update'&&release?.tag)markHistoryRead([release.tag])
  }
  for(const name of panes)$(name+'Tab').onclick=()=>tab(name)
  prefs.onbeforetoggle=event=>{
    if(event.newState!=='closed')return
    tab('look')
    $('appearance').setAttribute('aria-expanded','false')
    for(const panel of document.querySelectorAll('main>section'))panel.inert=false
  }
  $('miniSettings').onclick=()=>{
    if(innerWidth<=600)player.window('full')
    tab('mini')
    showPreferences()
  }
  // Use the same names as the visible controls, and accept searches in all
  // three languages even when the interface uses a different one.
  async function manageApi(action,data){
    $('apiIssue').disabled=true
    $('apiNotice').textContent=''
    try{
      const grants=await player.localApi(action,data)
      $('apiGrants').replaceChildren(...grants.map(grant=>{
        const row=document.createElement('div'),button=document.createElement('button')
        row.textContent=grant.name+' · '+tr(grant.control?'Чтение и управление':'Только чтение')
        button.type='button'
        button.textContent=tr('Отозвать ключ')
        button.onclick=()=>manageApi('revoke',grant.id)
        row.append(button)
        return row
      }))
      if(action==='issue'){
        $('apiName').value=''
        $('apiControl').checked=false
        $('apiNotice').textContent=tr('Ключ скопирован')
      }
    }catch{$('apiNotice').textContent=tr('Не удалось обновить доступ')}
    finally{$('apiIssue').disabled=false}
  }
  $('localApi').ontoggle=()=>{if($('localApi').open)manageApi('list')}
  $('apiIssue').onclick=()=>{
    const name=$('apiName').value.trim()
    if(!name)return $('apiName').focus()
    manageApi('issue',{name,control:$('apiControl').checked})
  }
  const siteLocale=()=>['ru','ja'].includes(language())?language():'en'
  $('supportAuthor').onclick=()=>player.window('support-'+siteLocale())
  $('widgetCatalog').onclick=()=>player.window('extensions-'+siteLocale())
  $('widgetManage').onclick=()=>{
    $('widgetPage').close()
    $('localApi').open=true
    reveal('look','localApi')
  }
  // Grants describe access, not connection status. Never issue keys or
  // start the local server when opening the directory.
  let widgetRequest=0
  $('widgetOpen').onclick=async()=>{
    const page=$('widgetPage'),list=$('widgetAccess'),id=++widgetRequest
    list.replaceChildren()
    page.showModal()
    try{
      const grants=await player.localApi('list')
      if(!page.open||id!==widgetRequest)return
      if(!grants.length)list.textContent=tr('Ключи пока не выданы.')
      for(const grant of grants){
        const row=tag('div')
        row.append(tag('b',grant.name),tag('span',tr(grant.control?'Чтение и управление':'Только чтение')))
        list.append(row)
      }
    }catch{if(id===widgetRequest)list.textContent=tr('Не удалось обновить доступ')}
  }
  function createWidgetBrowser(){
    const sections=$('widgetSections'),page=$('widgetPageView'),heading=$('widgetHeading')
    const choices=$('widgetChoices'),listing=$('widgetListing'),details=$('widgetDetails')
    const back=$('widgetBack'),reload=$('widgetReload'),more=$('moreWidgets')
    const download=$('widgetDownload'),permissions=$('widgetPermissions'),notice=$('widgetNotice')
    const media=$('widgetMedia'),preview=$('widgetPreview'),pages=$('widgetPages'),versions=$('widgetVersions')
    const filters=$('widgetPlatforms')
    const native=player.platform==='linux'?'Linux':'Windows'
    const animated=url=>/\.gif\?/i.test(url)
    let revision=0,section=null,selected=null,items=[],entries=[],platform=native,offline=false
    const status=text=>{notice.textContent=tr(text);notice.hidden=!text}
    const version=(entry,os)=>entry.versions?.[os]||entry.tag
    function clearMedia(){
      preview.replaceChildren()
      pages.replaceChildren()
      versions.replaceChildren()
    }
    function showImage(entry,index){
      const url=entry.images[index]
      preview.replaceChildren()
      for(const b of pages.children)b.setAttribute('aria-pressed',String(+b.dataset.index===index))
      const img=tag('img')
      img.alt=entry.name
      img.referrerPolicy='no-referrer'
      img.decoding='async'
      img.onerror=()=>{if(img.parentNode===preview)preview.textContent=tr('Предпросмотр недоступен')}
      if(animated(url)){
        const play=tag('button',tr('Показать GIF'))
        play.insertAdjacentHTML('afterbegin',icon('play'))
        play.onclick=()=>{
          if(img.parentNode)return showImage(entry,index)
          img.src=url
          preview.prepend(img)
          play.textContent=tr('Скрыть GIF')
        }
        preview.append(play)
      }else{
        img.src=url
        preview.append(img)
      }
    }
    function showVersion(entry,os){
      selected={id:entry.id,platform:os,tag:version(entry,os)}
      for(const b of versions.children)b.setAttribute('aria-pressed',String(b.dataset.os===os))
      permissions.hidden=entry.access==='none'||native!==os
      download.disabled=false
      status('')
    }
    function select(entry){
      revision++
      listing.hidden=reload.hidden=true
      details.hidden=false
      heading.textContent=entry.name
      $('widgetBy').textContent=entry.repository
      $('widgetRights').textContent=tr({none:'Без доступа к плееру',read:'Только чтение',control:'Чтение и управление'}[entry.access])
      $('widgetSummary').textContent=entry.description
      for(const os of entry.platforms){
        const b=tag('button',os+' · '+version(entry,os))
        b.dataset.os=os
        b.onclick=()=>showVersion(entry,os)
        versions.append(b)
      }
      showVersion(entry,platform)
      media.hidden=!entry.images.length
      if(entry.images.length>1)entry.images.forEach((url,i)=>{
        const b=tag('button',animated(url)?(i+1)+' · GIF':i+1)
        b.dataset.index=i
        b.onclick=()=>showImage(entry,i)
        pages.append(b)
      })
      if(entry.images.length)showImage(entry,0)
      back.focus()
    }
    function showBatch(){
      const start=choices.childElementCount
      for(const entry of entries.slice(start,start+9)){
        const button=tag('button'),scene=tag('span',null,'widgetScene')
        button.dataset.widget=entry.id
        button.title=entry.name
        scene.setAttribute('aria-hidden','true')
        const photo=entry.images.find(url=>!animated(url))
        if(photo){
          const img=tag('img')
          img.alt=''
          img.loading='lazy'
          img.decoding='async'
          img.referrerPolicy='no-referrer'
          img.onerror=()=>{scene.innerHTML=icon('widgets')}
          img.src=photo
          scene.append(img)
        }else scene.innerHTML=icon(entry.images.length?'play':'widgets')
        button.append(scene,tag('strong',entry.name))
        button.onclick=()=>select(entry)
        choices.append(button)
      }
      more.hidden=choices.childElementCount>=entries.length
    }
    more.onclick=()=>{
      const index=choices.childElementCount
      showBatch()
      choices.children[index]?.focus()
    }
    function message(){
      status(reload.disabled?'Загрузка…':offline?'Не удалось обновить каталог. Попробуйте ещё раз позже.':
        entries.length?'':'В этом разделе пока ничего нет.')
    }
    function draw(os){
      platform=os
      for(const b of filters.children)b.setAttribute('aria-pressed',String(b.dataset.os===os))
      entries=items.filter(entry=>entry.category===section.dataset.category&&entry.platforms.includes(os))
      choices.replaceChildren()
      showBatch()
      choices.scrollTop=0
      message()
    }
    async function list(refresh){
      const id=++revision
      reload.disabled=true
      items=[]
      draw(platform)
      const result=await player.widgetCatalog(refresh?'refresh':'list').catch(()=>null)
      if(id!==revision)return
      reload.disabled=false
      offline=!result||result.unavailable
      items=result?.items||[]
      draw(platform)
    }
    function reset(){
      revision++
      if(reload.disabled)player.widgetCatalog('cancel').catch(()=>{})
      reload.disabled=reload.hidden=false
      section=selected=null
      page.hidden=details.hidden=true
      sections.hidden=listing.hidden=false
      items=[]
      entries=[]
      choices.replaceChildren()
      clearMedia()
      status('')
    }
    function goBack(){
      if(selected){
        revision++
        const id=selected.id
        selected=null
        clearMedia()
        details.hidden=true
        listing.hidden=reload.hidden=false
        heading.textContent=section.textContent
        message()
        Array.from(choices.children).find(b=>b.dataset.widget===id)?.focus({preventScroll:true})
      }else{
        const from=section
        reset()
        from?.focus()
      }
    }
    for(const b of sections.children)b.onclick=()=>{
      section=b
      sections.hidden=true
      page.hidden=false
      heading.textContent=b.textContent
      back.focus()
      list(false)
    }
    for(const b of filters.children)b.onclick=()=>draw(b.dataset.os)
    back.onclick=goBack
    $('studio').addEventListener('cancel',e=>{
      if(!section)return
      e.preventDefault()
      goBack()
    })
    reload.onclick=()=>list(true)
    permissions.onclick=()=>{
      $('studio').close()
      showPreferences()
      $('localApi').open=true
      reveal('look','localApi')
    }
    download.onclick=async()=>{
      const choice=selected
      if(!choice)return
      download.disabled=true
      const ok=await player.widgetCatalog('open',choice).catch(()=>false)
      if(choice!==selected)return
      download.disabled=false
      if(!ok)status('Не удалось открыть ссылку.')
    }
    return {open(){reset();platform=native},close:reset}
  }
  const places={
    look:[
      ['lang','Язык','english русский 日本語'],
      ['quickLook','Темы','Desktop Classic Vinyl тема оформление appearance'],
      ['helpOpen','Справка','обучение подсказки помощь guide tour help getting started 使い方 チュートリアル'],
      ['librarySettings','Папки и названия треков','stable lazer maps songs источники карты библиотека метаданные оригинал sources metadata library ライブラリ'],
      ['listeningSync','Синхронизация статистики и значков','sync cloud backup achievements badges stats wrapped account listening синхронизация достижения сохранение облако аккаунт прослушивания профиль 同期 実績'],
      ['discord','Показывать трек в Discord','presence activity активность дискорд подключения connections 連携'],
      ['widgetOpen','Пользовательские виджеты','extensions widgets плагины каталог виджет'],
      ['localApi','Локальный API','plugins modules виджеты плагины websocket'],
      ['supportAuthor','Поддержать автора','supporter donate поддержка донат'],
      ['lastButton','Last.fm','lastfm scrobble scrobbling скробблинг подключения 連携'],
      ['capsuleOpen','Плеер на панели задач','капсула цвет размер темы положение размещение над панелью capsule taskbar color position placement size themes タスクバー 配置'],
      ['cursorOpen','Курсор osu!wave','skin trail скин след マウス'],
      ['startup','Запускать при входе в систему','автозапуск вход пуск startup automatic launch login mini capsule 起動'],
      ['transferOpen','Перенос данных','экспорт импорт копия восстановление backup data restore transfer import export バックアップ'],
      ['powerSave','Энергосбережение','экономия батареи анимации power saver battery energy animations 省電力'],
      ['performanceMode','Производительность','режим standard lightweight gaming mode performance память 軽量'],
      ['autoGame','Включать Gaming Mode при запуске osu!','автоматически performance gaming auto 自動'],
      ['graphicsMode','Аппаратное ускорение','оперативная память графика видеокарта ram gpu memory graphics メモリ'],
      ['trayDelay','Освобождать память в трее','таймер память трей memory tray timer メモリ'],
      ['animations','Анимации интерфейса','анимация переходы плавность motion transition animations'],
    ],
    player:[
      ['waveOrigin','Направление спектра','слева справа из центра origin direction left center right'],
      ['seekMarkers','Маркер перемотки','наклейки курсор стикер пекора пиппи кот seek marker sticker cursor pippi whitecat pekora'],
      ['waveStyle','Стиль визуализатора','форма волны волна столбики визуализатор wave bars spectrum'],
      ['showRecord','Показывать пластинку','vinyl'],
      ['recordSettings','Оформление пластинки','vinyl label'],
      ['liveWave','Живая волна','визуализатор спектр эквалайзер visualizer spectrum waveform ビジュアライザー'],
      ['spin','Вращение пластинки'],['grain','Зернистость'],['dots','Пиксельный фон']
    ],
    audio:[
      ['fadeTime','Плавный переход','cross fade crossfade кроссфейд'],['manualFade','Плавная смена вручную (1 с)','manual crossfade кроссфейд'],
      ['hitTop','По умолчанию самая сложная карта','difficulty stars звезды'],['normalize','Выравнивать громкость треков','нормализация normalization'],
      ['hits','Хитсаунды карты','hit sounds hitsounds hitsample сложность громкость скин синхронизация только скин разница 1:1 volume sync difficulty skin 音 ヒットサウンド'],
      ['toneShift','Сдвиг тона','полутоны высота звука тональность semitones pitch shift transpose 半音'],
      ['drums','Ударные в Nightcore','nc найткор'],['eqEnabled','Эквалайзер','eq bass пресет бас']
    ],
    mini:[
      ['miniWidth','Ширина окна','размер size resize'],['miniAlpha','Непрозрачность окна','прозрачность transparency'],
      ['miniPinned','Поверх окон','закрепить pin'],['miniFullscreen','Скрывать в полноэкранных приложениях','игры games full screen'],
      ['miniAuto','Скрывать кнопки'],['miniDelay','Задержка'],['miniText','Название и исполнитель','подпись'],
      ['miniPosition','Положение'],['miniOpacity','Непрозрачность текста','подпись прозрачность transparency'],
      ['miniClickDetails','Сквозные клики','мышь click through mouse passthrough'],
      ['miniResetPosition','Сбросить положение']
    ],
    key:[
      ['global','Работают в фоне','hotkeys бинды'],['mediaKeys','Медиаклавиши и Fn','wooting media keys'],
      ['mediaHelp','Проверить клавиши','диагностика test fn'],['globalTyping','Клавиши ввода в фоне'],
      ...Object.entries(names).map(([id,label])=>['key:'+id,label])
    ],
    update:[['checkUpdate','Проверить','github версия version'],['autoUpdates','Проверять автоматически'],
      ['updateAlerts','Уведомлять о новых версиях','notifications уведомления']]
  }
  function target(id){
    return id.startsWith('key:')?$('keyList').querySelector('[data-key="'+id.slice(4)+'"]'):$(id)
  }
  function reveal(pane,id){
    tab(pane)
    if(id==='toneShift'){
      prefs.close()
      $('speedMenu').showPopover()
      drawTone()
      return $(id).focus()
    }
    if(['helpOpen','librarySettings','capsuleOpen','cursorOpen','widgetOpen'].includes(id))return $(id).click()
    const node=target(id)
    if(!node)return
    if(id==='miniClickDetails')node.open=true
    const control=node.querySelector('summary,#seekMarkers [aria-pressed=true]')||node
    highlighted=node.closest('label')||node.labels?.[0]||node
    highlighted.classList.add('settingFound')
    if(control.disabled)$(pane+'Tab').focus()
    else control.focus({preventScroll:true})
    highlighted.scrollIntoView({block:'nearest'})
    flashTimer=setTimeout(()=>highlighted.classList.remove('settingFound'),1900)
  }
  const clean=text=>text.normalize('NFKC').toLowerCase().replace(/ё/g,'е').replace(/[-–·!]/g,' ')
  const words=key=>Object.values(translations.get(key)||{ru:key}).join(' ')
  query.onfocus=()=>{
    if(editing){editing=null;apply()}
    $('mediaHelp').open=false
  }
  query.oninput=()=>{
    const terms=clean(query.value).trim().split(/\s+/)
    if(!terms[0])return clearSearch()
    if(matches.hidden)prefs.style.height=prefs.offsetHeight+'px'
    matches.replaceChildren()
    matches.hidden=false
    prefs.scrollTop=0
    const found=[]
    for(const [pane,items] of Object.entries(places)){
      const section=$(pane+'Tab').textContent
      const title=Array.from(translations.values()).find(row=>row[language()]===section)
      const context=Object.values(title||{}).join(' ')
      for(const [id,key,extra=''] of items){
        const node=target(id)
        if(!node||node.closest('[hidden]:not(#'+pane+'Pane)'))continue
        const own=clean(words(key)+' '+extra)
        const appearance=pane==='player'||pane==='look'&&['capsuleOpen','cursorOpen','powerSave','graphicsMode','animations'].includes(id)
        const full=own+' '+clean(context+(appearance?' '+words('Оформление'):''))
        if(!terms.every(term=>full.includes(term)))continue
        const button=tag('button')
        button.dataset.setting=id
        button.append(tag('span',tr(key)),tag('small',section))
        button.onclick=()=>reveal(pane,id)
        // A search for "mini" should lead to the player settings before the
        // similarly named shortcut. Keep explicit shortcut searches intact.
        const bySection=terms.every(term=>clean(context).includes(term))
        found.push({button,score:bySection?terms.length+1:terms.filter(t=>own.includes(t)).length})
      }
    }
    for(const row of found.sort((a,b)=>b.score-a.score))matches.append(row.button)
    if(!found.length)matches.append(tag('p',tr('Настройки не найдены')))
    matches.scrollTop=0
  }
  prefs.addEventListener('keydown',e=>{
    if(e.isComposing||matches.hidden)return
    if(e.key==='Escape'){
      e.preventDefault()
      clearSearch()
      return query.focus()
    }
    if(e.target===query&&e.key==='Enter'){
      e.preventDefault()
      return matches.querySelector('button')?.click()
    }
    if(!['ArrowDown','ArrowUp'].includes(e.key))return
    e.preventDefault()
    const next=e.key==='ArrowDown'
    const button=e.target===query?matches.querySelector(next?'button':'button:last-child'):next?e.target.nextElementSibling:e.target.previousElementSibling
    if(button)button.focus()
    else if(!next)query.focus()
  })
  let release,checkState='',timer
  const startupToggle=$('startup'),startupView=$('startupView')
  if(!['win32','linux'].includes(player.platform))startupView.querySelector('[value=bar]').remove()
  let startupState
  function drawStartup(){
    if(!startupState?.supported)return
    const {enabled,view,error,pending}=startupState
    $('startupBlock').hidden=false
    startupToggle.checked=enabled
    startupView.value=view
    $('startupLayout').hidden=!enabled
    $('startupInfo').classList.toggle('warning',!!(pending||error))
    $('startupInfo').textContent=error?tr('Не удалось изменить автозапуск.'):
      pending?tr('Проверьте разрешение на автозапуск в настройках системы.'):enabled?tr('Музыка останется на паузе.'):''
  }
  async function startupAction(write=false){
    startupToggle.disabled=startupView.disabled=true
    try{startupState=write?await player.startup(startupToggle.checked,startupView.value):await player.startup()}
    catch{if(startupState)startupState.error=true}
    startupToggle.disabled=startupView.disabled=false
    drawStartup()
  }
  startupToggle.onchange=startupView.onchange=()=>startupAction(true)
  $('lang').addEventListener('change',()=>queueMicrotask(drawStartup))
  startupAction()
  if(player.graphics){
    const control=$('graphicsMode')
    player.graphics().then(enabled=>{
      if(typeof enabled!=='boolean')return
      control.checked=enabled
      $('graphicsRow').hidden=false
      control.onchange=async()=>{
        control.disabled=true
        try{control.checked=await player.graphics(control.checked)}
        catch{control.checked=!control.checked;toast(tr('Не удалось сохранить настройку графики.'))}
        finally{control.disabled=false}
      }
    }).catch(()=>{})
  }
  const auto=$('autoUpdates')
  auto.checked=localStorage.autoUpdates!=='false'
  const alerts=$('updateAlerts')
  alerts.checked=localStorage.updateAlerts!=='false'
  alerts.disabled=!auto.checked
  alerts.onchange=()=>{localStorage.updateAlerts=alerts.checked}
  const historyButton=$('openHistory')
  let historyTag,historyScript
  function markHistoryRead(tags){
    const read=new Set([...tags,...(localStorage.readReleases||'').split(' ')])
    try{localStorage.readReleases=[...read].filter(Boolean).slice(0,12).join(' ')}catch{}
    showHistoryBadge()
  }
  function showHistoryBadge(){
    const unread=!!historyTag&&!(localStorage.readReleases||'').split(' ').includes(historyTag)
    historyButton.classList.toggle('unread',unread)
    historyButton.title=tr('История обновлений')+(unread?' · '+tr('Новый выпуск')+' '+historyTag:'')
    historyButton.setAttribute('aria-label',historyButton.title)
  }
  player.updates('version').then(v=>{
    $('installedVersion').textContent=v?.label||v||''
    $('previewHighlights').hidden=!String(v?.label||v||'').startsWith('V3.0 Preview')
    historyTag??=v?.historyTag
    showHistoryBadge()
  }).catch(()=>{})
  historyButton.onclick=()=>{
    const open=()=>openReleaseHistory(historyTag,markHistoryRead)
    if(typeof openReleaseHistory==='function')return open()
    if(historyScript)return
    historyScript=document.createElement('script')
    historyScript.src='release-history.js'
    historyScript.onload=open
    historyScript.onerror=()=>{
      historyScript.remove()
      historyScript=null
      toast(tr('Не удалось загрузить историю обновлений.'))
    }
    document.head.append(historyScript)
  }
  let installing=false
  const diagnostic=player.downloadCheck===true
  if(diagnostic){
    $('downloadHint').hidden=false
    $('checkUpdate').textContent=tr('Скачать для проверки')
    for(const el of $('updatePane').querySelectorAll('label,p:not(#downloadHint)'))el.hidden=true
  }
  function showUpdateProgress(info){
    const active=['loading','verifying','connecting'].includes(info.state)
    updateTransfer=active?info:null
    drawTransferNotice()
    const changed=installing!==active
    installing=active
    const box=$('updateMeter')
    if(changed)drawUpdate()
    box.hidden=!active&&info.state!=='checked'
    if(!box.hidden){
      const verified=info.state==='checked'
      const finishing=info.state==='verifying'
      const label=tr(verified?'Файл проверен и удалён':finishing?'Проверяем файл…':info.state==='connecting'?'Подключение к GitHub…':'Загрузка')
      if($('updateStatus').textContent!==label)$('updateStatus').textContent=label
      drawFileMeter(box,verified?{...info,percent:100}:finishing?{...info,percent:99}:info,label)
      if(verified&&info.ms>0){
        const rate=box.lastElementChild
        rate.hidden=false
        const speed=info.total*1000/info.ms
        rate.textContent=fileRate(speed)+'   ·   '+(speed*8e-6).toFixed(1)+' '+tr('Мбит/с')+'   ·   '+(info.ms/1000).toFixed(1)+' '+tr('сек.')
      }
    }else if(info.state==='cancelled')$('updateStatus').textContent=tr('Загрузка отменена')
    else if(info.state==='failed')$('updateStatus').textContent=tr(diagnostic?'Не удалось скачать или проверить файл.':'Не удалось установить обновление. Попробуйте ещё раз.')
  }
  player.listen((id,value)=>{
    if(id!=='updateProgress')return
    if(typeof value==='number'){
      if(installing)$('updateStatus').textContent=tr('Загрузка…')+' '+value+'%'
    }else if(value?.state)showUpdateProgress(value)
  })
  function drawUpdate(){
    if(release?.tag)historyTag=release.tag
    showHistoryBadge()
    if(diagnostic){
      $('checkUpdate').textContent=tr(installing?'Отмена':'Скачать для проверки')
      return
    }
    $('openRelease').textContent=tr(installing?'Отмена':release?.installable?'Обновить':'Открыть на GitHub')
    if(installing){
      $('checkUpdate').disabled=true
      $('updateNotice').hidden=true
      $('releaseDetails').hidden=false
      if(!release)$('releaseDetails').querySelector('h3').hidden=true
      return
    }
    $('releaseDetails').querySelector('h3').hidden=false
    const show=!!release&&localStorage.dismissedUpdate!==release.revision
    const label=tr(release?.sameVersion?'Доступна новая сборка':'Доступно обновление')
    $('updateLabel').textContent=label
    $('updateNotice').hidden=!show
    $('newVersion').textContent=release?.tag||''
    $('checkUpdate').disabled=checkState==='checking'
    $('openRelease').disabled=checkState==='checking'
    $('updateStatus').textContent=checkState==='checking'?tr('Проверяем обновления…')
      :checkState==='unavailable'?tr('Не удалось проверить обновления. Попробуйте позже.')
      :release?label+' · '+release.tag
      :checkState==='current'?tr('У вас последняя версия'):''
    $('releaseDetails').hidden=!release
    if(!release)return
    const n=release.notes
    const lines=n[language()]||n.en||n.default||n.ru||n.ja||[tr('Подробности на странице релиза.')]
    $('updateNotes').replaceChildren(...lines.map(line=>tag('li',line)))
  }
  function schedule(ms){
    clearTimeout(timer)
    if(!diagnostic&&auto.checked&&!surface.saving())timer=setTimeout(()=>check(true),ms)
  }
  async function check(automatic=false){
    if(installing||checkState==='checking')return
    checkState='checking'
    drawUpdate()
    const result=await player.updates('check').catch(()=>null)
    checkState=result?.status||'unavailable'
    if(checkState!=='available')release=null
    if(checkState==='available'&&(!automatic||auto.checked))release=result
    drawUpdate()
    schedule(6*60*60*1000)
    if(automatic&&auto.checked&&alerts.checked&&!surface.saving()&&result?.status==='available'&&
       result.revision&&result.revision!==localStorage.dismissedUpdate&&result.revision!==localStorage.lastUpdateAlert){
      if(await player.updates('notify',result.revision).catch(()=>false))localStorage.lastUpdateAlert=result.revision
    }
  }
  auto.onchange=()=>{
    localStorage.autoUpdates=auto.checked
    alerts.disabled=!auto.checked
    schedule(0)
  }
  $('checkUpdate').onclick=async()=>{
    if(!diagnostic)return check()
    if(installing)return player.updates('cancel')
    showUpdateProgress({state:'connecting'})
    const result=await player.updates('download-check').catch(()=>'failed')
    if(installing&&result!=='checked')showUpdateProgress({state:result||'failed'})
  }
  $('reviewUpdate').onclick=()=>{tab('update');showPreferences()}
  $('dismissUpdate').onclick=()=>{localStorage.dismissedUpdate=release.revision;drawUpdate()}
  $('openRelease').onclick=async()=>{
    if(installing)return player.updates('cancel')
    if(!release?.installable)return player.updates('open')
    showUpdateProgress({state:'connecting'})
    const result=await player.updates('install',release.revision).catch(()=>null)
    if(result==='restart')return
    if(installing)showUpdateProgress({state:result==='cancelled'?'cancelled':'failed'})
    schedule(6*60*60*1000)
  }
  schedule(12000)
  window.addEventListener('wave-power',()=>schedule(12000))
  $('globalTyping').oninput=$('global').oninput=()=>{editing=null;apply()}
  $('resetKeys').onclick=()=>{
    editing=null
    $('globalTyping').checked=false
    $('mediaKeys').checked=true
    bindings={...shortcuts.defaults}
    $('mediaKeys').onchange()
  }
  const field=el=>el?.matches?.('input,textarea,select,[contenteditable="true"]')
  function syncTyping(){
    const next=!!document.activeElement?.matches('input:not([type=checkbox],[type=range]),textarea,[contenteditable="true"]')&&document.hasFocus()
    if(next!==typing){typing=next;apply()}
  }
  window.addEventListener('blur',()=>{held='';syncTyping()})
  for(const name of ['focusin','focusout','focus'])window.addEventListener(name,()=>queueMicrotask(syncTyping))
  function assign(combo){
    if(!combo){$('keyHint').textContent=tr('Клавиша недоступна');return}
    if(conflict(combo,editing)){
      $('keyHint').textContent=tr('Клавиша управляет системой. Выберите другую или отключите медиаклавиши.')
      return
    }
    if(Object.keys(bindings).some(id=>id!==editing&&bindings[id]===combo)){
      $('keyHint').textContent=tr('Клавиши уже заняты')
      return
    }
    const change={id:editing,previous:bindings[editing]}
    bindings[editing]=combo
    editing=null
    apply(change)
  }
  function invoke(id){
    if(id==='bar')player.window('toggleBar')
    else if(id==='mini'||id==='full')player.window(id)
    else if(Object.hasOwn(speeds,id))setSpeed(id)
    else $(id).click()
  }
  const assigned=combo=>Object.keys(names).find(id=>bindings[id]===combo)
  function showKey(combo){
    const id=assigned(combo)
    const label=reserved(combo)?tr('Системная команда'):id?tr(names[id]):''
    $('mediaTest').textContent=[shortcuts.format(combo),label].filter(Boolean).join('  ·  ')
  }
  handleMedia=shortcuts.mediaRouter((combo,fallback,action)=>{
    if(testing())return showKey(combo)
    if(editing)return assign(combo)
    if(roomSession?.following()&&$('mediaKeys').checked)return roomSession.control(action||(fallback==='play'?'playpause':fallback))
    const bound=reserved(combo)?null:assigned(combo)
    if(bound&&bound!=='play')return invoke(bound)
    if(!current||(!bound&&!$('mediaKeys').checked))return
    if(bound==='play'&&fallback!=='play')return invoke('play')
    if(action==='play'){if(audio.paused)start();return}
    if(action==='pause')return outputs.pause()
    if(fallback==='stop'){
      outputs.pause()
      if(audio.readyState)audio.currentTime=0
      return
    }
    invoke(fallback)
  })
  $('mediaHelp').ontoggle=()=>{
    if(testing()){
      editing=null
      $('mediaTest').textContent='…'
    }
    apply()
  }
  window.addEventListener('blur',()=>{if(testing())$('mediaHelp').open=false})
  $('mediaKeys').onchange=()=>{
    localStorage.mediaKeys=$('mediaKeys').checked
    shortcuts.connectSession(playbackSession,handleMedia,$('mediaKeys').checked)
    apply()
  }
  shortcuts.connectSession(playbackSession,handleMedia,$('mediaKeys').checked)
  window.addEventListener('wave-resume',()=>{
    handleMedia.reset()
    shortcuts.connectSession(playbackSession,handleMedia,$('mediaKeys').checked)
    apply()
  })
  function handle(event,combo){
    if(testing()){
      if(['Escape','Tab','Enter','Space'].includes(combo))return
      if(combo&&!event.repeat)showKey(combo)
      if(shortcuts.mediaKey(combo))event.preventDefault()
      return
    }
    if(shortcuts.mediaKey(combo)&&(editing||assigned(combo)||$('mediaKeys').checked)){
      event.preventDefault()
      event.stopImmediatePropagation()
      if(!event.repeat)handleMedia(combo,'keyboard')
      return
    }
    if(editing){
      event.preventDefault()
      event.stopImmediatePropagation()
      if(!event.repeat)assign(combo)
      return
    }
    if(!combo||reserved(combo)||field(event.target)||document.querySelector('dialog[open]'))return
    const id=assigned(combo)
    if(!id)return
    event.preventDefault()
    event.stopImmediatePropagation()
    if(event.repeat||(requested[id]&&!failed.includes(id)))return
    invoke(id)
  }
  window.addEventListener('keydown',event=>{
    if(event.isComposing||['Fn','FnLock'].includes(event.key))return
    if(!event.repeat)held=''
    if(shortcuts.modifier(event.code)){
      if(!event.repeat&&[event.ctrlKey,event.shiftKey,event.altKey,event.metaKey].filter(Boolean).length===1)held=event.code
      if(editing)event.preventDefault()
      return
    }
    handle(event,shortcuts.accelerator(event))
  },true)
  window.addEventListener('keyup',event=>{
    const single=held&&held===event.code
    held=''
    if(single)handle(event,event.code)
  },true)
  apply()
})()
