const fs=require('node:fs')
const {join}=require('node:path')
const {promisify}=require('node:util')
const gzip=promisify(require('node:zlib').gzip)
const {track}=require('../mobile/export-library.cjs')
const {fileURLToPath}=require('node:url')
const endpoint='https://connect.osuwave.app/api/library'
// Use the Connect project's production alias directly for native profile requests.
// The shared room proxy can receive interactive HTML instead of a JSON API response.
const supportEndpoint='https://osu-wave-connect.vercel.app/api/support'

function installed(rows,verifiedSnapshot=false){
  return new Map([...rows].filter(([url,s])=>s.installed===true&&['stable','lazer'].includes(s.source)&&
    s.audio===url&&url.startsWith('file:///')&&s.map?.startsWith('file:///')&&track(s)?.setId>0&&
    (verifiedSnapshot||fs.existsSync(fileURLToPath(s.map))&&fs.existsSync(fileURLToPath(url)))))
}
// The wire limit applies after decompression. Never pass server paths,
// URLs, arbitrary object fields or out-of-range positions to the renderer.
async function readCatalog(response){
  const max=32<<20,parts=[]
  let bytes=0
  for await(const part of response.body){
    bytes+=part.byteLength
    if(bytes>max)throw Error('limit')
    parts.push(part)
  }
  return JSON.parse(Buffer.concat(parts,bytes).toString('utf8'))
}
function restoreLists({songs,personal}){
  const id=n=>Number.isSafeInteger(n)&&n>0&&n<=2147483647
  if(!Array.isArray(songs)||!songs.length||songs.length>50000)throw Error('catalog')
  const rows=songs.map(t=>{
    if(!id(t?.setId)||t.mapId!==undefined&&!id(t.mapId)||typeof t.title!=='string'||typeof t.artist!=='string'||
      t.title.length>300||t.artist.length>300||typeof t.hash!=='string'||!/^[a-f0-9]{64}$/.test(t.hash))throw Error('track')
    return {setId:t.setId,mapId:t.mapId,title:t.title,artist:t.artist}
  })
  if(personal==null)return {rows,favorites:[],lists:[],collections:[]}
  if(personal.schema!==1)throw Error('schema')
  let left=100000
  function ids(items){
    if(!Array.isArray(items)||(left-=items.length)<0||
       items.some(n=>!Number.isSafeInteger(n)||n<0||n>=rows.length))throw Error('reference')
    return items
  }
  function lists(items,game=false){
    if(!Array.isArray(items)||items.length>3000)throw Error('lists')
    return items.map(p=>{
      if(typeof p?.name!=='string'||!p.name.trim()||p.name.length>90||
        game&&!['stable','lazer'].includes(p.source))throw Error('list')
      return {name:p.name.trim(),songs:ids(p.songs),...(game?{source:p.source}:{})}
    })
  }
  const data={rows,favorites:ids(personal.favorites).slice(),lists:lists(personal.lists),collections:lists(personal.collections??[],true)}
  if(personal.detached!==undefined){
    if(!Array.isArray(personal.detached)||(left-=personal.detached.length)<0)throw Error('references')
    // Walk each base list once, even when many adjacent tracks are missing.
    const extra=new Map()
    for(const entry of personal.detached){
      if(!Array.isArray(entry)||entry.length!==4)throw Error('reference')
      const [kind,index,at,r]=entry
      const group=kind==='favorites'&&index===0?data:kind==='lists'||kind==='collections'?data[kind][index]:null
      const key=group===data?'favorites':'songs'
      if(!Number.isSafeInteger(index)||!group||!Number.isSafeInteger(at)||!r||typeof r.title!=='string'||
         typeof r.artist!=='string'||r.setId!==undefined&&!id(r.setId)||r.mapId!==undefined&&(!r.setId||!id(r.mapId)))throw Error('reference')
      const ref=track(r)
      if(!ref||ref.title!==r.title||ref.artist!==r.artist)throw Error('reference')
      if(!ref.setId)ref.shared=true
      const state=extra.get(group)||{key,items:[],n:0}
      if(at<state.items.length||at>state.items.length+group[key].length-state.n)throw Error('position')
      while(state.items.length<at)state.items.push(group[key][state.n++])
      state.items.push(rows.length)
      rows.push(ref)
      extra.set(group,state)
    }
    for(const [group,{items,n,key}] of extra)group[key]=items.concat(group[key].slice(n))
  }
  return data
}
function create(dir,storage,library,request=fetch,collections=()=>[]){
  const path=join(dir,'cloud-preview.bin')
  let personal,session,rank,version=0,timer,status='login',tail=Promise.resolve(),retryAt=0
  const digest=require('./room-file.cjs').create(library,50000,512*1024)
  function persist(){
    if(!session)return
    session.memoryOnly=true
    try{
      if(!storage.isEncryptionAvailable()||storage.getSelectedStorageBackend?.()==='basic_text')return
      const encrypted=storage.encryptString(JSON.stringify({...session,memoryOnly:false}))
      fs.writeFileSync(path+'.tmp',encrypted,{mode:0o600})
      fs.renameSync(path+'.tmp',path)
      session.memoryOnly=false
    }catch{ /* Keep the active session in memory while the keyring is locked. */ }
  }
  // A new sign-in (or a cleared renderer profile) must finish a read and
  // commit the merge locally before any catalog can replace the remote one.
  let reading,receipt,previousSongs
  async function restore(id,checkpoint){
    const user=session
    if(!user||user.id!==id)return {error:'login'}
    if(checkpoint&&checkpoint===user.receipt&&user.references!==undefined&&!user.waiting){
      receipt=checkpoint
      return {receipt}
    }
    if(reading?.user===user)return reading.promise
    // Cancel previous pending saves before re-reading after a renderer reset.
    version++
    clearTimeout(timer)
    receipt=personal=rank=undefined
    const task={user}
    reading=task
    status='…'
    task.promise=(async()=>{
      try{
        const response=await request(endpoint,{method:'GET',redirect:'error',signal:AbortSignal.timeout(30000),
          headers:{Authorization:'Bearer '+user.token}})
        if(user!==session)return {error:'login'}
        if(response.status===401){logout();return {error:'login'}}
        if(response.status!==200&&response.status!==404)throw Error('offline')
        const snapshot=response.status===200?await readCatalog(response):null
        if(user!==session)return {error:'login'}
        const data=response.status===200?restoreLists(snapshot):null
        previousSongs=snapshot?.songs.map(t=>t.setId+':'+t.hash)
        if(!snapshot)user.inputStamp=user.stamp=user.catalog=undefined
        user.waiting=!!previousSongs?.length
        user.references=response.headers?.get('X-Wave-References')==='1'
        user.collections=response.headers?.get('X-Wave-Collections')==='1'||!!data?.collections.length
        // Persist the checkpoint only after the renderer acknowledges it.
        receipt=require('node:crypto').randomUUID()
        status='empty'
        return {receipt,data}
      }catch(e){
        if(user===session)status=e.message==='limit'?'limit':'offline'
        return {error:status}
      }finally{if(reading===task)reading=null}
    })()
    return task.promise
  }
  function publish({owner,checkpoint,...snapshot}){
    if(!session||session.id!==owner||!receipt||receipt!==checkpoint||
      !Array.isArray(snapshot.favorites)||!Array.isArray(snapshot.lists))return false
    if(session.receipt!==receipt){
      session.receipt=receipt
      persist()
    }
    schedule(snapshot)
    return true
  }
  function logout(){
    reading=receipt=previousSongs=rank=personal=undefined
    version++;clearTimeout(timer);session=null;status='login';retryAt=0
    fs.rmSync(path,{force:true})
    fs.rmSync(path+'.tmp',{force:true})
  }
  function login(id,token){
    logout()
    if(!token?.startsWith('pc.'))return
    session={id,token,memoryOnly:true}
    persist()
    schedule()
  }
  function resume(id){
    if(!id)return true
    if(session){
      if(session.id===id&&session.memoryOnly)persist()
      return !session.memoryOnly
    }
    try{
      if(!fs.existsSync(path))return true
      if(storage.getSelectedStorageBackend?.()==='basic_text')return false
      const data=JSON.parse(storage.decryptString(fs.readFileSync(path)))
      if(data.id===id&&typeof data.token==='string'&&data.token.startsWith('pc.')){
        session=data
        schedule()
      }
      return true
    }catch{return false}
  }
  async function upload(job,user,full=false){
    if(job!==version||!user)return
    // Keep popularity stable between library changes. Reordering every play
    // invalidates all positional references on the phone.
    const top=user.top??rank
    // Collections in osu! are read-only here. Only a capable gateway
    // receives their source, label and track positions, never the ID/path.
    const groups=user.collections&&personal?collections():[]
    const order=new Map(top.map((url,i)=>[url,i]))
    // The renderer supplies ordering, never arbitrary file access or upload paths.
    const index=library()
    if(previousSongs?.length>index.size){status=index.size?'partial':'empty';return}
    const rows=Array.isArray(personal?.order)&&personal.order.length
      ?[...new Set(personal.order)].map(url=>index.get(url)).filter(Boolean)
      :[...index.values()].sort((a,b)=>(order.get(a.audio)??Infinity)-(order.get(b.audio)??Infinity))
    // Fingerprint the already indexed metadata in memory. An unchanged
    // account must not reopen audio files on every launch.
    const input=require('node:crypto').createHash('sha256')
    input.update(JSON.stringify([user.id,top]))
    for(const row of rows)input.update(JSON.stringify([row.audio,row.audioBytes,row.audioModified,
      row.added,row.installed,track(row),row.charts?.map(c=>c.mapId)]))
    const layout=input.copy().digest('hex')
    input.update(JSON.stringify([personal?.favorites,personal?.lists]))
    const localNames=new Set()
    for(const g of groups){
      input.update(JSON.stringify([g.source,g.name,g.songs]))
      localNames.add(g.source+':'+g.name.trim())
    }
    if(user.references)input.update('references-v1')
    if(user.collections)input.update(JSON.stringify((personal?.collections||[]).filter(g=>!localNames.has(g.source+':'+g.name))))
    const inputStamp=input.digest('hex')
    if(!user.waiting&&user.inputStamp===inputStamp&&user.songCount){
      status='✓ '+user.songCount
      return
    }
    // A personal edit needs positions, not another full read of the library.
    // Reuse only the acknowledged layout for this account and catalog. The
    // encrypted session stores the exceptions to a sequential row order.
    const reuse=!full&&!user.waiting&&personal&&user.catalog&&user.layout===layout&&Array.isArray(user.duplicates)
    const duplicates=reuse?new Map(user.duplicates):new Map()
    const songs=[],seen=new Map(),refs=new Map()
    let incomplete=false
    function remember(key,index){
      refs.set(key,refs.has(key)&&refs.get(key)!==index?-1:index)
    }
    const detached=[]
    function ids(list,kind,index){
      const ids=[]
      for(const row of list){
        const exact=refs.get(row.setId+':'+row.mapId)
        const n=exact??refs.get(String(row.setId))
        // A collapsed set can point to another recording. Preserve the
        // exact chart ID if the catalog representative differs.
        if(n>=0&&(!user.references||!row.mapId||row.mapId===songs[n].mapId)){ids.push(n);continue}
        if(user.references){
          const ref=track(row)
          if(ref)detached.push([kind,index,ids.length,ref])
          else throw Error('reference')
          ids.push(null)
        }
      }
      return ids.filter(n=>n!==null)
    }
    for(const [position,row] of rows.entries()){
      if(job!==version)return
      if(!row.installed||!row.audioBytes||row.audioBytes>128<<20)continue
      const hash=reuse?null:await digest(row.audio)
      if(!reuse&&!hash){incomplete=true;continue}
      const key=reuse?null:row.setId+':'+hash
      const duplicate=duplicates.get(position)
      const prior=reuse?(duplicate===undefined?null:{index:duplicate,entry:songs[duplicate]}):seen.get(key)
      const index=prior?.index??songs.length
      remember(String(row.setId),index)
      for(const chart of [row,...(row.charts||[])])if(chart.mapId)remember(row.setId+':'+chart.mapId,index)
      if(prior){
        if(!reuse&&duplicates.size<=4096)duplicates.set(position,index)
        const id=track(row).mapId
        if(order.has(row.audio))prior.entry.popular=true
        if(!prior.entry.mapId&&id)prior.entry.mapId=id
        continue
      }
      if(songs.length>=50000)throw Error('limit')
      const entry=reuse?{mapId:track(row).mapId}:{...track(row),hash,bytes:row.audioBytes,...(order.has(row.audio)?{popular:true}:{})}
      if(!reuse)seen.set(key,{entry,index})
      songs.push(entry)
    }
    if(job!==version)return
    if(!songs.length){status='empty';return}
    if(incomplete||previousSongs?.some(key=>!seen.has(key))){
      status='partial'
      return
    }
    const listName=value=>typeof value==='string'&&!/(file:|:\/\/|[a-z]:[\\/]|^~?\/|[\\\0-\x1f])/i.test(value)?value.trim().slice(0,90):''
    const data=personal&&{schema:1,favorites:ids(personal.favorites,'favorites',0),
      lists:personal.lists.filter(p=>listName(p.name)).map((p,i)=>({name:listName(p.name),songs:ids(p.songs,'lists',i)}))}
    if(user.collections&&data){
      const game=[],names=new Set()
      for(const group of groups){
        const name=listName(group.name)
        if(!name)continue
        const local=group.songs.map(url=>index.get(url)).filter(Boolean)
        game.push({source:group.source,name,songs:ids(local,'collections',game.length)})
        names.add(group.source+':'+name)
      }
      for(const group of personal.collections||[]){
        const name=listName(group.name)
        if(name&&!names.has(group.source+':'+name))game.push({source:group.source,name,songs:ids(group.songs,'collections',game.length)})
      }
      if(game.length)data.collections=game
    }
    if(detached.length)data.detached=detached
    if(data&&(data.lists.length>3000||data.collections?.length>3000||
      data.lists.concat(data.collections||[]).reduce((n,p)=>n+p.songs.length,data.favorites.length+detached.length)>100000))throw Error('limit')
    if(reuse&&songs.length!==user.songCount)return upload(job,user,true)
    const songStamp=reuse?user.songStamp:require('node:crypto').createHash('sha256').update(JSON.stringify(songs)).digest('hex')
    const raw=reuse?null:Buffer.from(JSON.stringify({songs,personal:data}))
    if(raw&&raw.length>32<<20)throw Error('limit')
    const stamp=raw?require('node:crypto').createHash('sha256').update(raw).digest('hex'):undefined
    if(job!==version)return
    if(reuse||user.stamp!==stamp){
      const send=body=>request(endpoint,{method:'POST',redirect:'error',signal:AbortSignal.timeout(20000),
        headers:{Authorization:'Bearer '+user.token,'Content-Type':'application/json'},body:JSON.stringify(body)})
      let r
      if(!full&&data&&user.catalog&&user.songStamp===songStamp&&Buffer.byteLength(JSON.stringify(data))<=65536){
        r=await send({catalog:user.catalog,count:songs.length,personal:data})
        if(job!==version)return
      }
      if(!r||r.status===409||r.status===400){
        if(reuse)return upload(job,user,true)
        const blob=await gzip(raw)
        if(blob.length>3<<20)throw Error('limit')
        if(job!==version)return
        r=await send({blob:blob.toString('base64')})
        if(job!==version)return
        if(r.status===204){
          user.catalog=r.headers?.get('X-Wave-Catalog')||undefined
          user.songStamp=songStamp
          user.top=top
        }
      }
      if(r.status===401){if(user===session)logout();return}
      if(r.status===429){
        const delay=Math.max(1,Math.min(86400,Number(r.headers?.get('Retry-After'))||60))
        retryAt=Date.now()+delay*1000
        schedule()
        return
      }
      if(r.status===400||r.status===413)throw Error('limit')
      if(r.status!==204)throw Error('upload')
      user.stamp=stamp
      if(!user.collections&&r.headers?.get('X-Wave-Collections')==='1'){
        user.collections=true
        persist()
        schedule()
        return
      }
    }
    previousSongs=undefined
    user.waiting=false
    if(!reuse){
      user.layout=user.catalog&&duplicates.size<=4096?layout:undefined
      user.duplicates=user.layout?[...duplicates]:undefined
    }
    user.inputStamp=inputStamp
    user.songCount=songs.length
    persist()
    status='✓ '+songs.length
  }
  let partialScan=false
  function incomplete(value){
    if(partialScan===value)return
    partialScan=value
    if(!value){schedule();return}
    version++
    clearTimeout(timer)
    if(session)status='partial'
  }
  function schedule(frequent){
    if(frequent===undefined&&rank===undefined)return // Wait for the renderer to supply lists before replacing a snapshot.
    frequent??=rank
    if(frequent&&Array.isArray(frequent.favorites)&&Array.isArray(frequent.lists)){
      personal=frequent
      frequent=frequent.frequent
    }
    rank=Array.isArray(frequent)?frequent.slice(0,50):[]
    if(!session||!library())return
    if(partialScan){status='partial';return}
    const job=++version,user=session
    clearTimeout(timer)
    if(retryAt>Date.now()){
      status='cooldown'
      timer=setTimeout(()=>schedule(),retryAt-Date.now()+250)
      return
    }
    status='…'
    timer=setTimeout(()=>{
      tail=tail.then(()=>upload(job,user)).catch(e=>{
        if(job!==version)return
        status=e.message==='limit'?'limit':'offline'
        if(status==='offline')timer=setTimeout(()=>schedule(),120000)
      })
    },session.catalog?5000:1800)
  }
  async function remove(){
    if(!session)return
    const user=session
    version++;clearTimeout(timer)
    await tail
    const response=await request(endpoint,{method:'DELETE',redirect:'error',signal:AbortSignal.timeout(15000),
      headers:{Authorization:'Bearer '+user.token}})
    if(response.status!==204)throw Error('delete')
    if(session===user)logout()
  }
  async function progress({id,device,generation,badges,seen,rows}){
    const user=session
    if(!user||user.id!==id)return {error:'login'}
    try{
      let blob=null
      if(rows){
        const encode=async value=>{
          const raw=Buffer.from(JSON.stringify(value))
          if(raw.length>16<<20)return null
          const encoded=(await gzip(raw,{level:3})).toString('base64')
          return encoded.length<=3145728?encoded:null
        }
        blob=await encode(rows)
        if(!blob&&rows.length===5)blob=await encode(rows.slice(0,4))
        if(!blob)return {error:'limit'}
      }
      if(user!==session)return {error:'login'}
      const response=await request('https://connect.osuwave.app/api/progress',{
        method:'POST',redirect:'error',signal:AbortSignal.timeout(12000),
        headers:{Authorization:'Bearer '+user.token,'Content-Type':'application/json'},
        body:JSON.stringify({device,generation,badges,seen,blob})})
      if(response.status===401)return {error:'login'}
      if(response.status===413)return {error:'limit'}
      if(!response.ok)return {error:'offline'}
      const data=await response.json()
      if(user!==session||!Number.isSafeInteger(data?.revision)||!Number.isSafeInteger(data.generation)||
        !Number.isInteger(data.badges)||data.badges<0||data.badges>7)return {error:'offline'}
      if(data.peers!==null){
        const unzip=promisify(require('node:zlib').gunzip)
        let remaining=32<<20
        if(!Array.isArray(data.peers)||data.peers.length>16)return {error:'limit'}
        for(let i=0;i<data.peers.length;i++){
          const bytes=await unzip(Buffer.from(data.peers[i],'base64'),{maxOutputLength:remaining})
          remaining-=bytes.length
          data.peers[i]=JSON.parse(bytes)
        }
      }
      return user===session?data:{error:'login'}
    }catch{return {error:'offline'}}
  }
  async function supporter(){
    const user=session
    if(!user)return 'login'
    const response=await request(supportEndpoint+'?badge=1',{signal:AbortSignal.timeout(8000),
      redirect:'error',headers:{Authorization:'Bearer '+user.token}})
    if(user!==session)return false
    if(response.status===401){logout();return 'login'}
    if(!response.ok)return 'offline'
    const data=await response.json()
    if(user!==session)return false
    return typeof data?.supporter==='boolean'?data.supporter:'offline'
  }
  async function appearance({id,frame,glow,motion='still',initial=false}){
    const user=session
    if(!user||!Number.isSafeInteger(id)||id<1)return null
    const write=frame!==undefined
    if(write&&Number(user.id)!==id)return null
    const params=new URLSearchParams({appearance:id})
    if(write){params.set('frame',frame);params.set('glow',glow);params.set('motion',motion)}
    if(write&&initial)params.set('initial','1')
    const response=await request(supportEndpoint+'?'+params,{
      method:write?'PUT':'GET',signal:AbortSignal.timeout(9000),redirect:'error',cache:'no-store',
      headers:{Authorization:'Bearer '+user.token}})
    // The pre-styles gateway rejects every PUT with 403 and an empty object.
    // Only the dedicated status request establishes this account's entitlement.
    if(user!==session||(!response.ok&&response.status!==403))return null
    const data=await response.json()
    // Older gateways ignore the query and return the viewer's payment status.
    if(user!==session||!data?.frame||!data.glow||typeof data.supporter!=='boolean')return null
    if(!response.ok&&data.supporter)return null
    return {supporter:data.supporter,frame:data.frame,glow:data.glow,motion:data.motion||'still'}
  }
  return {login,resume,logout,restore,publish,incomplete,schedule,remove,supporter,appearance,progress,flush:persist,temporary:()=>!!session?.memoryOnly,active:()=>!!session,state:()=>status}
}
module.exports={create,installed,restoreLists}
