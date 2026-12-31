const {fork}=require('node:child_process')
const {join,resolve,sep}=require('node:path')
const {existsSync}=require('node:fs')
const {pathToFileURL,fileURLToPath}=require('node:url')
const watchLibrary=require('./watch.cjs')
const fs=require('node:fs/promises')
const tempos=require('./tempo-index.cjs')

// Cheap startup gate only. Child edits need not touch the parent directory,
// so this is not sufficient to authorize file sharing.
function sourceStamp(root){
  const {statSync}=require('node:fs')
  const {dirname}=require('node:path')
  const db=join(root,'client.realm')
  const songs=join(root,'Songs')
  const collections=require('./collections.cjs').stableFile(root)
  const paths=existsSync(db)?[db,join(root,'files')]:
    [existsSync(songs)?songs:root,collections,join(dirname(collections),'osu!.db')]
  try{
    const times=paths.map(file=>{
      const st=statSync(file,{throwIfNoEntry:false})
      return st?[file,st.dev,st.ino,st.size,st.mtimeMs,st.ctimeMs,st.birthtimeMs]:null
    })
    if(times[0])return JSON.stringify(times)
  }catch{}
}

// A broken chart should not invalidate the whole library on every launch.
// Check only its metadata and the missing audio, never paths outside the source.
function missingStamp(root,source){
  if(!source.skipped?.audio)return ''
  const rows=source.skipped.missing
  if(!Array.isArray(rows)||rows.length!==source.skipped.audio||rows.length>4096)return
  const hash=require('node:crypto').createHash('sha256')
  const {lstatSync}=require('node:fs')
  const {basename,dirname}=require('node:path')
  const seen=new Set()
  try{
    for(const row of rows){
      let file
      if(source.type==='stable'){
        if(!row.file||row.file.split(/[\\/]/).some(part=>!part||part==='.'||part==='..'||part.includes(':')))return
        const chart=join(root,row.file),folder=dirname(chart)
        if(!seen.has(folder)){
          if(!lstatSync(folder).isDirectory())return
          seen.add(folder)
        }
        const st=lstatSync(chart)
        if(!st.isFile())return
        hash.update(JSON.stringify([row.file,st.size,st.mtimeMs,st.ctimeMs,st.ino]))
        if(row.audio&&basename(row.audio)===row.audio&&!/[:\\/]/.test(row.audio))file=join(folder,row.audio)
      }else if(source.type==='lazer'){
        const h=row.audioHash
        if(h&&/^[a-f0-9]{64}$/i.test(h))file=join(root,'files',h[0],h.slice(0,2),h)
      }else return
      if(file&&lstatSync(file,{throwIfNoEntry:false})?.isFile())return
    }
    return hash.digest('hex')
  }catch{return undefined}
}
function unchanged(root,s){
  if(!s?.warm||!s.stamp||s.changed||s.stamp!==sourceStamp(root))return false
  return !s.skipped?.audio||!!s.skipped.check&&s.skipped.check===missingStamp(root,s)
}

// A single private scanner retains parsed map sets across filesystem events.
// Explicit refresh discards the old index. Restart on worker failure.
function scanner(){
  let child
  function read(roots,progress,changes,active,indexFile,warm,compact){
    return new Promise((resolve,reject)=>{
      if(!child?.connected){
        child=fork(join(__dirname,'scan.cjs'),[],{env:{...process.env,ELECTRON_RUN_AS_NODE:'1'}})
      }
      const worker=child
      const finish=(error,result)=>{
        worker.off('message',message)
        worker.off('error',finish)
        worker.off('exit',exit)
        if(error){worker.kill();reject(error)}
        else resolve(result)
      }
      const exit=code=>finish(Error('Ошибка чтения библиотеки '+code))
      const batches=new Map()
      const message=data=>{
        if(data.progress)return progress?.(data.progress)
        if(data.batch){
          if(!batches.has(data.source))batches.set(data.source,[])
          batches.get(data.source).push(...data.batch)
          return
        }
        for(const [source,tracks] of batches)data[source].tracks=tracks
        finish(null,data)
      }
      worker.on('error',finish).on('exit',exit).on('message',message)
      worker.send({roots,active,changes,indexFile,warm,report:!!progress,compact})
    })
  }
  read.close=()=>{if(child?.connected)child.disconnect()}
  return read
}

