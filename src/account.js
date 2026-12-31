const account=(()=>{
  // A v0.8 lookup was public and cannot establish the signed-in identity.
  localStorage.removeItem('osuProfile')
  let owner=null,guest=null,syncing=false,searching=false,loggingIn=false
  let stats=JSON.parse(localStorage.listening||'{"tracks":{},"days":{},"modes":{}}')
  const progress=transport?.progress??listeningProgress(localStorage,p=>player.connect('listening-sync',p),audio)
  const identity=(action,value)=>player.identity(action,value).then(async result=>{
    if(result?.account?.id||action==='info'&&Number(localStorage.listeningOwner))await progress.prepare()
    return result
  }).catch(()=>({error:'failed'}))
  let state,dirty=false,previous=0,historyLimit=0,storageWarning=false
  const local=()=>filter==='profile'&&!$('landing').hidden
  function save(){
    if(!dirty)return
    try{
      progress.save(stats)
      dirty=storageWarning=false
    }catch{
      if(!storageWarning)toast(tr('Недостаточно места'))
      storageWarning=true
    }
  }
  function baseline(){
    if(!state)return
    state.now=performance.now()
    state.position=audio.currentTime
  }
  function reset(){
    state={seconds:0,counted:false}
    baseline()
  }
  // A repeat starts a new play for statistics, but continues the same history entry.
  function restartLoop(){
    const logged=state.logged
    reset()
    state.logged=logged
  }
  function tick(){
    if(!state||!current||current.source==='превью'||audio.paused||audio.seeking||!Number.isFinite(audio.duration))return
    if(audio.loop&&state.position>audio.duration-1&&audio.currentTime<1&&state.position>audio.currentTime)restartLoop()
    const sample=music.sample(state,audio.currentTime,performance.now(),audio.playbackRate,audio.duration)
    if(!sample)return
    scrobbler.tick(state,current,sample.seconds,audio.duration)
    music.record(stats,current,sample.seconds,sample.played,speed==='custom'?speeds.custom+'×':speed)
    progress.listened(sample.seconds)
    if(sample.played)progress.played()
    if(sample.played&&filter==='artist')shelf.updateArtistPlays()
    const newEntry=!state.logged&&(state.seconds>=2||sample.played)
    if(newEntry){
      state.logged=true
      journal.record(current)
    }
    dirty=true
    if(newEntry||sample.played||performance.now()-previous>5000){
      previous=performance.now()
      save()
      const profile=local()&&!guest&&(!historyLimit||newEntry)
      const mixes=(newEntry||sample.played)&&filter==='playlists'&&!shelf.personal()
      if((profile||mixes)&&!$('landing').matches(':focus-within')&&!document.querySelector(':popover-open,dialog[open]'))render(true)
    }
  }
  let lastCheck=0,checkedId,checkVersion=0,badgeState=false,inFlight=false
  let badgeTimer,badgeFailures=0
  let styleRequest,styleEditor,styleSave,styleTimer
  // Only watch our own visible account card. Never replace an open editor.
  function watchStyle(force=false){
    clearTimeout(styleTimer)
    if(document.hidden||!local()||guest||historyLimit||badgeState!==true||!styleEditor||!$('editProfileStyle')?.getClientRects().length)return
    if(force&&!styleSave&&!document.querySelector('dialog.profileStyle[open]'))styleEditor(true,true)
    styleTimer=setTimeout(()=>watchStyle(true),12000)
  }
  window.addEventListener('focus',()=>watchStyle(true))
  document.addEventListener('visibilitychange',()=>watchStyle(true))
  const ornaments=['neko','sakura','seraph','volt','headset','lunar','snowfall','candy','laurel','ace','diamond','orbitals','valentine','abyss','imp','sprite','bamboo','pixel']
  const frames=[...ornaments,'classic','orbit','prism','crown','aurora','pulse','eclipse','vinyl','halo','petal','comet','frost']
  const glows=['off','rose','ice','gold','mint','iris','ember','pearl']
  const motions=['still','shimmer','fade','spin','spectrum']
  let visibleStyle
  function decorate(hero,style){
    hero.dataset.frame=frames.includes(style?.frame)?style.frame:'classic'
    hero.classList.toggle('ornament',ornaments.includes(hero.dataset.frame))
    hero.dataset.glow=glows.includes(style?.glow)?style.glow:'off'
    hero.dataset.motion=motions.includes(style?.motion)?style.motion:'still'
    if(hero.classList.contains('stylePreview'))return
    visibleStyle?.disconnect()
    hero.classList.remove('motionVisible')
    if(hero.dataset.motion!=='still'){
      visibleStyle??=new IntersectionObserver(entries=>{
        for(const entry of entries){
          if(!entry.target.isConnected)visibleStyle.unobserve(entry.target)
          else entry.target.classList.toggle('motionVisible',entry.isIntersecting)
        }
      })
      visibleStyle.observe(hero)
    }
  }
  function readStyle(id){
    if(styleRequest?.id===id&&Date.now()-styleRequest.time<30000)return styleRequest.promise
    const promise=player.connect('profile-style',{id}).catch(()=>null)
    styleRequest={id,time:Date.now(),promise}
    return promise
  }
  function appearance(hero,id,reload){
    const storageKey='profileStyle:'+id
    const gear=tournaments.button('gear','Оформление профиля',edit)
    gear.id='editProfileStyle'
    gear.setAttribute('aria-haspopup','dialog')
    gear.hidden=true
    gear.disabled=styleSave?.id===id
    hero.insertBefore(gear,reload)
    let active=false,editor,revision=0
    styleEditor=(enabled,force=false)=>{
      if(force){
        if(!active||editor||styleSave||owner?.id!==id||!hero.isConnected)return
        if(styleRequest?.id===id&&Date.now()-styleRequest.time<1500)return
        styleRequest=null
      }
      if(active===enabled&&(!enabled||editor||styleSave||styleRequest?.id===id&&Date.now()-styleRequest.time<30000))return
      if(enabled&&!active)requestAnimationFrame(()=>watchStyle())
      const job=++revision
      active=enabled
      gear.hidden=!enabled
      if(!enabled){
        editor?.close()
        decorate(hero,null)
        styleRequest=null
        return
      }
      let saved
      try{saved=JSON.parse(localStorage[storageKey])}catch{}
      if(!force)decorate(hero,saved)
      const migrating=saved?.localOnly&&saved.id===id&&frames.includes(saved.frame)&&glows.includes(saved.glow)&&motions.includes(saved.motion||'still')
      const pending=migrating?player.connect('profile-style',{id,frame:saved.frame,glow:saved.glow,motion:saved.motion,initial:true}).catch(()=>null):readStyle(id)
      pending.then(style=>{
        if(!active||owner?.id!==id||!hero.isConnected||!style||job!==revision||editor)return
        if(style.supporter===false){refreshSupporter(true,true);return}
        if(style.supporter!==true)return
        if(migrating)styleRequest={id,time:Date.now(),promise:Promise.resolve(style)}
        const json=JSON.stringify({id,frame:style.frame,glow:style.glow,motion:style.motion||'still'})
        try{if(localStorage[storageKey]!==json)localStorage[storageKey]=json}catch{}
        if(hero.dataset.frame!==style.frame||hero.dataset.glow!==style.glow||hero.dataset.motion!==(style.motion||'still'))decorate(hero,style)
      })
    }
    function edit(){
      if(!active||editor||owner?.id!==id)return
      const panel=editor=tag('dialog','','profileStyle')
      panel.setAttribute('aria-label',tr('Оформление профиля'))
      function dismiss(){
        panel.onclose=null
        panel.close()
        hero.classList.remove('editingStyle')
        panel.remove()
        editor=null
      }
      const exit=tournaments.button('close','Закрыть',dismiss)
      exit.className='exit'
      const preview=tag('div','','profileHero stylePreview')
      for(const node of hero.querySelectorAll('.profileCover,.avatar,.identityLine')){
        const copy=node.cloneNode(true)
        copy.querySelector('[id]')?.removeAttribute('id')
        preview.append(copy)
      }
      const choices=[]
      let edited=false
      function paint(style){
        decorate(preview,style)
        for(const [button,key,value] of choices)
          button.setAttribute('aria-pressed',String(preview.dataset[key]===value))
      }
      panel.sync=()=>{if(!edited)paint(hero.dataset)}
      panel.append(tag('h2',tr('Оформление профиля')),exit,preview)
      for(const [key,title,values,labels] of [
        ['frame','Рамка аватара',frames],
        ['glow','Подсветка ника',glows,[tr('Выкл.')]],
        ['motion','Анимация профиля',motions,['Без движения','Перелив','Затухание','Вращение','Спектр'].map(tr)]]){
        const row=tag('div','','styleRow '+key)
        row.setAttribute('role','group')
        row.setAttribute('aria-label',tr(title))
        values.forEach((value,i)=>{
          const label=labels?.[i]||value[0].toUpperCase()+value.slice(1)
          const button=tag('button',key==='glow'&&i?'Aa':label,'styleSample')
          button.title=label
          button.setAttribute('aria-label',label)
          button.dataset[key]=value
          if(key==='frame'&&ornaments.includes(value)){
            button.classList.add('ornament')
            const face=tag('span','','frameThumb')
            const photo=hero.querySelector('.avatar img')
            if(photo)face.append(photo.cloneNode())
            else face.innerHTML=icon('user')
            button.prepend(face)
          }
          choices.push([button,key,value])
          button.onclick=()=>{
            edited=true
            paint({...preview.dataset,[key]:value})
          }
          row.append(button)
        })
        panel.append(tag('h3',tr(title)),row)
      }
      const reset=tag('button',tr('Сбросить'))
      reset.onclick=()=>{edited=true;paint(null)}
      const cancel=tag('button',tr('Отмена'))
      cancel.onclick=dismiss
      const save=tag('button',tr('Сохранить'),'primary')
      const actions=tag('div','','styleActions')
      actions.append(reset,cancel,save)
      const hint=tag('small',tr(surface.motionHint()),'styleMotionHint')
      hint.id='styleMotionHint'
      hint.setAttribute('role','status')
      panel.append(hint,actions)
      panel.sync()
      panel.onclose=dismiss
      save.onclick=async()=>{
        if(!active||owner?.id!==id||badgeState!==true)return
        if(styleSave?.id===id)return
        ++revision
        const {frame,glow,motion}=preview.dataset
        const style={id,frame,glow,motion}
        styleSave=style
        gear.disabled=true
        dismiss()
        decorate(hero,style)
        // A redraw or restart during the request must retain the user's choice.
        let stored=false
        try{localStorage[storageKey]=JSON.stringify({...style,localOnly:true});stored=true}catch{}
        styleRequest={id,time:Date.now(),promise:Promise.resolve(null)}
        const result=await player.connect('profile-style',style).catch(()=>null)
        if(styleSave!==style)return
        styleSave=null
        if(owner?.id!==id)return
        const currentGear=$('editProfileStyle')
        if(currentGear)currentGear.disabled=false
        const synced=result?.supporter===true&&result.frame===frame&&result.glow===glow&&(result.motion||'still')===motion
        if(synced){
          try{localStorage[storageKey]=JSON.stringify(style)}catch{}
          styleRequest={id,time:Date.now(),promise:Promise.resolve(result)}
        }
        if(result?.supporter===false)refreshSupporter(true,true)
        if(badgeState!==true)return
        if(!stored&&!synced)return toast(tr('Недостаточно места'))
        toast(tr(synced?'Оформление сохранено':'Сохранено только на этом устройстве'))
      }
      hero.classList.add('editingStyle')
      hero.after(panel)
      panel.showModal()
    }
  }
  const awards=[
    [1,'repeatAward','On Repeat','on-repeat','100 полных прослушиваний без перемотки'],
    [2,'wysiAward','WYSI · When You See It','wysi','727 прослушиваний, включая повторы'],
    [4,'newYearAward','Happy New Year 2027','new-year-2027','Войдите и слушайте музыку суммарно 15 минут с 30 декабря 2026 по 1 января 2027 включительно (UTC)']
  ]
  function showAward(){
    const {badges=0,enabled=false,status}=progress.state?.()||{}
    const toggle=$('listeningSync')
    toggle.checked=owner?enabled:localStorage.listeningSyncDefault!=='off'
    toggle.disabled=false
    $('listeningSyncHint').textContent=tr(!owner?'Для новых аккаунтов на этом ПК. До входа данные остаются на устройстве.':
      enabled?'В аккаунте сохраняются значки, названия треков и статистика прослушиваний.':
      'Новые прослушивания остаются на этом ПК. Копия в аккаунте сохраняется.')
    for(const [bit,id,label,,condition] of awards){
      if($(id))$(id).hidden=!(badges&bit)
      const row=$(id+'Rule')
      if(!row)continue
      const earned=!!(badges&bit),secret=!earned&&bit!==4
      row.classList.toggle('earned',earned)
      row.classList.toggle('mystery',secret)
      row.title=secret?'???':label+' · '+tr(condition)
      row.setAttribute('aria-label',row.title)
    }
    const button=$('syncListening')
    if(!button)return
    button.textContent=tr(enabled?'Отключить синхронизацию':'Включить синхронизацию')
    button.setAttribute('aria-pressed',String(enabled))
    $('listeningStatus').textContent=tr(({saved:'Статистика сохранена',syncing:'Синхронизация…',pending:'Ожидает синхронизации',
      restoring:'Проверяем сохранённую статистику…',restored:'Прогресс восстановлен. Синхронизация включена.',
      login:'Войдите через сайт osu!wave для синхронизации',storage:'Недостаточно места',
      limit:'Превышен лимит облачного хранения',offline:'Сервер недоступен. Прогресс сохранён на устройстве.'})[status]||'Только на этом устройстве')
  }
  function drawProgress(root){
    const panel=tag('details','','listeningProgress')
    panel.open=progressOpen
    panel.ontoggle=()=>{if(panel.isConnected)progressOpen=panel.open}
    panel.append(tag('summary',tr('Достижения и синхронизация')))
    const strip=tag('div','','awardStrip')
    for(const [,id,,file] of awards){
      const row=tag('span','','awardRule'),image=new Image()
      row.id=id+'Rule'
      row.tabIndex=0
      row.setAttribute('role','img')
      image.src='assets/'+file+'.svg'
      image.alt=''
      row.append(image)
      strip.append(row)
    }
    panel.append(strip)
    panel.append(tag('p',tr('Синхронизировать значки, названия треков и статистику с аккаунтом osu!wave. Аудио и пути к файлам остаются на устройстве.')))
    const sync=tag('button','','linkProfile'),status=tag('small')
    sync.id='syncListening'
    status.id='listeningStatus'
    status.setAttribute('role','status')
    sync.onclick=()=>setListeningSync(!progress.state().enabled)
    panel.append(sync,status)
    root.append(panel)
    showAward()
  }
  let progressOpen=false
  function setListeningSync(enabled){
    if(!owner){
      localStorage.listeningSyncDefault=enabled?'on':'off'
      showAward()
      return
    }
    save()
    progress.enable(enabled)
  }
  function showSupporter(){
    $('supportBadge').hidden=badgeState!==true
    styleEditor?.(badgeState===true)
    const badge=$('profileSupporter')
    if(!badge)return
    badge.hidden=badgeState!==true
    const message=$('supportMessage')
    message.hidden=badgeState!=='login'&&badgeState!=='offline'
    message.textContent=badgeState==='login'?tr('Для проверки Supporter войдите в osu!wave заново.'):
      badgeState==='offline'?tr('Не удалось проверить Supporter. Обновите профиль.'):''
  }
  function scheduleSupporter(){
    clearTimeout(badgeTimer)
    if(!owner||document.hidden||inFlight||badgeState==='login')return
    // Let a temporary service challenge expire, then back off. Never poll a hidden window.
    const delay=badgeFailures?Math.min(240000,35000*2**Math.min(badgeFailures-1,3)):240000
    badgeTimer=setTimeout(()=>refreshSupporter(false,true),Math.max(0,lastCheck+delay-Date.now()))
  }
  document.addEventListener('visibilitychange',scheduleSupporter)
  async function refreshSupporter(explicit=false,recheck=false){
    if(checkedId!==owner?.id){
      clearTimeout(badgeTimer)
      badgeFailures=0
      checkedId=owner?.id
      checkVersion++
      lastCheck=0
      inFlight=badgeState=false
      showSupporter()
    }
    if(!owner||inFlight||(!recheck&&Date.now()-lastCheck<(explicit?2000:30000)))return
    const job=++checkVersion
    clearTimeout(badgeTimer)
    lastCheck=Date.now()
    inFlight=true
    const result=await player.connect('supporter').catch(()=>'offline')
    if(job!==checkVersion)return
    inFlight=false
    badgeState=result===true||result==='login'||result==='offline'?result:false
    badgeFailures=badgeState==='offline'?badgeFailures+1:0
    scheduleSupporter()
    showSupporter()
  }
  window.addEventListener('focus',()=>refreshSupporter(local()&&!guest))
  function updateMenu(){
    save()
    const previous=localStorage.listeningOwner
    stats=progress.select(owner?.id,stats)
    window.dispatchEvent(new CustomEvent('wave-library-owner',{detail:{previous}}))
    showAward()
    if(checkedId!==owner?.id){styleRequest=null;styleEditor=null;styleSave=null}
    refreshSupporter()
    $('profileName').textContent=owner?.username||tr('Профиль')
    $('profileMenu').title=owner?.username||tr('Профиль')
    $('signIn').hidden=!!owner
    $('signOut').hidden=!owner
    const avatar=$('smallAvatar')
    if(owner?.avatar?.startsWith('https://a.ppy.sh/')){
      if(avatar.querySelector('img')?.src===owner.avatar)return
      const img=new Image()
      img.alt=''
      const profile=owner
      avatar.innerHTML=icon('user')
      img.onload=()=>{if(owner===profile)avatar.replaceChildren(img)}
      img.onerror=()=>{
        if(owner!==profile)return
        const fallback='https://a.ppy.sh/'+profile.id
        if(Number.isSafeInteger(profile.id)&&profile.id>0&&img.src!==fallback)img.src=fallback
      }
      img.src=owner.avatar
    }else avatar.innerHTML=icon('user')
  }
  function visit(person=null,history=false){
    historyLimit=history?50:0
    guest=person
    if(!guest&&!history){if(!styleSave)styleRequest=null;refreshSupporter(true)}
    shelf.navigate('profile')
  }
  async function disconnect(){
    save()
    const result=await identity('logout')
    if(result?.error)return toast(tr('Не удалось выйти'))
    roomSession?.stop()
    owner=null
    roomSession?.friends?.({state:'off'})
    retryStorage=false
    clearTimeout(storageTimer)
    updateMenu()
    visit()
  }
  async function refresh(manual){
    if(manual){styleRequest=null;refreshSupporter(true,true);save();progress.sync()}
    if(syncing||!owner)return
    syncing=true
    const old=owner
    if(local())render(true)
    const result=await identity('refresh')
    syncing=false
    if(owner!==old)return
    if(result?.account){
      owner=result.account
      updateMenu()
      if(manual)toast(tr('Профиль обновлён'))
    }else if(manual)toast(tr('Проверьте ник и соединение. Профиль не удалось загрузить.'))
    if(local())render(true)
  }
  function search(){
    $('linkStatus').textContent=''
    $('connect').showModal()
    $('username').select()
  }
  function connected(profile){
    owner=profile
    updateMenu()
    visit()
    toast(tr('Вход выполнен')+' · '+profile.username)
    refresh(false)
  }
  let retryStorage=false,storageTimer,attempts=0
  function checkStorage(result){
    retryStorage=!!result?.temporary
    if(retryStorage){
      toast(tr('Разблокируйте хранилище ключей, чтобы сохранить вход.'))
      attempts=0
      scheduleRestore()
    }
  }
  function scheduleRestore(){
    clearTimeout(storageTimer)
    if(retryStorage&&attempts<3)storageTimer=setTimeout(restoreLogin,[1500,5000,15000][attempts++])
  }
  async function restoreLogin(){
    if(!retryStorage||loggingIn)return
    const result=await identity('info').catch(()=>null)
    if(!result||loggingIn||!retryStorage)return
    retryStorage=!!result.temporary
    scheduleRestore()
    if(!owner&&result.account)connected(result.account)
  }
  window.addEventListener('focus',restoreLogin)
  async function signIn(){
    if(loggingIn){await identity('resume');return}
    loggingIn=true
    if(local())render(true)
    const result=await identity('site')
    loggingIn=false
    if(!result?.account){
      if(local())render(true)
      const error=tr(({port:'Порт 42819 занят. Закройте вторую копию плеера.',browser:'Не удалось открыть браузер. Проверьте браузер по умолчанию.',cancelled:'Время ожидания истекло или вход отменён.'})[result?.error]||'Войти не удалось. Попробуйте ещё раз.')
      toast(error)
      return error
    }
    connected(result.account)
    checkStorage(result)
  }
  function oauth(){
    if(loggingIn)return
    $('authStatus').textContent=''
    $('oauthSetup').hidden=false
    $('signin').showModal()
  }
  function init(){
    $('listeningSync').onchange=e=>setListeningSync(e.target.checked)
    $('cancelClear').onclick=()=>$('clearHistory').close()
    $('confirmClear').onclick=()=>{
      $('clearHistory').close()
      if(journal.clear()){historyLimit=0;render()}
    }
    const menu=$('profileActions')
    $('profileMenu').onclick=()=>{
      const rect=$('profileMenu').getBoundingClientRect()
      menu.style.left=Math.max(8,rect.right-252)+'px'
    }
    for(const [id,action] of Object.entries({goHome:()=>visit(),goHistory:()=>visit(null,true),findUser:search,
      osuHome:()=>player.window('osu'),privacyButton:()=>$('privacy').showModal(),signIn,signOut:disconnect})){
      $(id).onclick=()=>{menu.hidePopover();action()}
    }
    $('oauthAlternative').onclick=()=>{$('privacy').close();oauth()}
    $('authPrivacy').onclick=()=>$('privacy').showModal()
    $('policy').onclick=()=>identity('policy')
    $('register').onclick=()=>identity('register')
    $('loopback').onclick=()=>$('loopback').select()
    $('connect').querySelector('form').onsubmit=async e=>{
      e.preventDefault()
      if(searching)return
      searching=true
      $('linkStatus').textContent=tr('Синхронизация…')
      const result=await player.profile($('username').value).catch(()=>null)
      searching=false
      if(!$('connect').open)return
      if(!result){
        $('linkStatus').textContent=tr('Проверьте ник и соединение. Профиль не удалось загрузить.')
        return
      }
      $('connect').close()
      visit(result)
    }
    $('signin').onclose=()=>{
      $('clientSecret').value=''
      if(loggingIn)identity('cancel')
    }
    $('signin').querySelector('form').onsubmit=async e=>{
      e.preventDefault()
      if(loggingIn)return
      loggingIn=true
      $('authStatus').textContent=tr('Подтвердите вход в браузере. Для отмены закройте окно.')
      $('oauthSetup').hidden=true
      const result=identity('login',{id:$('clientId').value.trim(),secret:$('clientSecret').value.trim()})
      $('clientSecret').value=''
      const data=await result
      loggingIn=false
      if(!data?.account){
        $('oauthSetup').hidden=false
        $('authStatus').textContent=tr(({client:'Проверьте Client ID, Client Secret и адрес возврата.',denied:'Вход отменён',
          cancelled:'Время ожидания истекло или вход отменён.',port:'Локальный порт 42819 занят.'})[data?.error]||'Войти не удалось. Попробуйте ещё раз.')
        return
      }
      $('signin').close()
      connected(data.account)
      checkStorage(data)
    }
    identity('info').then(result=>{
      $('loopback').value=result?.redirect||''
      checkStorage(result)
      owner=result?.account
      updateMenu()
      if(owner&&player.hasFriendInvite?.())roomSession?.friends()
      if(local())render(true)
      if(owner&&Date.now()-owner.updated>86400000)refresh(false)
    })
    audio.addEventListener('repeatwon',()=>{showAward();toast('On Repeat · '+tr('100 полных прослушиваний без перемотки'))})
    audio.addEventListener('progresschange',showAward)
    audio.addEventListener('progressrestored',()=>{
      if(local()&&!guest&&!historyLimit&&!document.querySelector('dialog[open]'))render(true)
    })
    audio.addEventListener('repeatstorageerror',()=>toast(tr('Недостаточно места')))
    audio.addEventListener('seeking',()=>{
      if(audio.loop&&state?.position>audio.duration-1&&audio.currentTime<0.15)restartLoop()
      else baseline()
    })
    for(const event of ['playing','seeked','ratechange'])audio.addEventListener(event,baseline)
    audio.addEventListener('timeupdate',tick)
    audio.addEventListener('pause',save)
    window.addEventListener('beforeunload',save)
  }
  function duration(seconds){
    const value=(n,unit)=>new Intl.NumberFormat(language(),{style:'unit',unit,unitDisplay:'short'}).format(n)
    if(seconds<60)return value(Math.floor(seconds),'second')
    const m=Math.floor(seconds/60)
    if(m<60)return value(m,'minute')
    return value(Math.floor(m/60),'hour')+' '+value(m%60,'minute')
  }
  function drawHistory(root){
    const history=journal.history()
    const full=historyLimit>0
    const header=tag('div','','historyHeading')
    if(full){
      header.append(tournaments.button('back','Вернуться в профиль',()=>visit()),tag('h2',tr('История')))
      const clear=tag('button',tr('Очистить'))
      clear.id='clearLog'
      clear.disabled=!history.length
      clear.onclick=()=>$('clearHistory').showModal()
      header.append(clear)
    }else{
      const more=tag('button',tr('Вся история'))
      more.id='showHistory'
      more.insertAdjacentHTML('beforeend',icon('chevron'))
      more.onclick=()=>visit(null,true)
      header.append(tag('h3',tr('Недавно слушал')),more)
    }
    root.append(header)
    if(!history.length)return root.append(tag('p',tr('Здесь появятся треки с диска после двух секунд воспроизведения.')))
    let day
    // Keep repeated plays distinct so the chosen occurrence starts at the right position.
    const tracks=history.map(entry=>{
      const t=journal.resolve(entry)
      return t&&{...t}
    })
    const playable=tracks.filter(t=>t&&!journal.hidden(t))
    for(const [index,entry] of history.slice(0,historyLimit||3).entries()){
      const date=new Date(entry.when)
      if(full&&day!==music.day(date)){
        day=music.day(date)
        root.append(tag('h3',date.toLocaleDateString(language(),{dateStyle:'long'}),'historyDay'))
      }
      const t=tracks[index],muted=t&&journal.hidden(t)
      const row=tag('button','','ranking historyTrack')
      const thumb=tag('span','','thumb'),meta=tag('div','','meta')
      if(t?.cover){
        const img=new Image()
        img.alt=''
        img.loading='lazy'
        img.src=t.cover
        img.onerror=()=>img.remove()
        thumb.append(img)
      }
      const stamp=date.toLocaleTimeString(language(),{hour:'2-digit',minute:'2-digit'})
      const reason=muted?'Трек скрыт':!t?'Нет на диске':''
      meta.append(tag('div',music.title(t||entry)),tag('small',[music.artist(t||entry),tr(reason)].filter(Boolean).join(' · ')))
      row.append(thumb,meta,tag('small',stamp))
      row.title=date.toLocaleString(language())
      row.disabled=!!reason
      row.onclick=()=>startList(playable,t)
      root.append(row)
    }
    if(full&&history.length>historyLimit){
      const more=tag('button',tr('Показать ещё'),'moreHistory')
      more.onclick=()=>{historyLimit+=50;render(true)}
      root.append(more)
    }
  }
  function supporterBadge(){
    const badge=tag('span','','verifiedSupport')
    badge.innerHTML=icon('heart')
    badge.title='osu!wave Supporter'
    badge.setAttribute('role','img')
    badge.setAttribute('aria-label',badge.title)
    return badge
  }
  function draw(root,open){
    clearTimeout(styleTimer)
    styleEditor=null
    if(!guest&&historyLimit)return drawHistory(root)
    const profile=guest||owner
    const bar=tag('div','','profileNav')
    const home=tag('button',tr('Мой профиль'),guest?'':'active')
    home.onclick=()=>visit()
    const find=tag('button',tr('Поиск игроков'),guest?'active':'')
    find.insertAdjacentHTML('afterbegin',icon('search'))
    find.onclick=search
    bar.append(home,find,tournaments.button('shield','Данные и подключения',()=>$('privacy').showModal()))
    root.append(bar)
    const hero=tag('div','','profileHero')
    if(profile?.banner){
      const cover=new Image()
      cover.className='profileCover'
      cover.alt=''
      cover.src=profile.banner
      cover.onerror=()=>cover.remove()
      hero.append(cover)
    }
    const avatar=tag('div','','avatar')
    avatar.innerHTML=icon('user')
    if(profile){
      const photo=new Image()
      photo.alt=''
      photo.src=profile.avatar
      photo.onload=()=>avatar.replaceChildren(photo)
    }
    const name=tag('div','','identity')
    const line=tag('div','','identityLine')
    line.append(tag('h2',profile?.username||tr('Мой профиль')))
    name.append(line)
    hero.append(avatar,name)
    if(guest){
      name.append(tag('small',tr('Публичный профиль')))
      if(owner)readStyle(profile.id).then(style=>{
        if(!hero.isConnected||guest!==profile||style?.supporter!==true)return
        decorate(hero,style)
        line.append(supporterBadge())
      })
      hero.append(tournaments.button('site','Открыть на osu!',()=>identity('visit',profile.id)))
    }else if(profile){
      const badge=supporterBadge()
      badge.id='profileSupporter'
      badge.hidden=true
      line.append(badge)
      const earned=tag('div','','profileAwards')
      for(const [bit,id,label,file,condition] of awards){
        const award=new Image()
        award.id=id
        award.alt=label
        award.title=label+' · '+tr(condition)
        award.hidden=!(progress.state().badges&bit)
        award.src='assets/'+file+'.svg'
        earned.append(award)
      }
      name.append(earned)
      const message=tag('div','','profileSupporter')
      message.id='supportMessage'
      message.setAttribute('role','status')
      name.append(message)
      const updated=new Date(profile.updated).toLocaleString(language(),{dateStyle:'short',timeStyle:'short'})
      name.append(tag('small',syncing?tr('Синхронизация…'):profile.updated?tr('Обновлено')+' '+updated:tr('Войти удалось. Обновите подборки.')))
      const reload=tournaments.button('refresh','Обновить профиль',()=>refresh(true))
      const unlink=tournaments.button('unlink','Выйти из osu!wave',disconnect)
      reload.disabled=syncing
      hero.append(reload,unlink)
      appearance(hero,profile.id,reload)
    }else{
        const link=tag('button',tr(loggingIn?'Вернуться к входу':'Войти через osu!'),'linkProfile')
      link.onclick=signIn
      name.append(link)
    }
    root.append(hero)
    if(!guest&&profile)showSupporter()
    if(profile){
      const links=tag('div','','osuLists')
      for(const [name,shape,songs] of [['Избранное osu!','heart',profile.favorites],['Часто играемые','cup',profile.played]]){
        const b=tag('button',tr(name))
        b.insertAdjacentHTML('afterbegin',icon(shape))
        b.append(tag('span',String(songs.length)))
        b.onclick=()=>open({name,songs})
        links.append(b)
      }
      root.append(links)
    }
    if(guest){
      const resolve=music.index(all)
      const list=guest.played.map(resolve).filter(t=>t&&!journal.hidden(t))
      root.append(tag('h3',tr('Часто играемые')))
      for(const row of list.slice(0,10)){
        const button=tag('button','','ranking')
        const image=new Image()
        image.className='thumb'
        image.alt=''
        if(row.cover)image.src=row.cover
        image.onerror=()=>image.remove()
        const meta=tag('div','','meta')
        meta.append(tag('div',music.title(row)),tag('small',music.artist(row)))
        button.append(image,meta,tag('small',tr(row.source)),tag('b','×'+row.ref.count))
        button.onclick=()=>startList(list,row)
        root.append(button)
      }
      if(!list.length)root.append(tag('p',tr('Треков не найдено')))
      return
    }
    if(owner)drawProgress(root)
    const totals=progress.combined(stats,false)
    const songs=journal.totals(totals).sort((a,b)=>b.plays-a.plays||b.time-a.time)
    const total=songs.reduce((n,t)=>n+t.time,0)
    const plays=songs.reduce((n,t)=>n+t.plays,0)
    const number=n=>n.toLocaleString(language())
    const summary=tag('div','','totals')
    for(const [label,value] of [['Время прослушивания',duration(total)],['Прослушивания',number(plays)],['Треки',number(songs.length)]]){
      const field=tag('div')
      field.append(tag('b',value),tag('small',tr(label)))
      summary.append(field)
    }
    root.append(summary)
    if(total>0||wrapped.has2026(totals)){
      const recap=tag('button',wrapped.has2026(totals)?'osu!wave Wrapped 2026':'osu!wave Wrapped')
      recap.id='wrappedButton'
      recap.insertAdjacentHTML('afterbegin','<svg viewBox="0 0 36 28" aria-hidden="true"><path d="M2 14h2m4-6v12m5-16v20m5-14v8m5-15v22m5-18v14m5-9v4" stroke="currentColor" fill="none" stroke-width="2.6" stroke-linecap="round"/></svg>')
      recap.insertAdjacentHTML('beforeend',icon('chevron'))
      recap.onclick=()=>wrapped.open(progress.combined(stats),journal,duration)
      root.append(recap)
    }
    drawHistory(root)
    const days=Array.from({length:7},(_,i)=>{
      const date=new Date()
      date.setDate(date.getDate()-6+i)
      return {date,time:totals.days[music.day(date)]||0}
    })
    const highest=Math.max(1,...days.map(d=>d.time))
    const graph=tag('div','','listeningGraph')
    const label=tag('h3',tr('За 7 дней'))
    label.append(tag('span',duration(days.reduce((n,d)=>n+d.time,0))))
    const bars=tag('div','','days')
    for(const {date,time} of days){
      const col=tag('div'),bar=tag('i')
      col.title=date.toLocaleDateString(language())+' · '+duration(time)
      bar.style.height=Math.round(51*time/highest)+'px'
      col.append(bar,tag('small',date.toLocaleDateString(language(),{weekday:'short'})))
      bars.append(col)
    }
    graph.append(label,bars)
    root.append(graph)
    const modes=Object.entries(totals.modes).sort((a,b)=>b[1]-a[1])
    const favorite=songs.find(t=>music.contains(fav,journal.resolve(t)||t))
    if(modes.length){
      const artists=new Map()
      for(const t of songs)if(t.artist)artists.set(t.artist,(artists.get(t.artist)||0)+t.time)
      const best=[...artists].sort((a,b)=>b[1]-a[1])[0]
      const details=tag('div','','facts')
      const mode=modes[0][0]
      for(const [label,value] of [['Исполнитель',best?.[0]],['Любимый режим',mode==='nm'?'1×':mode.toUpperCase()],['В топе любимых',favorite?.title]]){
        if(!value)continue
        const line=tag('div')
        line.append(tag('small',tr(label)),tag('b',value))
        line.title=value
        details.append(line)
      }
      root.append(details)
    }
    root.append(tag('h3',tr('Чаще всего слушаю')))
    const resolve=music.index(all)
    if(!songs.length)root.append(tag('p',tr('Включите полный трек. Здесь появится ваша история прослушивания.')))
    const playable=songs.map(resolve).filter(t=>t&&!journal.hidden(t))
    for(const row of songs.slice(0,20)){
      const track=resolve(row)
      const button=tag('button','','ranking')
      const thumb=tag('span','','thumb')
      if(track?.cover){
        const img=new Image()
        img.alt=''
        img.src=track.cover
        img.onerror=()=>img.remove()
        thumb.append(img)
      }
      const meta=tag('div','','meta')
      meta.append(tag('div',music.title(track||row)),tag('small',music.artist(track||row)))
      button.append(thumb,meta,tag('small',duration(row.time)),tag('b','×'+number(row.plays)))
      button.disabled=!track||journal.hidden(track)
      if(track&&journal.hidden(track))button.title=tr('Трек скрыт')
      button.onclick=()=>startList(playable,track)
      root.append(button)
    }
    root.append(tag('p',tr('Прослушивание засчитывается через 30 секунд или половину короткого трека. Превью не учитываются.')))
  }
  function counts(){
    const plays=new Map()
    for(const row of Object.values(progress.combined(stats,false).tracks)){
      const t=journal.resolve(row)
      if(t&&row.plays>0)plays.set(t.audio,(plays.get(t.audio)||0)+row.plays)
    }
    return plays
  }
  progress.summary=(id,combined)=>{
    if(owner?.id!==id||!Number.isSafeInteger(owner.updated)||!all.length)return
    const songs=journal.totals(combined)
    let plays=0,time=0
    for(const song of songs){plays+=song.plays||0;time+=song.time||0}
    return [Date.now(),owner.updated,owner.favorites?.length??0,owner.played?.length??0,plays,Math.round(time),songs.length]
  }
  function phoneProfile(id){
    if(!owner||owner.id!==id)return null
    const totals=journal.totals(progress.combined(stats,false))
    const recent=[]
    for(const entry of journal.history()){
      const song=journal.resolve(entry)
      if(song&&!journal.hidden(song))recent.push([song.audio,entry.when])
    }
    return {id,badges:progress.state().badges,updated:owner.updated,tracks:totals.length,
      seconds:totals.reduce((n,t)=>n+t.time,0),plays:totals.reduce((n,t)=>n+t.plays,0),
      favorites:owner.favorites?.length,played:owner.played?.length,recent,banner:owner.banner}
  }
  return {phoneProfile,draw,init,reset,tick,save,updateMenu,counts,owner:()=>owner,signIn,mixes:()=>journal.mixes(progress.combined(stats,false)),
    handoff(){tick();save();return {stats,play:state}},
    resume(play){state=play;baseline()}}
})()
