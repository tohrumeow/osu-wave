const lyricView=(()=>{
  let source='',data,visibleLines,active=-2,token=0,confirm=false,marking=false
  let matches=[],online,request=0,timer,loaded=false,searched=false
  let frame=0,wake=0,lastTime,parts,word=-1,span,lit=false
  const nearby=new Map()
  const showing=()=>!$('lyricPanel').hidden
  const mode=()=>$('lyricMode').value
  const duration=()=>audio.readyState&&Number.isFinite(audio.duration)?audio.duration*1000:0
  const local=()=>Object.keys(data.files).length>0
  const heard=()=>1000*(audio.currentTime-(!audio.paused&&!audio.seeking?audio.outputDelay*audio.playbackRate:0))
  function offset(){
    $('lyricOffset').textContent=(data.delay>0?'+':'')+(data.delay/1000).toFixed(1)+' s'
    $('lyricDelay').value=data.delay/1000
  }
  const stampHint='Нажмите на строку в начале вокала. Повторный клик снимает метку.'
  function stop(){
    cancelAnimationFrame(frame)
    frame=0
    clearTimeout(wake)
    wake=0
    lastTime=undefined
  }
  // Style belongs to this device, not to the track or its timed text.
  let styleLoaded=false
  function hideStyle(){
    $('lyricStyle').hidden=true
    $('lyricLook').setAttribute('aria-expanded','false')
  }
  function setupStyle(){
    if(styleLoaded)return
    styleLoaded=true
    const panel=$('lyricPanel'),menu=$('lyricStyle'),button=$('lyricLook')
    const font=$('lyricFont'),size=$('lyricSize'),custom=$('lyricColor'),family=$('lyricFamily')
    const root=$('theaterRoot'),shape=$('lyricShape'),artSize=$('lyricArtSize')
    const system=$('lyricSystem'),colors=$('lyricColors'),hide=$('lyricNoMeter')
    const validName=name=>typeof name==='string'&&name.length<=96&&
      /^[\p{L}\p{N}][\p{L}\p{N}\p{M} ._()&+\-]*$/u.test(name)&&
      !/(wingdings|webdings|marlett|dingbats|font awesome|icons?|symbol|emoji|mdl2|material design)/i.test(name)
    const validColor=value=>/^#[0-9a-f]{6}$/i.test(value)
    const builtIn=['Manrope','Segoe UI','Arial','Verdana','Trebuchet MS','Georgia','Cambria','Consolas']
    const names=new Set(builtIn)
    let selected=validName(localStorage.waveLyricFont)?localStorage.waveLyricFont:'Manrope'
    let accent=validColor(localStorage.waveLyricColor)?localStorage.waveLyricColor:''
    if(selected!=='Manrope')names.add(selected)
    for(const name of names)font.add(new Option(name,name))
    size.value=String(Number(localStorage.waveLyricSize)||100)
    hide.checked=localStorage.waveLyricNoMeter==='1'
    shape.value=localStorage.waveLyricShape||'square'
    if(!shape.value)shape.value='square'
    artSize.value=String(Number(localStorage.waveLyricArtSize)||100)
    function applyArt(){
      root.dataset.lyricShape=shape.value
      root.style.setProperty('--lyricArtScale',artSize.valueAsNumber/100)
      artSize.style.setProperty('--progress',(artSize.valueAsNumber-70)/30*100+'%')
      $('lyricArtPercent').value=artSize.value+'%'
    }
    function applyFont(name){
      selected=validName(name)?name:'Manrope'
      if(!names.has(selected)){
        names.add(selected)
        font.add(new Option(selected,selected))
      }
      font.value=selected
      panel.style.setProperty('--lyricFont','"'+selected+'"')
      tick(true,true)
    }
    function applySize(){
      panel.style.setProperty('--lyricScale',size.valueAsNumber/100)
      size.style.setProperty('--progress',(size.valueAsNumber-80)/45*100+'%')
      $('lyricPercent').value=size.value+'%'
      tick(true,true)
    }
    function applyColor(value){
      accent=value
      panel.style.setProperty('--lyricAccent',accent)
      const main=getComputedStyle(panel).getPropertyValue('--pink').trim()
      custom.value=accent||(validColor(main)?main:'#ff80ab')
      for(const b of colors.querySelectorAll('button'))b.setAttribute('aria-pressed',String(b.value===accent))
    }
    function save(){
      localStorage.waveLyricShape=shape.value
      localStorage.waveLyricArtSize=artSize.value
      localStorage.waveLyricFont=selected
      localStorage.waveLyricSize=size.value
      localStorage.waveLyricColor=accent
      localStorage.waveLyricNoMeter=hide.checked?'1':'0'
    }
    for(const color of ['','#ff957c','#ffda7e','#72ead0','#8fcaff','#c0a3ff']){
      const b=tag('button')
      b.value=color
      b.title=color||tr('Цвет темы')
      b.setAttribute('aria-label',b.title)
      b.style.setProperty('--sample',color||'var(--pink)')
      b.onclick=()=>{applyColor(color);save()}
      colors.insertBefore(b,custom)
    }
    applyFont(selected)
    applySize()
    applyArt()
    button.onclick=()=>{
      if(!menu.hidden)return hideStyle()
      menu.hidden=false
      button.setAttribute('aria-expanded','true')
      applyColor(accent)
    }
    if(accent)panel.style.setProperty('--lyricAccent',accent)
    system.onclick=async()=>{
      system.disabled=true
      try{
        // Enumerate family names only on demand. No font files leave the OS.
        const families=new Set((await window.queryLocalFonts()).map(f=>f.family).filter(validName))
        if(!families.size)throw Error('No local font families')
        const group=document.createElement('optgroup')
        group.label=tr('Системные шрифты')
        for(const name of [...families].sort((a,b)=>a.localeCompare(b))){
          if(names.has(name))continue
          names.add(name)
          group.append(new Option(name,name))
        }
        font.append(group)
        system.textContent=group.label+' · '+families.size
        if(!menu.hidden){
          font.focus({preventScroll:true})
          if(navigator.userActivation.isActive)try{font.showPicker()}catch{}
        }
      }catch{
        // The same CSS fallback chain also handles unavailable system fonts.
        system.hidden=true
        family.hidden=false
        if(!menu.hidden)family.focus()
      }
    }
    font.onchange=()=>{family.value='';applyFont(font.value);save()}
    family.onchange=()=>{applyFont(family.value.trim());save()}
    family.onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();family.blur()}}
    shape.onchange=()=>{applyArt();save()}
    artSize.oninput=applyArt
    artSize.onchange=save
    size.oninput=applySize
    size.onchange=save
    custom.oninput=()=>applyColor(custom.value)
    custom.onchange=save
    hide.onchange=()=>{save();theater.lyricModeChanged()}
    $('lyricDefault').onclick=()=>{
      size.value=artSize.value=100
      shape.value='square'
      applyArt()
      family.value=''
      hide.checked=false
      applyColor('')
      applySize()
      applyFont('Manrope')
      hide.onchange()
    }
    const dismiss=e=>{
      if(!menu.hidden&&!menu.contains(e.target)&&e.target!==button)hideStyle()
    }
    root.addEventListener('pointerdown',dismiss,true)
    root.addEventListener('focusin',dismiss)
    root.addEventListener('keydown',e=>{
      if(e.key==='Escape'&&!menu.hidden){
        e.preventDefault()
        hideStyle()
        button.focus({preventScroll:true})
      }
    },true)
  }
  function edit(on){
    hideStyle()
    $('lyricLook').hidden=on||marking
    confirm=false
    $('lyricEditor').hidden=!on
    $('lyricEdit').setAttribute('aria-expanded',String(on))
    $('lyricWarning').hidden=true
    $('lyricViewport').hidden=on
    $('lyricMode').hidden=on||marking
    $('lyricQuickMark').hidden=on||marking||!visibleLines?.cues||visibleLines.cues.length===visibleLines.lines.length
    $('lyricNudge').hidden=on||marking||mode()!=='karaoke'||!visibleLines?.synced
    $('lyricStamp').hidden=!marking
    if(on)stop()
    else tick(true)
  }
  function highlight(time){
    const index=lyrics.position(parts,time)
    if(index!==word){
      for(let i=0;i<parts.length;i++){
        const w=span.children[i]
        w.classList.toggle('sung',i<index)
        w.classList.toggle('singing',i===index)
      }
      word=index
    }
    const part=parts[word]
    if(!part)return
    // Never draw a linear syllable sweep without enhanced word timing.
    if(!visibleLines.lines[active].words)return
    // A word start without a matching end must not stretch across a break.
    const end=part.end??parts[word+1]?.at??visibleLines.lines[active].end??visibleLines.lines[active+1]?.at??duration()
    const progress=Math.max(0,Math.min(1,(time-part.at)/Math.max(1,end-part.at)))
    span.children[word].style.setProperty('--sung',progress.toFixed(3))
  }
  // Keep the outgoing and incoming lines laid out throughout the transition.
  // Bound the word nodes even for very long imported texts.
  function prepareWords(list,lines,index){
    for(const [i,entry] of nearby){
      if(Math.abs(i-index)<=1)continue
      entry.span.textContent=lines[i].text
      nearby.delete(i)
    }
    for(const i of [index,index+1]){
      const row=lines[i]
      if(!row?.text||row.rest||nearby.has(i))continue
      // Sparse manual marks can't tell us where the next lyric begins.
      // A timed LRC, including Japanese, gives us a bounded interval to fill.
      if(visibleLines.cues||!Number.isFinite(row.at))continue
      const span=list.children[i].firstElementChild
      const until=row.end??lines[i+1]?.at??duration()
      const parts=lyrics.words(row,until,surface.lyricEnvelope(),duration(),data.delay)
      span.replaceChildren(...parts.map(p=>{
        const w=tag('span',p.text)
        w.dataset.cue=p.at
        if(!row.words)w.classList.add('estimatedWord')
        return w
      }))
      nearby.set(i,{span,parts})
    }
    const next=nearby.get(index)
    parts=next?.parts
    span=next?.span
    word=-2
  }
  function tick(force=false,instant=false){
    if(surface.hidden()||!showing()||!visibleLines?.synced||$('lyricViewport').hidden||marking||mode()==='read')return
    const list=$('lyricLines'),lines=visibleLines.lines
    const time=heard()-data.delay
    const index=lyrics.activeLine(visibleLines,time)
    const changed=index!==active
    const jump=audio.seeking||lastTime==null||time<lastTime-100||time-lastTime>650*audio.playbackRate||Math.abs(index-active)>1
    lastTime=time
    clearTimeout(wake)
    wake=0
    const line=list.children[index]
    const singing=!!line&&(mode()!=='karaoke'||!audio.ended&&lyrics.vocalAt(lines[index],time))
    if(changed||lit!==singing){
      const old=list.children[active]
      if(span){
        // Keep only the words actually heard pink during the release,
        // including the last syllable when the next cue is a rest.
        const release=lit&&!jump&&(!audio.paused||audio.ended)&&!document.documentElement.classList.contains('still')
        for(let i=0;i<span.children.length;i++){
          const w=span.children[i]
          w.classList.toggle('releasing',release&&i<=word)
          w.classList.remove('singing','sung')
        }
      }
      if(old){old.classList.remove('now');old.tabIndex=-1}
      active=index
      lit=singing
      if(mode()==='karaoke')prepareWords(list,lines,index)
      if(singing){
        line.querySelectorAll('.releasing').forEach(w=>w.classList.remove('releasing'))
        line.classList.add('now')
        line.tabIndex=0
      }
    }
    if((changed||force)&&mode()!=='focus'){
      const y=$('lyricViewport').clientHeight/2-(line?line.offsetTop+line.offsetHeight/2:0)
      const interval=(lines[index+1]?.at-time)/audio.playbackRate
      list.style.setProperty('--glide',(instant||jump?0:Number.isFinite(interval)?Math.max(90,Math.min(430,interval*.65)):430)+'ms')
      list.style.setProperty('--shift',y+'px')
    }
    if(parts&&singing)highlight(time)
    // Follow the source clock directly. A delayed timeupdate must never
    // enqueue a series of stale cue changes. Wake just before the next
    // boundary, using continuous frames only for explicit word sweeps.
    if(audio.paused||audio.seeking||frame)return
    const smooth=!document.documentElement.classList.contains('still')
    const sweep=smooth&&singing&&!!parts&&!!lines[index].words
    if(sweep){
      frame=requestAnimationFrame(()=>{frame=0;tick()})
      return
    }
    const cues=visibleLines.cues
    const next=cues?cues[lyrics.position(cues,time)+1]?.at:lines[index+1]?.at
    const currentPart=parts?.[word]
    let edge=next??Infinity
    for(const t of [parts?.[lyrics.position(parts,time)+1]?.at,currentPart?.end,lines[index]?.end])
      if(t>time)edge=Math.min(edge,t)
    const delay=(edge-time)/audio.playbackRate
    if(smooth&&delay<=45){
      frame=requestAnimationFrame(()=>{frame=0;tick()})
    }else if(Number.isFinite(delay)){
      wake=setTimeout(()=>{wake=0;tick()},Math.max(16,delay-(smooth?40:0)))
    }
  }
  function timingLabel(){
    if(marking||!visibleLines||mode()==='read')return ''
    const {synced,cues,approximate,strict,lines}=visibleLines
    if(cues)return synced?'Свои метки':'Нет таймкодов'
    if(!synced)return ''
    if(approximate)return '≈ по длительности'
    if(strict){
      return lines.some(l=>l.text&&!l.rest&&!l.words)?'≈ по словам':'По словам'
    }
    return mode()==='karaoke'&&lines.some(l=>l.text&&!l.words)?'≈ по словам':'По таймкодам'
  }
  function render(){
    stop()
    nearby.clear()
    const variant=data.version,raw=data.files[variant]
    const paired=!online&&variant!=='original'&&!!data.files.original&&!!raw
    $('lyricHint').textContent=tr(paired?
      'Для показа с оригиналом нужны близкие таймкоды LRC или столько же строк в TXT.':
      'Откройте локальный файл LRC с таймкодами или обычный TXT.')
    $('lyricVersion').value=variant
    for(const option of $('lyricVersion').options){
      const label={original:'Оригинал',english:'Английский перевод',latin:'Ромадзи',russian:'Русский перевод'}[option.value]
      option.textContent=tr(label)+(data.files[option.value]?'  ✓':'')
    }
    $('lyricPair').hidden=!paired
    $('lyricBoth').checked=data.both
    offset()
    $('lyricRemove').hidden=!raw||!!online
    $('lyricDone').hidden=!raw&&!online
    $('lyricEdit').hidden=(!raw&&!online)||marking
    $('lyricMatch').hidden=!matches.length
    $('lyricMatch').value=online?.id??''
    const list=$('lyricLines')
    list.replaceChildren()
    const primary=online?.data||(raw&&lyrics.parse(raw))
    const parsed=paired&&data.both?lyrics.pair(primary,lyrics.parse(data.files.original)):primary
    const marks=new Map(data.marks?.[online?'net-'+online.id:variant])
    visibleLines=lyrics.timeline(parsed,duration(),Array.from(marks),mode(),current?.title)
    $('lyricTiming').hidden=!visibleLines?.synced
    $('lyricCalibration').hidden=!parsed||!!(paired&&data.both&&!primary.synced&&parsed.synced)
    $('lyricReset').hidden=!marks.size
    if(parsed?.synced&&duration()&&parsed.lines.at(-1)?.at+data.delay>duration()+3000)
      $('lyricHint').textContent=tr('Таймкоды выходят за пределы песни. Проверьте версию трека и сдвиг.')
    const synced=!!visibleLines?.synced&&!marking&&mode()!=='read'
    $('lyricInfo').textContent=[online?(online.provider||'LRCLIB'):'',tr(timingLabel())].filter(Boolean).join(' · ')
    list.classList.toggle('synced',synced)
    list.classList.toggle('marking',marking)
    list.dataset.mode=mode()
    $('lyricViewport').scrollTop=0
    active=-2
    lit=false
    span=parts=null
    if(visibleLines){
      const frag=document.createDocumentFragment()
      visibleLines.lines.forEach((row,i)=>{
        const line=tag('div')
        line.dir='auto'
        line.append(tag('span',row.text||'♪'))
        if(row.secondary)line.append(tag('small',row.secondary))
        if((synced&&Number.isFinite(row.at))||marking){
          line.dataset.cue=marking?i:row.at
          if(!marking&&visibleLines.cues)line.classList.add('wholeLine')
          line.tabIndex=marking?0:-1
          line.setAttribute('role','button')
          line.title=tr(marking?stampHint:'Перейти к строке')
          if(marking&&marks.has(i))line.dataset.stamp=((marks.get(i)+data.delay)/1000).toFixed(1)+' s'
        }
        frag.append(line)
      })
      list.append(frag)
    }
  }
  function cancelSearch(){
    clearTimeout(timer)
    request++
    $('lyricSearch').disabled=false
  }
  function status(key){
    $('lyricStatus').textContent=tr(key)
    $('lyricStatus').hidden=!key
  }
  async function search(){
    cancelSearch()
    if(!loaded||!duration())return status('Дождитесь загрузки трека.')
    searched=true
    const id=request
    $('lyricSearch').disabled=true
    status('Ищем текст…')
    const options={duration:duration()/1000,backup:$('lyricBackup').checked}
    if(online?.id==='local'||local())options.skipCompanion=true
    const result=await player.lyrics(source,'lookup',options).catch(()=>null)
    if(id!==request||!showing())return
    $('lyricSearch').disabled=false
    const messages={busy:'Слишком много запросов. Попробуйте позже.',missing:'Подходящий текст не найден.',
      unsupported:'Не хватает данных о записи.',instrumental:'Инструментальная запись.'}
    if(!result?.matches?.length)return status(messages[result?.status]||'LRCLIB недоступен. Попробуйте позже.')
    matches=result.matches.slice()
    if(online&&!matches.some(m=>m.id===online.id))matches.push(online)
    const select=$('lyricMatch')
    select.replaceChildren(new Option(tr(local()?'Мой текст':'Выберите версию'),''),...matches.map(m=>
      new Option([m.artist,m.title,m.duration&&clock(Math.round(m.duration)),m.provider||'LRCLIB',
        m.data.synced?'LRC':'TXT'].filter(Boolean).join(' · '),m.id)))
    select.hidden=false
    status(!online&&!matches[0].exact?
      'Версия не подтверждена. Выберите текст или откройте LRC с таймкодами.':'')
    // An edition suffix alone is never permission to switch recordings.
    if(!local()&&!online&&!$('lyricPaste').open&&matches[0].exact){
      online=matches[0]
      render()
      edit(false)
    }else select.value=online?.id??''
  }
  function autoSearch(){
    clearTimeout(timer)
    if(loaded&&!searched&&!local()&&$('lyricAuto').checked&&duration())timer=setTimeout(search,500)
  }
  async function act(action,keepOpen=false,extra={}){
    const id=++token
    const prefs={version:$('lyricVersion').value,both:$('lyricBoth').checked,
      delay:Math.round(Number($('lyricDelay').value)*1000)||0,remote:online?.id,...extra}
    if(['import','paste','remove'].includes(action)){
      cancelSearch()
      status('')
    }
    const result=await player.lyrics(source,action,prefs).catch(()=>({error:true}))
    if(id!==token||!showing()||!result)return
    if(result.error){
      if(marking){
        $('lyricStamp').firstElementChild.textContent=tr(result.timing?'Метки должны идти по порядку.':'Не удалось сохранить метку.')
        return
      }
      edit(true)
      $('lyricWarning').textContent=tr('Не удалось открыть текст. Выберите LRC или TXT в UTF-8 до 128 КБ.')
      $('lyricWarning').hidden=false
      return
    }
    if(action==='import'||action==='paste'||action==='remove'){
      online=null
      matches=[]
      $('lyricPaste').open=false
      $('lyricInput').value=''
    }
    data=result
    if(action==='prefs'&&extra.nudge){
      offset()
      tick()
      return
    }
    if(action==='get'){
      loaded=true
      if(!data.files[data.version]&&local())data.version=Object.keys(data.files)[0]
      autoSearch()
    }
    const top=$('lyricViewport').scrollTop
    render()
    edit(keepOpen||!visibleLines)
    if(marking){
      $('lyricStamp').firstElementChild.textContent=tr(stampHint)
      $('lyricViewport').scrollTop=top
    }
  }
  function reset(){
    hideStyle()
    token++
    cancelSearch()
    stop()
    nearby.clear()
    loaded=searched=marking=false
    matches=[]
    online=visibleLines=data=span=parts=null
    $('lyricPaste').open=false
    $('lyricInput').value=''
    $('lyricMatch').replaceChildren()
    status('')
  }
  function close(){
    reset()
    $('lyricPanel').hidden=true
    $('theaterRoot').classList.remove('withLyrics')
    theater.lyricModeChanged()
    $('lyricToggle').setAttribute('aria-pressed','false')
    $('lyricLines').replaceChildren()
    source=''
  }
  function load(){
    reset()
    source=current.audio
    data={version:'original',both:false,delay:0,files:{}}
    render()
    edit(true)
    act('get')
  }
  function track(t){
    const allowed=t.audio?.startsWith('file:')
    $('lyricToggle').disabled=!allowed
    $('lyricToggle').title=tr(allowed?'Текст песни':'Только для локальных треков')
    if(!allowed)close()
    else if(showing()&&source!==t.audio)load()
  }
  function init(){
    function jump(e){
      const line=e.target.closest('.now span[data-cue],div[data-cue]')
      if(!line||source!==current?.audio||!data||!duration())return
      if(marking)return act('mark',false,{line:Number(line.dataset.cue),
        at:line.hasAttribute('data-stamp')?null:Math.max(0,Math.floor(heard()-data.delay))})
      const seconds=Math.max(0,(Number(line.dataset.cue)+data.delay)/1000)
      if(seconds<audio.duration)audio.currentTime=seconds
    }
    $('lyricLines').onanimationcancel=$('lyricLines').onanimationend=e=>{
      if(e.animationName==='lyricRelease')e.target.classList.remove('releasing')
    }
    $('lyricLines').onclick=jump
    $('lyricLines').onkeydown=e=>{
      if(e.key==='Enter'||e.key===' '){e.preventDefault();jump(e)}
    }
    $('lyricToggle').onclick=()=>{
      if(showing())return close()
      setupStyle()
      $('lyricPanel').hidden=false
      $('theaterRoot').classList.add('withLyrics')
      theater.lyricModeChanged()
      $('lyricToggle').setAttribute('aria-pressed','true')
      load()
    }
    $('lyricClose').onclick=close
    $('lyricEdit').onclick=()=>edit($('lyricEditor').hidden)
    $('lyricDone').onclick=()=>edit(false)
    $('lyricMode').value=localStorage.waveLyricMode||'lines'
    if(!$('lyricMode').value)$('lyricMode').value='lines'
    $('lyricMode').onchange=()=>{
      localStorage.waveLyricMode=mode()
      render()
      edit(false)
    }
    function nudge(delta){
      data.delay=Math.max(-30000,Math.min(30000,data.delay+delta))
      offset()
      tick()
      act('prefs',false,{nudge:true})
    }
    $('lyricEarlier').onclick=()=>nudge(-100)
    $('lyricLater').onclick=()=>nudge(100)
    $('lyricBackup').checked=localStorage.waveLyricBackup==='1'
    $('lyricBackup').onchange=()=>{
      localStorage.waveLyricBackup=$('lyricBackup').checked?'1':'0'
      cancelSearch()
      status('')
      if($('lyricBackup').checked&&searched&&!local()&&!online)search()
    }
    $('lyricAuto').checked=localStorage.waveLyricAuto==='1'
    $('lyricAuto').onchange=()=>{
      localStorage.waveLyricAuto=$('lyricAuto').checked?'1':'0'
      if($('lyricAuto').checked){searched=false;autoSearch()}
      else{cancelSearch();status('')}
    }
    $('lyricSearch').onclick=search
    $('lyricMatch').onchange=()=>{
      status('')
      online=matches.find(m=>String(m.id)===$('lyricMatch').value)
      if(!online&&!data.files[data.version]&&local())data.version=Object.keys(data.files)[0]
      render()
      edit(!visibleLines)
    }
    $('lyricVersion').onchange=()=>{
      const version=$('lyricVersion').value
      online=null
      if(data?.files[version])return act('prefs',true)
      data.version=version
      render()
      edit(true)
    }
    $('lyricDelay').onchange=$('lyricBoth').onchange=()=>act('prefs',true)
    $('lyricImport').onclick=()=>act('import')
    $('lyricSave').onclick=()=>{
      if(data.files[data.version]&&!window.confirm(tr('Заменить свой текст и метки для этой версии?')))return
      act('paste',false,{text:$('lyricInput').value})
    }
    $('lyricQuickMark').onclick=$('lyricMark').onclick=$('lyricFinish').onclick=()=>{
      marking=!marking
      $('lyricStamp').firstElementChild.textContent=tr(stampHint)
      render()
      edit(false)
    }
    $('lyricReset').onclick=()=>act('clearMarks',true)
    $('lyricRemove').onclick=()=>{
      if(confirm)return act('remove',true)
      confirm=true
      $('lyricWarning').textContent=tr('Убрать эту версию текста из плеера?')
      $('lyricWarning').hidden=false
    }
    audio.addEventListener('seeking',()=>{stop();$('lyricLines').querySelectorAll('.releasing').forEach(w=>w.classList.remove('releasing'))})
    for(const ev of ['timeupdate','seeked','playing','pause','ratechange','ended'])audio.addEventListener(ev,()=>tick())
    for(const ev of ['durationchange','loadedmetadata'])audio.addEventListener(ev,()=>{
      if(!showing()||!loaded||!duration())return
      autoSearch()
      if(!marking&&visibleLines&&(!visibleLines.synced||visibleLines.approximate)){
        render()
        tick(true)
      }
    })
    // On minimal Linux desktops a bundled CJK face may arrive after the
    // first cue. Re-measure wrapped lines once the actual glyphs are ready.
    if(player.platform==='linux')document.fonts?.addEventListener('loadingdone',()=>tick(true,true))
    window.addEventListener('resize',()=>tick(true))
    window.addEventListener('wave-visibility',()=>surface.hidden()?stop():tick(true))
  }
  return {init,track,close,reflow:()=>tick(true,true)}
})()