// Keep the last successful snapshot of each folder independently. A locked
// database must not clear the queue or unload the playing audio element.
function createLibrary(notify,read=scanner(),watch=watchLibrary,storage){
  const sources=new Map()
  let closed=false,indexFile,deferred=false,manual=false
  function setManual(value){
    if(manual===value)return
    manual=value
    for(const [root,s] of sources){
      s.stop()
      clearTimeout(s.retry)
      s.stop=manual?()=>{}:watch(root,invalidate)
      s.folders=null
      s.changed=s.dirty=true
      s.reopen=true
    }
    if(!manual)notify()
  }
  // Keep the scanner through import bursts. Its parsed sets and native Realm
  // runtime aren't needed for playback, file watching or Connect.
  let gaming=false,desktop=false,idle,hasScanner=false
  const canPark=()=>desktop||gaming
  let generation=0,compactTimer,cacheFile,details,damaged=false
  let view,viewStamp
  function stampOf(file,limit=Infinity){
    try{
      const {dev,ino,size,mtimeMs,ctimeMs}=require('node:fs').statSync(file)
      if(size>limit)return ''
      return [dev,ino,size,mtimeMs,ctimeMs].join('/')
    }catch{return ''}
  }
  // Start one bounded cache read while Electron creates the window. Only
  // restore() may accept it, verify the proof and publish the snapshot.
  let opening
  function dropOpening(){
    if(!opening)return
    clearTimeout(opening.timer)
    opening=undefined
  }
  function primeCache(file){
    if(opening||closed||cacheFile||running||reading||batch)return
    const stamp=stampOf(file,32*1024*1024)
    if(!stamp)return
    const pending=require('./game-details.cjs').readCache(file,!!storage,true,true).catch(()=>undefined)
    opening={file,stamp,pending,timer:setTimeout(dropOpening,10000)}
    opening.timer.unref?.()
  }
  async function readSnapshot(file){
    const first=opening
    dropOpening()
    if(first?.file===file){
      const result=await first.pending
      if(result&&first.stamp===stampOf(file))return result
    }
    return require('./game-details.cjs').readCache(file,!!storage,canPark())
  }
  function rememberView(reply){
    if(!gaming||closed||damaged||!cacheFile||!reply?.revision||reply.errors?.length||reply.offlineRoots?.length)return
    view??=require('./game-details.cjs').viewCache()
    view.remember(reply,cacheFile)
  }
  async function recallView(roots,file,revision){
    if(!gaming||!view||!viewStamp||closed||damaged||running||reading||batch||file!==cacheFile)return
    const stamp=viewStamp
    const reply=await view.recall(revision)
    if(!reply||closed||damaged||stamp!==viewStamp||running||reading||batch||
      roots.length!==sources.size||roots.some((r,i)=>r!==stamp.roots[i]||!existsSync(r)||!sources.has(r)||sources.get(r).changed)||
      !stamp.file||stampOf(file)!==stamp.file||stampOf(file+'.proof')!==stamp.proof)return
    const {tracks,collections,...status}=snapshot(roots,true)
    if(status.offlineRoots.length||status.errors.length)return
    return {...status,...reply}
  }
  function invalidSnapshot(){
    if(closed||damaged)return
    damaged=true
    for(const s of sources.values()){
      s.verified=s.warm=s.reopen=false
      s.dirty=s.changed=true
      s.folders=null
    }
    notify()
  }
  function cancelCompact(){
    generation++
    clearTimeout(compactTimer)
  }
  function scheduleCompact(ranges){
    cancelCompact()
    if(!canPark()||closed||running||reading||batch||!cacheFile||damaged)return
    const token=generation
    const active=()=>token===generation&&!closed&&!damaged&&canPark()
    compactTimer=setTimeout(async()=>{
      try{
        await saving
        if([...sources.values()].some(s=>s.tracks.length>500)&&active()){
          details??=require('./game-details.cjs')(invalidSnapshot)
          await details.compact(cacheFile,sources,active,ranges)
          // Release parsed chart objects before the renderer finishes its
          // own copy. In Gaming Mode the compressed tray cache can take
          // longer to finish, but it only needs the public strings.
          if(ranges?.length&&active())require('./game-details.cjs').releaseLibrary()
        }
      }catch{ /* Keep the ordinary records if compaction is unavailable. */ }
    // Verified byte ranges can be parked immediately after the cache reply.
    // Rebuilding ranges after a scan is heavier and stays on the idle path.
    },ranges?.length?0:3000)
    compactTimer.unref?.()
  }
  function releaseWhenIdle(){
    clearTimeout(idle)
    if(!gaming||closed||running||!hasScanner||!read.close)return
    idle=setTimeout(()=>{
      if(!gaming||closed||running||!hasScanner)return
      read.close()
      hasScanner=false
      // The next incremental scan has no in-process positions. Match on-disk
      // sets against file stamps before reusing them, including missed edits.
      for(const s of sources.values())if(s.verified)s.reopen=true
    },15000)
    idle.unref?.()
  }
  function setMode(mode){
    // A desktop player can rehydrate verified chart blocks in every mode.
    // Scanner lifetime and the fast tray replay still follow Gaming Mode.
    desktop=['standard','light','gaming'].includes(mode)
    setGaming(mode==='gaming')
  }
  function compactReply(action){
    return require('./media-index.cjs').batchLibrary(action)
  }
  function setGaming(enabled){
    if(closed||gaming===enabled)return
    gaming=enabled
    if(!enabled)view?.clear()
    releaseWhenIdle()
    scheduleCompact()
  }
  const canSeal=()=>storage?.isEncryptionAvailable()&&
    !(process.platform==='linux'&&storage.getSelectedStorageBackend?.()==='basic_text')
  const proofPrefix='osu-wave-library-v1:'
  function fingerprint(body){
    const hash=require('node:crypto').createHash('sha256')
    if(Array.isArray(body))for(const bytes of body)hash.update(bytes)
    else hash.update(body)
    return proofPrefix+hash.digest('hex')
  }
  function trustedIndex(){
    return sources.size>0&&[...sources.values()].every(s=>s.verified)
  }
  function verify(){
    if(!closed&&deferred){
      for(const source of sources.values())source.dirty=true
      notify()
    }
  }
  function fastStart(roots){
    if(closed||!roots.length||!roots.every(root=>{
      const s=sources.get(root)
      return unchanged(root,s)
    }))return false
    deferred=!trustedIndex()
    for(const s of sources.values()){
      s.dirty=false
      s.folders=new Set()
    }
    return true
  }
  let batch,reading=false,saving=Promise.resolve()
  function invalidate(root,folders){
    const source=sources.get(root)
    if(!source||manual)return
    if(!folders)source.folders=null
    else for(const name of folders)source.folders?.add(name)
    source.changed=true
    source.dirty=true
    notify()
  }
  function forget(root){
    const source=sources.get(root)
    source.stop()
    clearTimeout(source.retry)
    sources.delete(root)
  }
  function sync(roots){
    if(roots.length!==sources.size||roots.some(root=>!sources.has(root)))batch=null
    let removed=false
    for(const root of sources.keys())if(!roots.includes(root)){forget(root);removed=true}
    for(const root of roots){
      if(sources.has(root))continue
      sources.set(root,{tracks:[],collections:[],errors:[],dirty:true,stop:manual?()=>{}:watch(root,invalidate),failures:0})
    }
    return removed
  }
  function snapshot(roots,warm=false){
    const merged=new Map(),collections=new Map(),errors=[],sourceInfo=[],offlineRoots=[]
    for(const root of roots){
      const source=sources.get(root)
      const missing=source.problem==='missing'||(warm&&!existsSync(root))
      errors.push(...source.errors)
      sourceInfo.push({root,entries:missing?0:source.tracks.length,type:source.type||source.tracks[0]?.source,tracks:source.count??source.tracks.length,
        maps:source.maps,reused:source.reused,scanned:source.scanned,errors:source.errors.length,problem:missing?'missing':source.problem,
        details:source.errors,skipped:source.skipped})
      // Retain the last good scan for diagnostics, but never offer its stale
      // files to the audio element, even during the first cached render.
      if(missing)offlineRoots.push(pathToFileURL(resolve(root)+sep).href)
      else for(const t of source.tracks)merged.set(t.audio,t)
      for(const c of source.collections)collections.set(c.id,c)
    }
    return {tracks:[...merged.values()],collections:[...collections.values()],errors,roots,sourceInfo,offlineRoots}
  }
  async function restore(roots,filename,onPrepared){
    cancelCompact()
    view?.clear()
    viewStamp=undefined
    cacheFile=filename
    indexFile=filename+'.sets-v1'
    try{
      const stamp=gaming?{roots:roots.slice(),file:stampOf(filename),proof:stampOf(filename+'.proof')}:undefined
      // Record the byte ranges during the same bounded pass as verification.
      const {saved,hash,ranges,prepared}=await readSnapshot(filename)
      let verified=false
      try{
        if(canSeal())verified=storage.decryptString(await fs.readFile(filename+'.proof'))===proofPrefix+hash
      }catch{ /* Local display is possible, but sharing requires a fresh scan. */ }
      if(closed||JSON.stringify(saved.roots)!==JSON.stringify(roots)||
         saved.tracks.length!==roots.length||!saved.tracks.every(Array.isArray))return
      // Returning from the tray already parsed a complete replacement. Do not
      // reread every parked block just to throw the previous snapshot away.
      details?.close()
      details=undefined
      sync(roots)
      damaged=false
      batch=null
      roots.forEach((root,i)=>{
        const source=sources.get(root)
        source.verified=verified
        source.warm=true
        source.stamp=saved.stamps?.[i]
        source.tracks=saved.tracks[i].map(t=>t.source==='ozu!wave'?{...t,source:'osu!wave'}:t)
        source.maps=saved.maps?.[i]
        source.count=saved.counts?.[i]
        source.type=saved.types?.[i]
        source.skipped=saved.skipped?.[i]
        source.skins=saved.skins?.[i]||[]
        source.problem=undefined
        source.scanned=saved.scanned?.[i]
        source.collections=saved.collections?.[i]||[]
        source.errors=[]
      })
      const result=snapshot(roots,true)
      // Only a byte-for-byte source order can reuse the prepared batches.
      // Offline drives, merged audio IDs and legacy migrations must rebuild.
      if(prepared&&onPrepared&&result.tracks.length>500&&!result.offlineRoots.length){
        let index=0
        if(saved.tracks.every(group=>group.every(row=>row===result.tracks[index++]))&&index===result.tracks.length)
          onPrepared(prepared)
      }
      viewStamp=stamp
      scheduleCompact(ranges)
      if(result.tracks.length||result.collections.length||result.offlineRoots.length)return result
    }catch{ /* Missing or incomplete snapshots are replaced by the initial scan. */ }
  }
  async function save(roots,filename){
    viewStamp=undefined
    // A replacement snapshot invalidates any byte ranges from restore().
    cancelCompact()
    if(details){
      await details.warm()
    }
    const snapshot={roots,stamps:roots.map(root=>sources.get(root).stamp),tracks:roots.map(root=>sources.get(root).tracks),
      maps:roots.map(root=>sources.get(root).maps),scanned:roots.map(root=>sources.get(root).scanned),
      types:roots.map(root=>sources.get(root).type),counts:roots.map(root=>sources.get(root).count),
      skipped:roots.map(root=>sources.get(root).skipped),
      skins:roots.map(root=>sources.get(root).skins),
      collections:roots.map(root=>sources.get(root).collections)}
    const body=canPark()&&snapshot.tracks.some(rows=>rows.length>500)?
      require('./game-details.cjs').encodeCache(snapshot):JSON.stringify(snapshot)
    if(damaged)throw Error('Invalid library snapshot')
    const verified=trustedIndex()
    saving=saving.catch(()=>{}).then(async()=>{
      await fs.writeFile(filename+'.tmp',body)
      await fs.rename(filename+'.tmp',filename)
      if(verified&&canSeal()){
        await fs.writeFile(filename+'.proof.tmp',storage.encryptString(fingerprint(body)),{mode:0o600})
        await fs.rename(filename+'.proof.tmp',filename+'.proof')
      }
      if(gaming&&!closed)viewStamp={roots:roots.slice(),file:stampOf(filename),proof:stampOf(filename+'.proof')}
    })
    if(canPark())saving.then(()=>scheduleCompact(),()=>scheduleCompact())
    return saving
  }
  async function refresh(roots,automatic,updatedRoot,progress,startup=false){
    if(deferred&&(!automatic||updatedRoot||[...sources.values()].some(s=>s.dirty))){
      deferred=false
      for(const s of sources.values())s.dirty=true
      if(automatic)startup=true
    }
    if(details&&roots.length!==sources.size)await details.warm()
    const removed=sync(roots)
    if(sources.has(updatedRoot))sources.get(updatedRoot).dirty=true
    const changed=roots.filter(root=>{
      const s=sources.get(root)
      if(startup&&s.verified&&unchanged(root,s)){
        s.dirty=false
        s.folders=new Set()
        return false
      }
      return !automatic||s.dirty
    })
    if(!roots.length){read.close?.();hasScanner=false}
    if(!changed.length)return !automatic||removed?snapshot(roots):undefined
    if(details)await details.warm()
    if(closed)return
    const stamps=changed.map(sourceStamp)
    const warm=changed.map((root,i)=>{
      const s=sources.get(root)
      if(s.reopen&&automatic&&indexFile)return true
      if(!s.warm){
        if(automatic&&!updatedRoot&&!removed&&s.type==='stable'&&s.verified&&s.folders?.size&&
          s.stamp&&stamps[i]===s.stamp&&!s.errors.length)return 'folders'
        return !!(automatic&&s.type==='stable'&&!s.folders&&indexFile)
      }
      if(!startup&&!automatic)return false
      // After a trusted restore the watcher identifies the changed directories.
      if(s.verified&&automatic&&s.folders)return 'events'
      if(startup&&s.verified&&s.stamp&&stamps[i]&&!s.changed){
        // A play count can modify the database without touching Songs.
        // Reconcile membership from the DB, not the contents of each folder.
        try{
          const previous=JSON.parse(s.stamp),now=JSON.parse(stamps[i])
          const position=s.type==='lazer'?1:0
          if(previous.length===now.length&&JSON.stringify(previous[position])===JSON.stringify(now[position]))return 'events'
        }catch{}
      }
      return true
    })
    const changes=changed.map(root=>{
      const folders=sources.get(root).folders
      return automatic&&root!==updatedRoot&&folders?[...folders]:null
    })
    for(const root of changed){
      const source=sources.get(root)
      clearTimeout(source.retry)
      source.changed=false
      source.warm=false
      source.folders=new Set()
      source.dirty=false
    }
    let results
    hasScanner=true
    try{ results=await read(changed,progress,changes,roots,indexFile,warm,gaming) }
    catch(error){ results=changed.map(root=>({errors:[root+' — '+error.message]})) }
    if(closed)return
    batch=null
    changed.forEach((root,index)=>{
      const source=sources.get(root)
      if(results[index].unchanged)return
      const {tracks,errors,collections=[],warnings=[]}=results[index]
      source.errors=[...errors,...warnings]
      source.problem=errors.length?results[index].problem||'read':warnings.length?'collections':undefined
      if(!errors.length||!source.type&&results[index].type==='lazer')source.type=results[index].type
      if(source.errors.length){
        // Retry transient Realm copy errors without looping on a missing drive.
        if(!manual&&++source.failures<=3)source.retry=setTimeout(()=>invalidate(root),4000*source.failures)
        if(errors.length)return
      }else source.failures=0
      const urls=new Map()
      for(let i=0;i<tracks.length;i++){
        const t=tracks[i]
        if(typeof t==='number'){
          const existing=source.tracks[t]
          tracks[i]=existing
          if(collections.length)urls.set(fileURLToPath(existing.audio),existing.audio)
          continue
        }
        const path=t.audio
        t.audio=pathToFileURL(t.audio).href
        urls.set(path,t.audio)
        if(t.cover)t.cover=pathToFileURL(t.cover).href
        if(t.otherCovers)t.otherCovers=t.otherCovers.map(file=>pathToFileURL(file).href)
        if(t.map)t.map=pathToFileURL(t.map).href
      }
      if(source.type==='lazer')tempos.reuse(source.tracks,tracks)
      // The first worker reply after a restart has no previous positions.
      // Keep references for identical verified entries so the UI gets a delta.
      if(warm[index]&&source.verified){
        const previous=new Map(source.tracks.map(t=>[t.audio,t]))
        for(let i=0;i<tracks.length;i++){
          const old=previous.get(tracks[i].audio)
          if(old&&JSON.stringify(old)===JSON.stringify(tracks[i]))tracks[i]=old
        }
      }
      source.verified=true
      source.reopen=false
      source.tracks=tracks
      // Multiple difficulties share audio and a rate pack can have several
      // audio files. Count its base recording once within each source.
      source.count=new Set(tracks.map(t=>t.rate?.id||t.audio)).size
      source.skipped=results[index].skipped
      source.skins=results[index].skins||[]
      source.reused=results[index].reused
      source.maps=results[index].maps
      if(source.skipped?.audio)source.skipped.check=missingStamp(root,source)
      source.stamp=!source.changed&&!source.errors.length&&!source.skipped?.folders&&(!source.skipped?.audio||source.skipped.check)&&
        stamps[index]===sourceStamp(root)?stamps[index]:undefined
      source.scanned=Date.now()
      if(!warnings.length)source.collections=collections.map(c=>({...c,songs:c.songs.map(path=>urls.get(path))}))
    })
    if(results.every(r=>r.unchanged))return
    if(damaged&&trustedIndex()&&![...sources.values()].some(s=>s.dirty))damaged=false
    return snapshot(roots)
  }
  // Keep the hashed skin index out of the renderer's library snapshot.
  function skins(){
    const result=[]
    for(const [root,source] of sources){
      if(source.type!=='lazer'||!existsSync(join(root,'client.realm')))continue
      for(const row of require('./skin-index.cjs').resolve(root,source.skins))result.push(row)
    }
    return result
  }
  async function tempoBatch(action,filename){
    if(closed||reading||!['start','next','stop'].includes(action))return
    cancelCompact()
    if(action==='start'){
      if(details){
        await details.warm()
        if(closed||damaged||reading||running)return
      }
      batch=tempos.create(sources)
    }
    if(!batch)return
    const current=batch
    reading=true
    try{
      const progress=action==='stop'?{stopped:true}:await current()
      if(batch!==current||closed)return
      if(progress.stopped||progress.done===progress.total){
        batch=null
        if([...sources.values()].some(s=>s.errors.length))progress.unsaved=true
        else await save([...sources.keys()],filename).catch(()=>{progress.unsaved=true})
      }
      return progress
    }finally{reading=false;scheduleCompact()}
  }
  // A delta references positions in the immediately preceding response.
  // Never send a second request before applying the first.
  let running
  function enqueue(...args){
    clearTimeout(idle)
    cancelCompact()
    const next=running?running.then(()=>closed?undefined:refresh(...args)):refresh(...args)
    const settled=next.catch(()=>{}).finally(()=>{
      if(running===settled){running=undefined;releaseWhenIdle();scheduleCompact()}
    })
    running=settled
    return next
  }
  return {primeCache,setMode,compactReply,setManual,fastStart,verify,trustedIndex,setGaming,refresh:enqueue,restore,save,skins,tempoBatch,rememberView,recallView,
    close:()=>{closed=true;dropOpening();clearTimeout(idle);cancelCompact();view?.clear();details?.close();read.close?.();sync([])}}
}

module.exports=createLibrary
