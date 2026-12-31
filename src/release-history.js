// Loaded on the first click. The desktop updater owns automatic checks.
function openReleaseHistory(latest,onRead){
  const dialog=$('releaseHistory'),list=$('releaseList'),status=$('historyStatus'),refresh=$('refreshHistory')
  if(dialog.open)return
  let closed=false,pending=false
  function message(key){
    status.hidden=!key
    status.textContent=key?tr(key):''
  }
  function draw(rows){
    const date=new Intl.DateTimeFormat(language(),{dateStyle:'long'})
    list.replaceChildren(...rows.map(row=>{
      const item=tag('article'),heading=tag('div','','line')
      const link=tag('button',tr('Открыть на GitHub'))
      link.insertAdjacentHTML('beforeend',icon('site'))
      link.setAttribute('aria-label',tr('Открыть на GitHub')+' · '+row.tag)
      link.onclick=async()=>{
        if(!await player.updates('history-link',row.tag).catch(()=>false)&&!closed)
          message('Не удалось открыть браузер. Проверьте браузер по умолчанию.')
      }
      heading.append(tag('b',row.tag),tag('time',date.format(row.date)),link)
      const notes=row.notes,points=tag('ul')
      const lines=notes[language()]||notes.en||notes.default||notes.ru||notes.ja||[tr('Подробности на странице релиза.')]
      for(const line of lines)points.append(tag('li',line))
      item.append(heading,points)
      return item
    }))
    onRead(rows.map(row=>row.tag))
  }
  async function update(){
    if(pending||closed)return
    pending=refresh.disabled=true
    message('Загрузка…')
    const rows=await player.updates('history').catch(()=>null)
    if(closed)return
    pending=refresh.disabled=false
    if(!rows?.length){
      message(list.childElementCount?'Не удалось обновить историю. Показаны сохранённые версии.':'Не удалось загрузить историю обновлений.')
      return
    }
    message()
    draw(rows)
    try{localStorage.releaseCache=JSON.stringify({time:Date.now(),rows})}catch{}
  }
  async function initial(){
    let cached
    try{cached=JSON.parse(localStorage.releaseCache)}catch{}
    if(Array.isArray(cached?.rows)&&cached.rows.length>0&&cached.rows.length<=12){
      try{
        draw(cached.rows)
        const age=Date.now()-cached.time
        if(age>=0&&age<6*3600000&&(!latest||cached.rows.some(row=>row.tag===latest)))return
      }catch{list.replaceChildren()}
    }
    if(!list.childElementCount){
      refresh.disabled=true
      const bundled=await player.updates('history-local').catch(()=>null)
      if(closed)return
      if(bundled?.length)draw(bundled)
    }
    await update()
  }
  dialog.onclose=()=>{
    closed=true
    if(pending)player.updates('history-cancel').catch(()=>{})
    list.replaceChildren()
    refresh.onclick=dialog.onclose=null
  }
  refresh.onclick=update
  refresh.disabled=false
  message()
  dialog.showModal()
  list.scrollTop=0
  initial()
}
