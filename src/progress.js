// Local counters are the only counters ever uploaded. Totals from other PCs
// are a replaceable read cache, never input to the next upload.
function listeningSnapshot(stats){
  const indices=new Map()
  const tracks=[]
  const id=n=>Number.isSafeInteger(n)&&n>0?n:0
  const safe=s=>typeof s==='string'&&!/(file:|[a-z]:[\\/]|^\/|\\\\|\0)/i.test(s)?s.slice(0,300):''
  const modes=m=>Object.fromEntries(Object.entries(m||{}).filter(([k])=>/^(?:dt|nm|ht|nc|dc|\d(?:\.\d{1,3})?×)$/.test(k)))
  for(const [key,t] of Object.entries(stats.tracks)){
    indices.set(key,tracks.length)
    tracks.push([id(t.setId),id(t.mapId),id(t.featureId),id(t.artistId),safe(t.title),safe(t.artist),
      safe(t.mapper),safe(t.titleUnicode),safe(t.artistUnicode),t.time||0,t.plays||0])
  }
  const periods={}
  for(const [month,b] of Object.entries(stats.periods||{})){
    const rows=[]
    for(const [key,[time,plays]] of Object.entries(b.tracks))if(indices.has(key))rows.push([indices.get(key),time,plays])
    periods[month]=[b.days,modes(b.modes),rows]
  }
  return [tracks,stats.days,modes(stats.modes),periods]
}
function combinedListening(local,peers,includeMonths=true){
  if(!peers?.length)return local
  // The profile, mixes and artist pages never need to copy years of monthly rows.
  const result={includesPeers:true,tracks:{...local.tracks},days:{...local.days},modes:{...local.modes},
    periods:includeMonths?structuredClone(local.periods||{}):{}}
  function add(target,source){
    for(const [k,n] of Object.entries(source))target[k]=(target[k]||0)+n
  }
  const label=t=>'shared:'+t.artist.trim().toLowerCase()+'|'+t.title.trim().toLowerCase()
  const files=new Map()
  for(const [key,t] of Object.entries(local.tracks))if(!t.setId&&!t.featureId&&t.artist&&t.title)files.set(label(t),key)
  for(const [tracks,days,modes,periods] of peers){
    const keys=[]
    for(const [setId,mapId,featureId,artistId,title,artist,mapper,titleUnicode,artistUnicode,time,plays] of tracks){
      const song={setId,mapId,featureId,artistId,title,artist,mapper,titleUnicode,artistUnicode,shared:true}
      const key=setId?'set:'+setId:featureId?'artist:'+featureId:files.get(label(song))||label(song)
      keys.push(key)
      if(result.tracks[key]&&result.tracks[key]===local.tracks[key])result.tracks[key]={...local.tracks[key]}
      const row=result.tracks[key]??={...song,time:0,plays:0}
      row.time+=time
      row.plays+=plays
    }
    add(result.days,days);add(result.modes,modes)
    if(!includeMonths)continue
    for(const [month,[dates,levels,rows]] of Object.entries(periods)){
      const b=result.periods[month]??={days:{},modes:{},tracks:{}}
      add(b.days,dates);add(b.modes,levels)
      for(const [index,time,plays] of rows){
        const pair=b.tracks[keys[index]]??=[0,0]
        pair[0]+=time;pair[1]+=plays
      }
    }
  }
  return result
}
function createProgress(storage,send,audio,summary){
  const empty='{"tracks":{},"days":{},"modes":{}}'
  let account,timer,retry=0,blocked=false
  const notify=()=>audio.dispatchEvent(new Event('progresschange'))
  const read=()=>JSON.parse(storage.listening||empty)
  function save(stats){
    if(blocked)throw Error('Profile storage unavailable')
    storage.listening=JSON.stringify(stats)
    if(account?.eventDirty&&account.meta.dirty&&persist())account.eventDirty=false
    changed()
  }
  function persist(){
    try{storage['progress:'+account.id]=JSON.stringify(account.meta);return true}
    catch{account.status='storage';notify();return false}
  }
  function schedule(ms){
    if(!account?.meta.enabled||timer||account.active)return
    timer=setTimeout(()=>{timer=null;sync()},ms)
    timer.unref?.()
  }
  function changed(urgent=false){
    if(!account)return
    account.changes++
    if(!account.meta.dirty||urgent){
      account.meta.dirty=true
      persist()
    }
    if(account.meta.enabled&&(account.status==='saved'||account.status==='restored')){
      account.status='pending'
      notify()
    }
    if(urgent){clearTimeout(timer);timer=null}
    schedule(urgent?1000:120000)
  }
  function grant(bits){
    if(!account||!(bits&~account.meta.badges))return
    account.meta.badges|=bits
    changed(true)
    notify()
  }
  function check(){
    if(account.plays+account.otherPlays>=727)grant(2)
  }
  const holidayStart=Date.UTC(2026,11,30),holidayEnd=Date.UTC(2027,0,2)
  // Use accepted real listening time. Exclude the portion of a tick outside UTC dates.
  function listened(seconds,now=Date.now()){
    if(!account||account.meta.badges&4||now<=holidayStart||!(seconds>0)||!Number.isFinite(seconds))return
    const ms=Math.min(now,holidayEnd)-Math.max(now-seconds*1000,holidayStart)
    if(!(ms>0))return
    const meta=account.meta
    meta.holiday2027=Math.min(900000,(Number(meta.holiday2027)||0)+ms)
    account.eventDirty=true
    if(meta.holiday2027>=900000)grant(4)
  }
  function played(){
    if(!account)return
    account.plays++
    check()
  }
  function select(id,stats){
    id=Number.isSafeInteger(id)&&id>0?id:0
    if(account?.id===id)return stats
    if(account?.eventDirty)persist()
    clearTimeout(timer);timer=null;retry=0;account=null
    audio.repeatOwner(id)
    // An unassigned legacy history follows the first login only. On logout,
    // park the account's own counters before exposing a fresh guest history.
    const previous=Number(storage.listeningOwner||0)
    if(blocked)stats=read()
    if(previous!==id){
      const key='listening:'+id
      try{
        if(previous||storage.hasListeningOwner){
          storage['listening:'+previous]=JSON.stringify(stats)
          storage.listening=storage[key]||empty
          stats=read()
          delete storage[key]
        }
        storage.listeningOwner=String(id)
        storage.hasListeningOwner='1'
      }catch{
        blocked=true
        audio.dispatchEvent(new Event('repeatstorageerror'))
        return JSON.parse(empty)
      }
    }
    blocked=false
    if(!id)return stats
    const meta=JSON.parse(storage['progress:'+id]||'null')||{device:crypto.randomUUID(),generation:0,badges:0,
      dirty:!!(Object.keys(stats.tracks).length||Object.keys(stats.days).length)}
    // Older builds stored false even when the user never touched the switch.
    // After any previous upload, retain an off setting. A manual choice in
    // this build survives even if it was made before the first request.
    if(!meta.syncChoice){
      if(!meta.enabled&&!meta.generation)meta.enabled=storage.listeningSyncDefault!=='off'
      // Older opt-in previews could have saved local hours but no first upload.
      if(!meta.generation&&(Object.keys(stats.tracks).length||Object.keys(stats.days).length))meta.dirty=true
      meta.syncChoice=true
      delete meta.restore
    }
    const cached=JSON.parse(storage['listeningPeers:'+id]||'null')||{revision:0,peers:[]}
    let plays=0
    for(const t of Object.values(stats.tracks))plays+=t.plays||0
    account={id,meta,plays,changes:0,status:meta.enabled?'pending':'local',otherPlays:0}
    setPeers(cached)
    if(audio.repeatEarned())grant(1)
    check()
    persist()
    schedule(meta.generation?1800:250)
    return stats
  }
  function setPeers(cache){
    account.cache=cache
    account.otherPlays=0
    for(const [tracks] of cache.peers)for(const row of tracks)account.otherPlays+=row[10]
  }
  async function sync(){
    const a=account
    if(!a?.meta.enabled||a.active)return
    clearTimeout(timer);timer=null
    const {meta,id,changes}=a
    // The endpoint returns peer snapshots in the same response as a save.
    // A clean install has no dirty rows and never creates an empty backup.
    const dirty=meta.dirty
    if(dirty)meta.generation++
    if(!persist())return
    const request=a.active={}
    a.status=!meta.generation&&!a.cache.revision?'restoring':'syncing'
    notify()
    try{
      const stats=dirty?read():null
      const rows=dirty?listeningSnapshot(stats):null
      // A display hint only. The original, unmerged rows remain authoritative.
      if(rows&&a.profileCounts&&summary)try{
        const hint=summary(id,combinedListening(stats,a.cache.peers,false))
        if(hint)rows.push(hint)
      }catch{ /* Never block a backup on a view update. */ }
      const data=await send({id,device:meta.device,generation:meta.generation,badges:meta.badges,
        seen:a.cache.revision,rows})
      if(account!==a||a.active!==request)return
      if(!data||data.error||!Number.isSafeInteger(data.revision)||data.generation!==meta.generation){
        a.status=data?.error||'offline'
        return
      }
      a.profileCounts=data.profileCounts===true
      if(data.peers!==null){
        const cache={revision:data.revision,peers:data.peers}
        try{storage['listeningPeers:'+id]=JSON.stringify(cache)}catch{a.status='storage';return}
        setPeers(cache)
      }
      if(changes===a.changes)meta.dirty=false
      meta.badges|=data.badges
      if(meta.badges&1)audio.restoreRepeat()
      check()
      a.status=meta.dirty?'pending':!meta.generation&&a.cache.revision?'restored':'saved'
      persist()
      retry=0
      if(data.peers!==null)audio.dispatchEvent(new Event('progressrestored'))
    }catch{if(a.active===request)a.status='offline'}
    finally{
      if(account===a&&a.active===request){
        a.active=null
        if(a.status==='offline')schedule(Math.min(1800000,60000*2**Math.min(5,retry++)))
        else if(a.status==='pending'&&meta.dirty)schedule(120000)
        notify()
      }
    }
  }
  function enable(enabled){
    if(!account||account.meta.enabled===enabled)return
    clearTimeout(timer);timer=null;retry=0
    if(!enabled)account.active=null
    account.meta.enabled=enabled
    account.status='local'
    if(!persist())return
    if(enabled)return sync()
    notify()
  }
  audio.addEventListener('repeatwon',()=>grant(1))
  // Save short sessions too. Coalesce pauses and track changes and keep
  // the existing retry backoff when the gateway is unavailable.
  audio.addEventListener('pause',()=>{
    if(!account?.meta.enabled||!account.meta.dirty||retry||account.active)return
    clearTimeout(timer)
    timer=setTimeout(()=>{timer=null;if(account?.meta.dirty)sync()},3000)
  })
  return {select,played,listened,save,sync,enable,
    combined:(stats,months)=>combinedListening(stats,account?.cache.peers,months),
    state:()=>({badges:account?.meta.badges||0,plays:account?account.plays+account.otherPlays:0,
      enabled:!!account?.meta.enabled,status:account?.status||'local'})}
}
if(typeof module!=='undefined')module.exports={listeningSnapshot,combinedListening,createProgress}
