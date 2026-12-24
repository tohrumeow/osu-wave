// Private Preview companion. Serves only an export from export-audio.cjs.
const fs=require('node:fs'), path=require('node:path'), os=require('node:os')
const https=require('node:https'), http=require('node:http')
const {randomBytes, X509Certificate}=require('node:crypto')
const {execFileSync}=require('node:child_process')
const assert=require('node:assert/strict')
const secret=()=>randomBytes(24).toString('hex')
const MB=1024*1024
function identity(host){
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'wave-cert-'))
  const passphrase=secret(), key=path.join(dir,'preview.p12')
  const tool=(...args)=>execFileSync(process.env.WAVE_KEYTOOL||'keytool',[...args,'-alias','wave','-keystore',key,'-storepass:env','WAVE_PASS'],
    {windowsHide:true,env:{...process.env,WAVE_PASS:passphrase},stdio:['ignore','pipe','pipe']})
  try {
    tool('-genkeypair','-storetype','PKCS12','-keyalg','RSA','-keysize','2048','-dname','CN=Wave Connect','-validity','2','-ext','SAN=ip:'+host)
    const pin=new X509Certificate(tool('-exportcert')).fingerprint256.replaceAll(':','').toLowerCase()
    return {ca:tool("-exportcert","-rfc"),tls:{pfx:fs.readFileSync(key),passphrase,minVersion:'TLSv1.2'},pin}
  } finally {fs.rmSync(dir,{recursive:true,force:true})}
}
function library(root){
  function regular(name,max){
    const file=path.join(root,name), stat=fs.lstatSync(file)
    assert(stat.isFile() && stat.nlink===1 && stat.size<=max)
    return file
  }
  const catalog=fs.readFileSync(regular('Library.osuwave',24*MB))
  const {rate,songs}=JSON.parse(fs.readFileSync(regular('Connect.json',32*MB)))
  assert([64,96,128].includes(rate)&&songs.length>0&&songs.length<=50000)
  const files=new Map()
  for(const s of songs){
    const {id,offset,length,bytes}=s
    assert([id,offset,length,bytes].every(Number.isSafeInteger) && id>0 && id<=999999 && !files.has(id))
    assert(offset>0 && length>0 && length<=128*MB && offset+length<=bytes && bytes<=144*MB)
    files.set(id,{...s,name:String(id).padStart(6,'0')+'.zip'})
  }
  const {lists,favorites}=JSON.parse(catalog)
  const key=s=>JSON.stringify([s.artist,s.title,s.setId,s.mapId])
  const ids=new Map(songs.map(s=>[key(s),s.id]))
  const groups=[{name:'♥',songs:favorites},...lists].map(g=>({name:g.name,ids:g.songs.map(s=>ids.get(key(s))).filter(Boolean)})).filter(g=>g.ids.length)
  const list=JSON.stringify({songs,rate,groups})
  assert(Buffer.byteLength(list)<=32*MB)
  function send(res,s,start,end,type){
    const name=regular(s.name,144*MB)
    assert(fs.statSync(name).size===s.bytes)
    res.setHeader('Content-Type',type)
    res.setHeader('Content-Length',end-start+1)
    const stream=fs.createReadStream(name,{start,end})
    stream.on('error',()=>res.destroy()).pipe(res)
    res.on('close',()=>stream.destroy())
  }
  return {list,catalog,files,send}
}
function matrix(link){
  try{
    const paths=[__dirname,path.join(path.dirname(process.execPath),'node_modules/npm'),'/usr/share/nodejs/npm','/usr/local/lib/node_modules/npm']
    const QR=require(require.resolve('qrcode-terminal/vendor/QRCode',{paths}))
    const qr=new QR(-1,1)
    qr.addData(link)
    qr.make()
    return qr.modules
  }catch{return null}
}
// Matching is a discovery hint only. The PC must approve the six digits even for a match.
function accountTag(pin,id){
  return require('node:crypto').createHash('sha256').update(pin+'.'+id).digest('hex')
}
// Phone files stay on the phone. Only the authenticated session can answer a
// single outstanding play request; the desktop never supplies a filesystem path.
function phoneLibrary(){
  let wake,art
  function endArt(result=[]){
    if(!art)return
    clearTimeout(art.timer)
    art.resolve(result)
    art=null
  }
  function covers(key,ids){
    if(!status()||key!==version||art||!Array.isArray(ids)||!ids.length||ids.length>6||
       !ids.every(i=>Number.isInteger(i)&&songs[i]))return []
    return new Promise(resolve=>{
      art={ids,resolve,request:secret(),timer:setTimeout(endArt,8000)}
      wake?.()
    })
  }
  function progress(){
    return pending?{id:pending.id,loaded:pending.loaded||0,total:pending.total||0}:null
  }
  let songs=[],version='',pending,touched=0,receiving=false
  function cancel(){
    if(!pending)return
    clearTimeout(pending.timer)
    pending.resolve(null)
    pending=null
  }
  function clear(){cancel();endArt();wake?.();songs=[];version='';touched=0}
  function status(){
    if(!receiving&&Date.now()-touched>18000)clear()
    return version
  }
  function tracks(key){return status()&&version===key?songs:[]}
  function audio(key,id){
    if(!status()||key!==version||!Number.isInteger(id)||!songs[id])return null
    cancel()
    return new Promise(resolve=>{
      pending={id,resolve,request:secret(),timer:setTimeout(cancel,60000)}
      wake?.()
    })
  }
  async function receive(req,valid){
    const kind=req.url.slice('/device/'.length)
    const list=kind==='catalog',request=pending
    if(kind==='stop'){clear();return 'ok'}
    if(kind==='wait'){
      if(!status())return 'refresh'
      touched=Date.now()
      if(!pending&&!art&&!wake)await new Promise(resolve=>{
        const timer=setTimeout(()=>wake?.(),2500)
        wake=()=>{clearTimeout(timer);wake=null;resolve()}
      })
      if(!valid()||!version)return 'refresh'
      if(!pending&&art)return 'art/'+art.request+'/'+art.ids.join(',')
      return pending?pending.request+'/'+pending.id:'idle'
    }
    const artwork=art&&kind==='art/'+art.request?art:null
    if(kind==='poll'){
      if(!status())return 'refresh'
      touched=Date.now()
      return request?request.request+'/'+request.id:'idle'
    }
    if(!list&&!artwork&&(!request||kind!=='audio/'+request.request))throw Error()
    const size=Number(req.headers['content-length'])
    if(receiving||!Number.isSafeInteger(size)||size<1||size>(artwork?2:list?12:128)*MB)throw Error()
    receiving=true
    if(!list&&!artwork)request.total=size
    try{
      const data=Buffer.alloc(size)
      let n=0
      for await(const part of req){
        if(!valid()||n+part.length>size)throw Error()
        if(!list&&!artwork&&request!==pending)throw Error()
        part.copy(data,n);n+=part.length
        if(!list&&!artwork)request.loaded=n
      }
      if(!valid()||n!==size)throw Error()
      if(artwork){
        if(artwork!==art)throw Error()
        const images=JSON.parse(data.toString('utf8'))
        if(!Array.isArray(images)||images.length!==art.ids.length)throw Error()
        endArt(images.map(v=>typeof v==='string'&&v.length<280000&&v.startsWith('/9j/')&&/^[a-zA-Z0-9+/=]+$/.test(v)?v:''))
      }else if(list){
        const rows=JSON.parse(data.toString('utf8'))
        if(!Array.isArray(rows)||rows.length>50000)throw Error()
        const normalized=rows.map(row=>{
          const name=v=>typeof v==='string'?v.slice(0,256):''
          const id=v=>Number.isSafeInteger(v)&&v>0&&v<=2147483647?v:0
          return {title:name(row.title),artist:name(row.artist),mapId:id(row.mapId),setId:id(row.setId),modes:id(row.modes)&15}
        })
        clear()
        songs=normalized
        version=randomBytes(12).toString('hex')
      }else{
        if(request!==pending)throw Error()
        clearTimeout(request.timer)
        request.resolve(data)
        pending=null
      }
      touched=Date.now()
      return 'ok'
    }finally{receiving=false}
  }
  return {clear,status,tracks,audio,receive,covers,progress}
}
function create(root,host,approve,cert=identity(host),trust={}){
  const device=phoneLibrary()
  const db=typeof root==='string'?library(root):root
  let confirm,peer='',cached,confirmUntil=0
  const link=()=>'osuwave://connect/'+host+'/'+server.address().port+'/'+cert.pin+'/'+ticket
  let advertised
  function discover(){
    advertised?.()
    if(!trust.owner||!ticket)return
    const {Bonjour}=require('bonjour-service')
    const network=new Bonjour({interface:host,bind:'0.0.0.0',ttl:255},()=>{})
    network.server.mdns.on('error',()=>{})
    const name='Wave-'+cert.pin.slice(0,12)
    const service=network.publish({type:'osuwave',name,host:name+'.local',port:server.address().port,
      disableIPv6:true,txt:{ip:host,pin:cert.pin,match:accountTag(cert.pin,trust.owner).slice(0,16)}})
    const records=service.records.bind(service)
    service.records=()=>records().filter(r=>r.type!=='A'||r.data===host)
    service.on('error',()=>{})
    const timer=setTimeout(()=>advertised?.(),120000)
    advertised=()=>{
      clearTimeout(timer)
      advertised=null
      network.unpublishAll(()=>network.destroy())
    }
  }
  const allow=approve||((ip,code)=>new Promise(resolve=>{
    peer=ip
    if(require.main===module)console.log('Phone '+ip+' · enter the code shown on your phone to allow or no to deny.')
    confirmUntil=Math.min(expires,Date.now()+60000)
    const timeout=setTimeout(()=>confirm?.('no'),Math.max(0,confirmUntil-Date.now()))
    confirm=line=>{clearTimeout(timeout);confirm=null;peer='';resolve(line===code&&Date.now()<confirmUntil)}
  }))
  let binding=trust.existing||null
  let ticket=binding?'':secret(), token='', pending=false, expires=Date.now()+120000
  // Transfers are scoped to one authenticated session. Only numeric part
  // indices and bounded offsets can be requested, never arbitrary file names.
  let parcel,lastInbox=0
  function cancelParcel(){parcel?.finish('offline');lastInbox=0}
  function receiver(){
    if(!token||Date.now()-lastInbox>30000)return
    const session=token
    return (out,parts,state)=>new Promise(resolve=>{
      if(!token||session!==token||parcel)return resolve({error:'offline'})
      const files=Array.from({length:parts},(_,i)=>path.join(out,'Phone-'+String(i+1).padStart(4,'0')+'.zip'))
      const sizes=files.map(file=>fs.statSync(file).size)
      const id=randomBytes(12).toString('hex')
      state.waiting=true
      state.bytes=sizes.reduce((a,b)=>a+b,0)
      state.sent=0
      let touched=Date.now()
      const guard=setInterval(()=>{
        if(state.cancelled||Date.now()-touched>180000)parcel?.finish(state.cancelled?'cancel':'timeout')
      },300)
      parcel={id,files,sizes,state,info:JSON.stringify({id,sizes,tracks:state.total}),touch(){touched=Date.now()},
        finish(reason){
          clearInterval(guard)
          parcel=null
          resolve(reason==='ok'?{delivered:true}:reason==='cancel'?{cancelled:true}:{error:reason})
        }}
    })
  }
  const local=secret()
  let command={rev:0,id:0,ms:0,play:false}, lastRequest=0,lastSeen=0, position=0, acknowledged=0
  function reply(res,status,data=''){res.writeHead(status,{'Cache-Control':'no-store'});res.end(data)}
  let mobileActive=false
  function clearActivity(){if(mobileActive)trust.presence?.(null);mobileActive=false}
  const server=https.createServer(cert.tls,async(req,res)=>{
    const auth=req.headers.authorization, url=req.url
    res.setHeader('Cache-Control','no-store')
    try {
      if(req.method==='POST'&&url.startsWith('/device/')){
        const valid=()=>!!token&&auth==='Bearer '+token
        if(!valid())return reply(res,403)
        const result=await device.receive(req,valid)
        if(!valid())return reply(res,403)
        lastRequest=Date.now()
        return reply(res,200,result)
      }
      if(req.method!=='GET')return reply(res,405)
      // A saved credential can only request a fresh session. It cannot fetch media.
      if(url==='/resume'&&binding&&auth==='Bearer '+binding.key){
        device.clear()
        trust.authenticated?.(req.socket.remoteAddress)
        cancelParcel()
        token=secret()
        lastRequest=Date.now()
        lastSeen=0
        command={rev:command.rev+1,id:0,ms:0,play:false}
        return reply(res,200,token)
      }
      const matched=trust.owner&&auth==='Bearer '+accountTag(cert.pin,trust.owner).slice(16)
      if(/^\/pair\/[0-9]{6}$/.test(url) && ticket && (auth==='Bearer '+ticket||matched) && Date.now()<expires && !pending){
        advertised?.()
        pending=true
        const current=ticket
        ticket=''
        let ok
        try { ok=await allow(req.socket.remoteAddress,url.slice(-6)) } finally {pending=false}
        if(!ok||Date.now()>=expires||res.destroyed||ticket||!current)return reply(res,403)
        if(trust.save){
          const saved={key:secret(),remote:trust.remote||'',owner:matched?trust.owner:0}
          trust.save(saved,server.address().port)
          binding=saved
          trust.authenticated?.(req.socket.remoteAddress)
        }
        token=secret()
        lastRequest=Date.now()
        return reply(res,200,token)
      }
      if(!token || auth!=='Bearer '+token) return reply(res,403)
      lastRequest=Date.now()
      const bg=/^\/background\/(\d{1,10})\/(\d{1,6})$/.exec(url)
      if(bg&&db.background){
        const image=await db.background(+bg[1],+bg[2]).catch(()=>null)
        if(!image)return reply(res,404)
        const {stream,size,type}=image
        if(res.destroyed||auth!=='Bearer '+token){stream.destroy();return reply(res,403)}
        res.writeHead(200,{'Cache-Control':'no-store','Content-Length':size,'Content-Type':type})
        res.once('close',()=>stream.destroy())
        stream.once('error',()=>res.destroy()).pipe(res)
        return
      }
      if(url==='/inbox'){
        lastInbox=Date.now()
        return reply(res,200,parcel?.info||'{}')
      }
      const transfer=/^\/inbox\/([a-f0-9]{24})\/(?:(ok|declined|failed)|(\d{1,5})\/(\d{1,9}))$/.exec(url)
      if(transfer){
        if(!parcel||parcel.id!==transfer[1])return reply(res,404)
        if(transfer[2]){parcel.finish(transfer[2]);return reply(res,200,'OK')}
        const i=+transfer[3],offset=+transfer[4]
        if(i>=parcel.files.length||offset>=parcel.sizes[i])return reply(res,416)
        const end=Math.min(offset+MB,parcel.sizes[i])
        parcel.touch()
        parcel.state.waiting=false
        parcel.state.sent=parcel.sizes.slice(0,i).reduce((a,b)=>a+b,0)+end
        return db.send(res,{dest:parcel.files[i],users:0},offset,end-1,'application/zip')
      }
      if(url==='/binding')return reply(res,200,JSON.stringify(binding||{}))
      const page=/^\/restore\/(\d{1,10})\/(\d{1,6})$/.exec(url)
      if(page){
        if(!binding||!db.restore)return reply(res,403)
        const result=await db.restore(+page[1],+page[2])
        if(!result||!binding||auth!=='Bearer '+token)return reply(res,409)
        return reply(res,200,JSON.stringify(result))
      }
      if(url==='/version')return reply(res,200,String(db.version||0))
      if(url==='/list')return reply(res,200,db.list)
      const activity=/^\/presence\/(\d{1,6})\/(\d{1,9})\/(\d{1,9})$/.exec(url)
      if(activity&&trust.presence){
        const id=+activity[1],position=+activity[2]/1000,duration=+activity[3]/1000
        if(!id){clearActivity();return reply(res,200,'OK')}
        const row=db.files.get(id)
        if(!row||duration<=0||duration>86400||position>duration)return reply(res,400)
        // The authenticated device can reference only an existing song, never supply display text or URLs.
        mobileActive=trust.presence({title:row.title,artist:row.artist,setId:row.setId,position,duration})
        return reply(res,mobileActive?200:409,'OK')
      }
      if(url==='/forget'){
        device.clear()
        cancelParcel()
        clearActivity()
        trust.clear?.()
        binding=null
        token=''
        lastSeen=0
        return reply(res,200,'OK')
      }
      if(url==='/disconnect'){
        device.clear()
        cancelParcel()
        clearActivity()
        token=''
        lastSeen=0
        return reply(res,200,'OK')
      }
      const prepare=/^\/(prepare|art|wave)\/(\d{1,6})$/.exec(url)
      if(prepare){
        const song=await db.prepare?.(+prepare[2])
        if(!song||auth!=='Bearer '+token)return reply(res,404)
        if(prepare[1]==='art'){
          if(!song.artBytes||!song.artOffset)return reply(res,404)
          return db.send(res,song,song.artOffset,song.artOffset+song.artBytes-1,'image/jpeg')
        }
        if(prepare[1]==='wave')return song.wave?reply(res,200,song.wave):reply(res,404)
        return reply(res,200,JSON.stringify({bytes:song.bytes,length:song.length,wave:song.wave?.length,art:!!song.artBytes}))
      }
      if(url==='/catalog')return reply(res,200,db.catalog)
      const poll=/^\/control\/(\d{1,10})\/(\d{1,10})$/.exec(url)
      if(poll){
        lastSeen=Date.now()
        if(+poll[1]===command.rev){position=+poll[2];acknowledged=command.rev}
        return reply(res,200,JSON.stringify(db.version?{...command,version:db.version}:command))
      }
      const m=/^\/(zip|audio)\/(\d{1,6})(?:\/(\d{1,9}))?$/.exec(url)
      const s=m&&(db.prepare?await db.prepare(+m[2]):db.files.get(+m[2]))
      if(auth!=='Bearer '+token)return reply(res,403)
      if(!s)return reply(res,404)
      if(m[1]==='zip'){
        const start=Number(m[3]||0)
        if(start>=s.bytes)return reply(res,416)
        return db.send(res,s,start,m[3]?Math.min(start+1048575,s.bytes-1):s.bytes-1,'application/zip')
      }
      if(m[1]!=='audio'||!m[3]||+m[3]>=s.length)return reply(res,416)
      const start=s.offset+Number(m[3])
      db.send(res,s,start,Math.min(start+262143,s.offset+s.length-1),'audio/mp4')
    } catch { if(!res.headersSent)reply(res,400);else res.destroy() }
  })
  server.once('listening',()=>{try{discover()}catch{}})
  server.once('close',()=>advertised?.())
  server.maxConnections=16
  server.requestTimeout=15000
  const panel=http.createServer((req,res)=>{
    try{
      if(req.headers.host!=='127.0.0.1:'+panel.address().port||req.method!=='GET')return reply(res,403)
      res.setHeader('Referrer-Policy','no-referrer')
      res.setHeader('Cache-Control','no-store')
      res.setHeader('Content-Security-Policy',"default-src 'self'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'")
      if(req.url==='/'){
        res.setHeader('Content-Type','text/html; charset=utf-8')
        return reply(res,200,fs.readFileSync(path.join(__dirname,'connect.html')))
      }
      if(!req.url.startsWith('/'+local+'/'))return reply(res,403)
      const route=req.url.slice(local.length+2)
      if(route==='list')return reply(res,200,db.list)
      if(route==='invite'){
        const active=ticket&&Date.now()<expires&&server.listening
        if(active&&!cached)cached={link:link(),qr:matrix(link())}
        return reply(res,200,JSON.stringify({peer,connected:!!token,...(active?cached:{})}))
      }
      if(req.headers['x-wave']==='local' && /^(new|revoke|no|[0-9]{6})$/.test(route)){
        if(route==='new')renew()
        else if(route==='revoke')revoke()
        else confirm?.(route)
        return reply(res,200,'{}')
      }
      if(route==='status')return reply(res,200,JSON.stringify({position,acknowledged,online:Date.now()-lastSeen<3500,rev:command.rev}))
      const action=/^set\/(\d{1,6})\/(\d{1,10})\/([01])$/.exec(route)
      if(action && req.headers['x-wave']!=='local')return reply(res,403)
      if(action && db.files.has(+action[1])){
        position=+action[2]
        command={id:+action[1],ms:position,play:action[3]==='1',rev:command.rev+1}
        return reply(res,200,JSON.stringify(command))
      }
      const audio=/^audio\/(\d{1,6})$/.exec(route)
      const song=audio&&db.files.get(+audio[1])
      if(!song)return reply(res,404)
      const range=/^bytes=(\d+)-(\d*)$/.exec(req.headers.range||'')
      let start=0,end=song.length-1
      res.setHeader('Accept-Ranges','bytes')
      if(range){
        start=+range[1]
        if(range[2])end=Math.min(end,+range[2])
        if(start>end)return reply(res,416)
        res.statusCode=206
        res.setHeader('Content-Range','bytes '+start+'-'+end+'/'+song.length)
      }
      db.send(res,song,song.offset+start,song.offset+end,'audio/mp4')
    } catch {res.destroy()}
  })
  function state(invite=false){
    const active=ticket&&Date.now()<expires&&server.listening
    if(invite&&active&&!cached)cached={link:link(),qr:matrix(link())}
    return {peer,expiresAt:peer?confirmUntil:active?expires:0,remembered:!!binding,connected:!!token,
      // Both apps check the catalog every nine seconds. A retained session
      // alone is not evidence that the phone is currently reachable.
      recent:!!token&&Date.now()-lastRequest<30000,online:!!token&&Date.now()-lastSeen<4000,position,acknowledged,rev:command.rev,
      ...(invite&&active?cached:{})}
  }
  function control(id,ms,play,volume=1){
    if(id!==0&&!db.files.has(id))throw Error('Missing recording')
    position=ms
    command={id,ms,play,volume,rev:command.rev+1}
  }
  function revoke(){
    device.clear()
    cancelParcel()
    clearActivity()
    advertised?.()
    confirm?.('no')
    cached=null
    binding=null
    token=ticket=''
    lastSeen=0
    command={rev:command.rev+1,id:0,ms:0,play:false}
    server.closeAllConnections()
  }
  function renew(){trust.clear?.();revoke();ticket=secret();expires=Date.now()+120000;discover()}
  return {device,server,panel,revoke,renew,state,control,receiver,answer:line=>confirm?.(line),link,
    controller:()=>'http://127.0.0.1:'+panel.address().port+'/#'+local}
}
if(require.main===module){
  const [root,host]=process.argv.slice(2)
  const hosts=Object.values(os.networkInterfaces()).flat().map(i=>i.address).filter(ip=>/^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.)/.test(ip))
  if(!root||!hosts.includes(host)){
    console.log('node mobile/connect.cjs Phone IP · '+hosts.join(', '))
    process.exitCode=1
    return
  }
  const cli=require('node:readline').createInterface({input:process.stdin,output:process.stdout})
  const app=create(root,host)
  function show(){
    const link=app.link()
    try {
      const paths=[__dirname,path.join(path.dirname(process.execPath),'node_modules/npm'),'/usr/share/nodejs/npm','/usr/local/lib/node_modules/npm']
      require(require.resolve('qrcode-terminal',{paths})).generate(link,{small:true})
    }catch{ console.log('QR unavailable. Paste this invitation in Connect.') }
    console.log(link+'\nPrivate · 2 min · new = new QR · revoke = disconnect · Ctrl+C = exit')
  }
  app.panel.listen(0,'127.0.0.1',()=>console.log('PC player: '+app.controller()))
  app.server.listen(0,host,show)
  cli.on('line',line=>{
    if(line==='new'||line==='revoke'){
      if(line==='new'){app.renew();show()}else{app.revoke();console.log('Disconnected')}
    }else app.answer(line.trim())
  })
  cli.on('close',()=>{app.revoke();app.server.close();app.panel.close();app.panel.closeAllConnections()})
}
module.exports={create,identity,library,accountTag}
