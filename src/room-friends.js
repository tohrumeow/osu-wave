// Loaded on the first signed-in room view in Desktop Preview.
function createRoomFriends({mode,code,join}){
  const area=$('roomFriends'),toggle=$('roomInviteFriends'),picker=$('friendPicker')
  const rows=$('friendRows'),search=$('friendSearch'),popup=$('friendOffer')
  const connection=$('friendConnect'),off=$('friendOff'),status=$('friendStatus')
  const messages={
    opening:'Соединяемся…',authorizing:'Разрешите доступ к друзьям osu! в браузере…',
    loading:'Загружаем друзей…',denied:'Доступ не предоставлен. Можно войти по коду.',
    unavailable:'Приглашения сейчас недоступны. Используйте код комнаты.',
    unconfigured:'Сервис приглашений Preview пока не подключён. Используйте код комнаты.',
    account:'Войдите в браузере в тот же аккаунт osu!, что и в плеере.',
    port:'Завершите другой вход через osu! и повторите попытку.',
    browser:'Не удалось открыть браузер. Проверьте браузер по умолчанию.',
    duplicate:'Приглашения уже включены в другом окне osu!wave.',
    expired:'Время ожидания истекло. Попробуйте ещё раз.',
    declined:'Друг отклонил приглашение.',accepted:'Приглашение принято. Ждём подключения…',
    closed:'Приглашение отменено.',limit:'Подождите несколько секунд перед новым приглашением.'
  }
  let state={state:'off'},expanded=false,page=0,revision=0,offer,refreshTimer
  const invoke=(action,value)=>player.friendInvites(action,value).catch(()=>({state:'off',result:'unavailable'}))
  function avatar(person){
    const face=document.createElement('span')
    face.className='friendAvatar'
    face.textContent=person.username.slice(0,1).toUpperCase()
    const img=new Image()
    img.alt=''
    img.referrerPolicy='no-referrer'
    img.onload=()=>face.replaceChildren(img)
    img.src='https://a.ppy.sh/'+person.id
    return face
  }
  function showOffer(next){
    if(!next||mode()!=='idle'){
      if(popup.open)popup.close()
      offer=null
      $('friendFace').replaceChildren()
      $('friendName').textContent=''
      return
    }
    if(next.key!==offer?.key){
      $('friendFace').replaceChildren(avatar(next))
      $('friendName').textContent=next.username
      $('friendPrivacy').textContent=tr('Ведущий увидит ваш ник и ID после принятия приглашения. При прямом соединении он может видеть ваш IP.')
    }
    offer=next
    $('friendAccept').disabled=!!next.accepted
    if(!popup.open)popup.showModal()
  }
  function collapse(){
    clearTimeout(refreshTimer)
    revision++
    expanded=false
    page=0
    search.value=''
    rows.replaceChildren()
    picker.hidden=true
    toggle.setAttribute('aria-expanded','false')
  }
  function draw(data){
    const fragment=document.createDocumentFragment()
    for(const f of data.rows){
      const item=document.createElement('li'),text=document.createElement('div')
      const name=document.createElement('b'),detail=document.createElement('small')
      name.textContent=f.username
      detail.textContent=tr(f.available?'В osu!wave':f.online?'В сети в osu!':'Недоступен в osu!wave')
      if(f.available)detail.className='friendOnline'
      text.append(name,detail)
      const action=document.createElement('button')
      const pending=data.outgoing===f.id
      action.textContent=tr(pending?'Отмена':'Пригласить')
      action.disabled=!pending&&(!f.available||!!data.outgoing)
      action.setAttribute('aria-label',action.textContent+' · '+f.username)
      if(!pending&&!f.available)action.title=tr('Друг должен включить приглашения в Listen Together.')
      action.onclick=()=>{
        if(mode()!=='hosting'||!expanded)return
        action.disabled=true
        call(pending?'cancel':'offer',pending?undefined:{id:f.id,code:code()})
      }
      item.append(avatar(f),text,action)
      fragment.append(item)
    }
    rows.replaceChildren(fragment)
    page=data.page
    $('friendEmpty').hidden=!!data.total
    $('friendEmpty').textContent=data.total?'':tr(search.value.trim()?'Нет друзей с таким ником':'Список друзей osu! пуст.')
    $('friendPages').hidden=data.pages<2
    $('friendPrev').disabled=page===0
    $('friendNext').disabled=page+1>=data.pages
    $('friendPage').textContent=(page+1)+' / '+data.pages
  }
  function list(){
    clearTimeout(refreshTimer)
    const ticket=++revision
    if(!expanded||state.state!=='ready'||mode()!=='hosting')return
    invoke('list',{query:search.value,page}).then(data=>{
      if(ticket!==revision||!expanded)return
      if(data.rows)draw(data)
      else apply(data)
    })
  }
  function apply(data){
    const owner=account.owner()?.id
    const signed=!!owner&&(!data.owner||data.owner===owner)
    if(!signed)data={state:'off'}
    state=data
    const hosting=mode()==='hosting',ready=data.state==='ready'
    const loading=!ready&&data.state!=='off'
    area.hidden=!signed||mode()==='busy'
    toggle.hidden=!hosting
    toggle.disabled=loading
    off.hidden=!(loading||ready)
    off.textContent=tr(loading?'Отмена':'Отключить')
    connection.hidden=hosting||ready||loading
    $('friendHelp').hidden=loading||ready
    status.textContent=tr(messages[data.result]||messages[data.state]||
      (data.outgoing?'Приглашение отправлено. Ждём ответа…':
        ready?(hosting?'Пригласить можно взаимного друга со статусом «В osu!wave».':'Приглашения от взаимных друзей включены на этот сеанс.'):''))
    status.hidden=!status.textContent
    if(!hosting||data.state==='off')collapse()
    picker.hidden=!expanded||!ready
    toggle.setAttribute('aria-expanded',String(!picker.hidden))
    if(!picker.hidden)list()
    showOffer(data.incoming)
  }
  async function call(action,value){
    const ticket=++revision
    const data=await invoke(action,value)
    if(ticket===revision)apply(data)
  }
  function update(data){
    if(!data)return call('state')
    const accepted=offer?.key===data.key&&offer?.accepted&&data.owner===account.owner()?.id
    revision++
    apply(data)
    if(accepted&&mode()==='idle'&&waveRoom.validCode(data.join))join(data.join)
  }
  function sync(){
    if(mode()!=='hosting')collapse()
    apply(state)
    call('mode',mode())
  }
  toggle.onclick=()=>{
    if(expanded)return collapse()
    expanded=true
    if(state.state==='ready'){
      apply(state)
      search.focus()
    }else call('connect',mode())
  }
  connection.onclick=()=>call('connect',mode())
  off.onclick=()=>call('off')
  search.oninput=()=>{
    page=0
    revision++
    clearTimeout(refreshTimer)
    refreshTimer=setTimeout(list,90)
  }
  $('friendPrev').onclick=()=>{page--;list()}
  $('friendNext').onclick=()=>{page++;list()}
  $('friendDecline').onclick=()=>{if(offer)call('decline',offer.key)}
  popup.oncancel=e=>{e.preventDefault();$('friendDecline').click()}
  $('friendAccept').onclick=()=>{
    if(!offer||offer.accepted)return
    $('friendAccept').disabled=true
    offer.accepted=true
    call('accept',offer.key)
  }
  return {update,sync,collapse}
}
