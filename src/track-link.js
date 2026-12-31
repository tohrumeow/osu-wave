// Local playback only. A link can name a public map, never a file, account or remote asset.
const trackLink=(()=>{
  const rates={nm:1,ht:.75,dt:1.5,nc:1.5,dc:.75}
  const valid=n=>Number.isSafeInteger(n)&&n>0&&n<=2147483647
  const prefix='osuwave://track/'
  function ref(track){
    const t=track?.pool?.setId?track.pool:track?.ref?.setId?track.ref:track
    if(!valid(t?.setId))return
    const mapId=t.mapId||(t.setId===track.setId?track.mapId:0)
    return {setId:t.setId,mapId:valid(mapId)?mapId:0}
  }
  function encode({setId,mapId,time,mod}={}){
    if(!valid(setId)||mapId!=null&&mapId!==0&&!valid(mapId))return
    const fields=[]
    if(time!==undefined){
      if(!Number.isInteger(time)||time<0||time>345599)return
      fields.push('t='+time)
    }
    if(mod){
      if(mod.id==='custom'){
        const rate=Math.round(mod.rate*100)
        if(!Number.isFinite(mod.rate)||rate<25||rate>200||typeof mod.keep!=='boolean')return
        fields.push('mod=custom-'+rate+'-'+Number(mod.keep))
      }else if(typeof mod.id==='string'&&Object.hasOwn(rates,mod.id))fields.push('mod='+mod.id)
      else return
    }
    return prefix+setId+(mapId?'/'+mapId:'')+(fields.length?'?'+fields.join('&'):'')
  }
  function parse(value){
    if(typeof value!=='string'||value.length>100||!value.startsWith(prefix))return
    const m=/^([1-9]\d{0,9})(?:\/([1-9]\d{0,9}))?(?:\?(.+))?$/.exec(value.slice(prefix.length))
    if(!m||!valid(+m[1])||m[2]&&!valid(+m[2]))return
    const result={setId:+m[1],mapId:+m[2]||0}
    if(m[3])for(const field of m[3].split('&')){
      if(/^t=(0|[1-9]\d{0,5})$/.test(field)&&result.time===undefined){
        result.time=+field.slice(2)
        if(result.time>345599)return
      }else if(field.startsWith('mod=')&&!result.mod){
        const id=field.slice(4)
        const custom=/^custom-([1-9]\d{1,2})-([01])$/.exec(id)
        if(custom&&+custom[1]>=25&&+custom[1]<=200)
          result.mod={id:'custom',rate:+custom[1]/100,keep:custom[2]==='1'}
        else if(Object.hasOwn(rates,id))result.mod={id,rate:rates[id],keep:id!=='nc'&&id!=='dc'}
        else return
      }else return
    }
    return result
  }
  function find(tracks,{setId,mapId},hidden){
    let only
    for(const t of tracks){
      if(t.source==='превью'||!t.audio?.startsWith('file:'))continue
      if(!(t.setId===setId&&(!mapId||mapId===t.mapId))&&
        !t.charts?.some(c=>(c.setId||t.setId)===setId&&(!mapId||c.mapId===mapId)))continue
      if(hidden(t))continue
      if(mapId)return t
      if(only&&only.audio!==t.audio)return
      only=t
    }
    return only
  }
  function share(track){
    const ref=trackLink.ref(track)
    if(!ref)return
    const here=current?.audio===track.audio&&!roomSession?.following()&&Number.isFinite(audio.duration)
    const at=here?audio.currentTime:0
    const mod={id:speed,keep:audio.preservesPitch,rate:speeds[speed]}
    if(!$('trackShare')){
      document.body.append($('trackShareTemplate').content.cloneNode(true))
      const close=$('trackShare').querySelector('.exit')
      close.innerHTML=icon('close')
      close.onclick=()=>$('trackShare').close()
      bindTranslations($('trackShare'))
    }
    const time=$('shareTime'),mode=$('shareMod'),dialog=$('trackShare')
    $('shareSong').textContent=music.title(track)
    time.parentElement.hidden=mode.parentElement.hidden=!here
    time.checked=mode.checked=false
    const seconds=()=>Math.floor(at/(mode.checked?mod.rate:1))
    mode.onchange=()=>$('shareAt').textContent=clock(seconds())
    mode.onchange()
    $('shareMode').textContent=speed==='custom'?mod.rate+'×':speed==='nm'?'1×':speed.toUpperCase()
    $('shareCopy').onclick=async()=>{
      const link=trackLink.encode({...ref,time:time.checked?seconds():undefined,mod:mode.checked?mod:undefined})
      dialog.close()
      const copied=link&&await player.copyTrack(link).catch(()=>false)
      toast(tr(copied?'Ссылка на трек скопирована':'Не удалось скопировать ссылку'))
    }
    dialog.showModal()
  }
  function open(text){
    const link=trackLink.parse(text)
    if(!link)return toast(tr('Неверная ссылка на трек'))
    if(roomSession?.following())return toast(tr('Сначала выйдите из комнаты слушателя'))
    const t=trackLink.find(lastResult?.tracks||[],link,row=>offline(row.audio)||journal.hidden(row))
    if(!t)return toast(tr('Карта недоступна в вашей библиотеке'))
    const seconds=link.time===undefined?undefined:link.time*(link.mod?.rate||1)
    if(seconds!=null&&current?.audio===t.audio&&seconds>=audio.duration)
      return toast(tr('Метка времени за пределами трека'))
    if(link.mod)roomSession?.clearRate()
    select(lineup.choose(t),true,seconds,false,link)
  }
  return {prefix,ref,encode,parse,find,share,open}
})()
if(typeof module!=='undefined')module.exports=trackLink
