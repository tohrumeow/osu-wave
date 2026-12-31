const test=require('node:test')
const assert=require('node:assert/strict')
const fs=require('node:fs')
const {join}=require('node:path')
const {pathToFileURL}=require('node:url')
const {liveLibrary,certificate,addresses}=require('../src/connect.cjs')

test('LAN background needs a paired session and the current snapshot, without preparing audio',async t=>{
  const host='127.0.0.1',cert=await certificate(host),db=liveLibrary(96)
  const app=require('../mobile/connect.cjs').create(db,host,()=>true,cert)
  const dir=fs.mkdtempSync(join(require('node:os').tmpdir(),'wave-bg-'))
  t.after(()=>{app.revoke();app.server.close();db.close();fs.rmSync(dir,{recursive:true,force:true})})
  const file=join(dir,'cover'),bytes=Buffer.from('89504e470d0a1a0a0123456789','hex')
  fs.writeFileSync(file,bytes)
  const row={title:'One',artist:'Wave',audio:'file:///missing.wav',cover:pathToFileURL(file).href,mapId:8,setId:1}
  db.refresh({tracks:new Map([[row.audio,row]]),collections:[]})
  assert.equal(JSON.parse(db.list).backgrounds,true)
  await new Promise(resolve=>app.server.listen(0,host,resolve))
  const get=(path,key)=>new Promise((resolve,reject)=>{
    require('node:https').get({host,port:app.server.address().port,path,ca:cert.ca,agent:false,
      headers:{authorization:'Bearer '+key}},res=>{
        const parts=[]
        res.on('data',data=>parts.push(data))
        res.on('end',()=>resolve({status:res.statusCode,data:Buffer.concat(parts)}))
      }).on('error',reject)
  })
  const ticket=app.link().split('/').pop()
  assert.equal((await get('/background/1/1',ticket)).status,403)
  const token=(await get('/pair/123456',ticket)).data.toString()
  assert.deepEqual(await get('/background/1/1',token),{status:200,data:bytes})
  assert.equal((await get('/background/2/1',token)).status,404)
  fs.writeFileSync(file,'not a valid image header')
  assert.equal((await get('/background/1/1',token)).status,404)
  assert.equal(db.cached,0)
  for(const path of ['/playlists/0','/profile/1','/playlist-art/'+'0'.repeat(32)])
    assert.equal((await get(path,token)).status,403)
  const status=await new Promise((resolve,reject)=>{
    require('node:https').request({host,port:app.server.address().port,path:'/device/playlist-edit',method:'POST',
      ca:cert.ca,agent:false,headers:{authorization:'Bearer '+token}},res=>{
      res.resume()
      resolve(res.statusCode)
    }).on('error',reject).end('{}')
  })
  assert.equal(status,403)
  app.revoke()
  assert.equal((await get('/playlists/0',token)).status,403)
})

test('Linux invitations prefer the active LAN over bridges and VPNs',()=>{
  const nic=address=>[{address,family:'IPv4',internal:false}]
  const all={docker0:nic('172.17.0.1'),tun0:nic('10.0.0.2'),wlp2s0:nic('192.168.3.8'),enp3s0:nic('192.168.1.8')}
  const route=(name,metric)=>[name,'00000000','0101A8C0','0003',0,0,metric,'00000000'].join(' ')
  assert.deepEqual(addresses(all,[route('tun0',1),route('wlp2s0',600),route('enp3s0',100)].join('\n')),
    ['192.168.1.8','192.168.3.8','10.0.0.2','172.17.0.1'])
  assert.equal(addresses(all,'')[0],'192.168.3.8')
})

test('linked edits reject stale data, invalid actions and a pairing lost during a write',async t=>{
  const db=liveLibrary(96)
  t.after(()=>db.close())
  const a={title:'One',artist:'Wave',audio:'file:///sample/a.wav',mapId:8,setId:1}
  const b={title:'Two',artist:'Wave',audio:'file:///sample/b.wav',mapId:9,setId:2}
  const key=require('node:crypto').randomUUID()
  const linked=[{key,name:'Night',songs:[a.audio],cover:'data:image/webp;base64,QUJD'}]
  const library={tracks:new Map([[a.audio,a],[b.audio,b]]),collections:[{name:'Practice',songs:[a.audio]}]}
  const backup={format:'osu-wave-data',version:1,lists:[{name:'Night',songs:[a]}],favorites:[],linked}
  db.refresh(library,backup)
  const {cursor,version,groups:[row]}=JSON.parse(db.playlists(0))
  assert.equal(db.artwork(row.art).toString(),'ABC')
  assert.doesNotMatch(db.playlists(0),/file:|base64/)
  assert.deepEqual(JSON.parse(db.playlists(cursor)),{version,cursor})
  const update={key,version,tag:row.tag,op:'tracks',add:[2],remove:[1]}
  let paired=true
  const valid=()=>paired
  for(const bad of [{version:0},{key:'unknown'},{tag:''},{add:[2,2]},{add:[1]},{remove:[2]},
    {remove:[99]},{add:[3]},{op:'cover',jpeg:'/9j/bad'},{op:'rename',to:'file:///wrong'},
    {op:'rename',to:'C:\\Music'},{op:'rename',to:'../secret'}])
    assert.equal(await db.requestEdit({...update,...bad},valid),'conflict')
  const heart={op:'favorite',version,trackId:1,liked:true}
  for(const bad of [{version:0},{trackId:9999},{trackId:'1'},{liked:1}]){
    assert.equal(await db.requestEdit({...heart,...bad},valid),'conflict')
  }
  assert.equal(await db.requestEdit(heart,()=>false),'conflict')
  for(const liked of [true,false]){
    const wrote=db.requestEdit({...heart,liked},valid)
    assert.equal(db.rename.audio,a.audio)
    assert.equal(db.rename.liked,liked)
    db.answerRename(db.rename.id,true)
    assert.equal(await wrote,'saved')
  }
  const first=db.requestEdit(update,valid),id=db.rename.id
  assert.deepEqual(db.rename.add,[b.audio])
  assert.deepEqual(db.rename.remove,[a.audio])
  paired=false
  assert.equal(db.rename,undefined)
  paired=true
  const second=db.requestEdit(update,valid)
  db.answerRename(id,true)
  assert.equal(await first,'conflict')
  assert.ok(db.rename)
  db.publish([{key,name:'Morning',songs:[]}])
  assert.equal(await second,'conflict')
  assert.equal(await db.requestEdit(update,valid),'conflict')
  assert.equal(db.artwork(row.art),null)
  db.legacy()
  assert.deepEqual(JSON.parse(db.list).groups.filter(p=>p.kind==='playlist'),[{kind:'playlist',name:'Morning',ids:[]}])
  const snapshot=db.readProfile(321)
  db.profileReply(db.profileQuery.id,{id:321,badges:3,recent:[[a.audio,1000],['file:///other',1001]]})
  assert.deepEqual(JSON.parse(await snapshot).recent,[[1,1000]])
  const full=db.readProfile(321)
  db.profileReply(db.profileQuery.id,{id:321,recent:Array.from({length:1000},(_,i)=>[b.audio,5000-i])})
  const history=JSON.parse(await full).recent
  assert.equal(history.length,1000)
  assert.deepEqual(history.at(-1),[2,4001])
  db.refresh(library,{...backup,linked:undefined})
  assert.equal(db.playlists(0),null)
})

test('paired playlist rename is serial, versioned and excludes collections',async t=>{
  const db=liveLibrary(96)
  t.after(()=>db.close())
  const a={title:'One',artist:'Wave',audio:'file:///sample/a.wav',mapId:8,setId:1}
  db.refresh({tracks:new Map([[a.audio,a]]),collections:[{name:'Practice',songs:[a.audio]}]},
    {format:'osu-wave-data',version:1,lists:[{name:'Night',songs:[a]}],favorites:[]})
  const request={version:db.version,from:'Night',to:'Morning'}
  const valid=()=>true
  for(const change of [{from:'osu! · Practice'},{from:'♥'},{version:0},{to:''},{to:'a\nb'}])
    assert.equal(await db.requestRename({...request,...change},valid),'conflict')
  const result=db.requestRename(request,valid)
  assert.equal(db.rename.from,'Night')
  assert.equal(await db.requestRename(request,valid),'conflict')
  db.answerRename(db.rename.id,true)
  assert.equal(await result,'saved')
  assert.equal(db.rename,undefined)
})

test('live library keeps stable IDs across reordering and exports only portable metadata',async t=>{
  const db=liveLibrary(96)
  t.after(()=>db.close())
  const a={title:'One',artist:'Wave',audio:'file:///secret/a.wav',mapId:8,setId:1,charts:[{mapId:22}],audioBytes:4500}
  const b={title:'Two',artist:'Wave',audio:'file:///secret/b.wav',mapId:9,setId:2}
  const c={title:'Remote',artist:'Wave',audio:'https://example.com/audio'}
  const snapshot=rows=>({tracks:new Map(rows.map(s=>[s.audio,s])),collections:[{name:'Practice',songs:[a.audio]}]})
  db.refresh(snapshot([a,b,c]),{format:'osu-wave-data',version:1,lists:[],favorites:[{setId:1,mapId:22}],frequent:{name:'Top',songs:[b]}})
  const list=JSON.parse(db.list)
  assert.equal(list.songs.length,2)
  assert.equal(list.version,1)
  assert.deepEqual(list.groups.map(g=>g.kind),['favorites','frequent','library','collection'])
  assert.deepEqual(list.groups.map(g=>g.ids),[[1],[2],[1,2],[1]])
  assert.doesNotMatch(db.list+db.catalog,/file:|secret|example\.com|Remote/)
  db.refresh(snapshot([a,b,c]),{format:'osu-wave-data',version:1,lists:[],favorites:[],order:[b.audio,'file:///not-indexed',a.audio]})
  assert.deepEqual(JSON.parse(db.list).songs.map(s=>s.title),['Two','One'])
  assert.doesNotMatch(db.list+db.catalog,/file:|secret|not-indexed/)
  db.refresh(snapshot([b,a]))
  assert.equal(db.id(a.audio),1)
  db.refresh(snapshot([{...a,audioBytes:9999}]))
  assert.equal(db.id(a.audio),3)
  assert.equal(db.prepare(1),undefined)
  assert.equal(db.prepare(2),undefined)
  assert.equal(db.cached,0)
})
test('on-demand FFmpeg merges concurrent jobs and removes temporary audio at disconnect',async t=>{
  const dir=fs.mkdtempSync(join(require('node:os').tmpdir(),'connect-wav-'))
  const db=liveLibrary(64)
  t.after(async()=>{await db.close();fs.rmSync(dir,{recursive:true,force:true})})
  const file=join(dir,'song.wav')
  const wave=Buffer.alloc(8044,128)
  wave.write('RIFF',0);wave.writeUInt32LE(wave.length-8,4);wave.write('WAVEfmt ',8)
  wave.writeUInt32LE(16,16);wave.writeUInt16LE(1,20);wave.writeUInt16LE(1,22)
  wave.writeUInt32LE(8000,24);wave.writeUInt32LE(8000,28)
  wave.writeUInt16LE(1,32);wave.writeUInt16LE(8,34);wave.write('data',36);wave.writeUInt32LE(wave.length-44,40)
  fs.writeFileSync(file,wave)
  const audio=pathToFileURL(file).href
  db.refresh({tracks:new Map([[audio,{artist:'Fixture',title:'Test',audio}]]),collections:[]})
  const [a,b]=await Promise.all([db.prepare(1),db.prepare(1)])
  assert.equal(a,b)
  assert.equal(db.cached,a.bytes)
  const data=fs.readFileSync(a.dest)
  assert.equal(data.subarray(a.offset+4,a.offset+8).toString(),'ftyp')
  assert.equal(data.length,a.bytes)
  assert.deepEqual(fs.readFileSync(file),wave)
  await db.close()
  assert(!fs.existsSync(a.dest))
})
test('restore only exports local sets with readable audio and invalidates a stale page',async t=>{
  const dir=fs.mkdtempSync(join(require('node:os').tmpdir(),'wave-restore-'))
  const db=liveLibrary(96)
  t.after(async()=>{await db.close();fs.rmSync(dir,{recursive:true,force:true})})
  const file=join(dir,'private.mp3')
  fs.writeFileSync(file,'abc')
  const audio=pathToFileURL(file).href
  const snapshot=rows=>({tracks:new Map(rows.map(s=>[s.audio,s])),collections:[]})
  const song={setId:42,mapId:11,title:'Test',artist:'Wave',audio}
  db.refresh(snapshot([song,{...song,audio:audio+'-missing',setId:43},
    {...song,audio:'https://example.com/song.mp3'}, {title:'Local',audio:audio+'-no-id'}]))
  const page=await db.restore(1,0)
  assert.equal(page.total,2)
  assert.deepEqual(page.songs,[{setId:42,mapId:11,title:'Test',artist:'Wave',hash:require('node:crypto').createHash('sha256').update('abc').digest('hex')}])
  assert.equal(await db.restore(1,3),undefined)
  fs.unlinkSync(file)
  assert.deepEqual((await db.restore(1,0)).songs,[])
  db.refresh(snapshot([]))
  assert.equal(await db.restore(1,0),undefined)
  assert.deepEqual(await db.restore(2,0),{version:2,total:0,cursor:0,songs:[],installedOnly:true})
})
test('Connect sends the union of game modes for a multi-difficulty recording, including a remembered PC',async t=>{
  const dir=fs.mkdtempSync(join(require('node:os').tmpdir(),'wave-modes-'))
  const db=liveLibrary(96)
  t.after(async()=>{await db.close();fs.rmSync(dir,{recursive:true,force:true})})
  const file=join(dir,'modes.mp3')
  fs.writeFileSync(file,'fixture')
  const audio=pathToFileURL(file).href
  const song={setId:41,mapId:111,title:'Mixed',artist:'Wave',audio,charts:[{mapId:111,mode:3},{mapId:112,mode:1},{mapId:113,mode:7}]}
  db.refresh({tracks:new Map([[audio,song]]),collections:[]})
  assert.equal(JSON.parse(db.list).songs[0].modes,10)
  assert.equal((await db.restore(1,0)).songs[0].modes,10)
})
test('desktop creates an ephemeral certificate for the selected local address without a JDK',async()=>{
  const cert=await certificate('192.168.1.23')
  const x=new (require('node:crypto').X509Certificate)(cert.ca)
  assert.equal(x.checkIP('192.168.1.23'),'192.168.1.23')
  assert.ok(Date.parse(x.validFrom)<=Date.now()-60000,'a phone one minute behind can scan immediately')
  assert.ok(Date.parse(x.validTo)>Date.now()+360*86400000)
  assert.equal(x.fingerprint256.replaceAll(':','').toLowerCase(),cert.pin)
})

test('Connect merges stable/lazer copies without dropping collection or transport references',async t=>{
  const db=liveLibrary(96)
  t.after(()=>db.close())
  const a={title:'One',artist:'Wave',audio:'file:///stable/song.mp3',mapId:8,setId:1,charts:[{mapId:8}]}
  const b={...a,audio:'file:///lazer/song',charts:[{mapId:22}]}
  const c={...a,mapId:9,audio:'file:///stable/two.mp3',charts:[{mapId:9}]}
  db.refresh({tracks:new Map([a,b,c].map(t=>[t.audio,t])),collections:[{name:'Practice',songs:[a.audio,b.audio]}]})
  const list=JSON.parse(db.list)
  assert.equal(list.songs.length,2)
  assert.deepEqual(list.songs[0].maps,[22])
  assert.equal(db.id(a.audio),db.id(b.audio))
  assert.deepEqual(list.groups.at(-1).ids,[db.id(b.audio)])
  assert.equal(JSON.parse(db.catalog).lists[0].songs.length,2)
  assert.equal(a.charts.length,1)
})

test('Android LAN originals preserve indexed stable/lazer aliases and limit the two download slots',async t=>{
  const dir=fs.mkdtempSync(join(require('node:os').tmpdir(),'wave-pull-'))
  const host='127.0.0.1',cert=await certificate(host),db=liveLibrary(96)
  const app=require('../mobile/connect.cjs').create(db,host,()=>true,cert)
  t.after(async()=>{app.revoke();app.server.close();await db.close();fs.rmSync(dir,{recursive:true,force:true})})
  const make=(i,source,magic)=>{
    const file=join(dir,String(i)),data=Buffer.alloc(50000,i)
    data.write(magic)
    fs.writeFileSync(file,data)
    return {title:'Local '+i,artist:'Test',setId:i,mapId:i,source,audio:pathToFileURL(file).href,
      audioBytes:data.length,audioModified:fs.statSync(file).mtimeMs,charts:[{mapId:i+10,mode:2}]}
  }
  const one=make(1,'stable','ID3'),two=make(2,'lazer','OggS'),other=make(3,'stable','AIFF')
  const cover=join(dir,'cover')
  fs.writeFileSync(cover,Buffer.from('89504e470d0a1a0a','hex'))
  one.cover=pathToFileURL(cover).href
  const tracks=new Map([one,two,other].map(r=>[r.audio,r]))
  db.refresh({tracks,collections:[]})
  await new Promise(resolve=>app.server.listen(0,host,resolve))
  const get=(path,key)=>new Promise((resolve,reject)=>{
    require('node:https').get({host,port:app.server.address().port,path,ca:cert.ca,agent:false,
      headers:{authorization:'Bearer '+key}},res=>{
        const parts=[]
        res.on('data',data=>parts.push(data))
        res.on('end',()=>resolve({status:res.statusCode,data:Buffer.concat(parts)}))
      }).on('error',reject)
  })
  const key=(await get('/pair/123456',app.link().split('/').pop())).data.toString()
  assert.equal(JSON.parse((await get('/list',key)).data).originals,true)
  const route=row=>'/import/'+db.id(row.audio)
  assert.equal((await get(route(one),'bad')).status,403)
  assert.equal((await get('/import/999999',key)).status,404)
  const [a,b]=await Promise.all([one,two].map(row=>get(route(row),key)))
  for(const [zip,n,ext] of [[a,1,'mp3'],[b,2,'ogg']]){
    assert.equal(zip.status,200)
    assert.ok(zip.data.includes('AudioFilename: audio.'+ext))
    assert.ok(zip.data.includes('BeatmapID:'+(n+10)))
    assert.ok(zip.data.includes('Mode:2'))
    assert.ok(!zip.data.includes('file:///'))
    assert.ok(zip.data.includes(fs.readFileSync(join(dir,String(n)))))
  }
  assert.ok(a.data.includes('cover.png'))
  assert.equal(db.cached,0)
  assert.equal((await get(route(other),key)).status,204)
  fs.appendFileSync(join(dir,'2'),'changed')
  assert.equal((await get(route(two),key)).status,204)
  const read=db.original
  const waiting=[]
  db.original=()=>new Promise(resolve=>waiting.push(resolve))
  const busy=[get(route(one),key),get(route(two),key)]
  try{
    for(let i=0;i<100&&waiting.length<2;i++)await new Promise(r=>setTimeout(r,10))
    assert.equal(waiting.length,2)
    assert.equal((await get(route(other),key)).status,429)
    app.revoke()
  }finally{for(const unblock of waiting)unblock(a.data);db.original=read}
  // Revocation closes existing sockets. If an error response made it onto
  // the wire first, it must never contain a successful ZIP.
  for(const response of await Promise.allSettled(busy)){
    if(response.status==='rejected')assert.equal(response.reason.code,'ECONNRESET')
    else assert.equal(response.value.status,403)
  }
  const remote=liveLibrary(96,1024,false)
  try{
    remote.refresh({tracks,collections:[]})
    assert.equal(JSON.parse(remote.list).originals,false)
    assert.equal(await remote.original(remote.id(one.audio)),undefined)
  }finally{await remote.close()}
})

test('Connect sends indexed files lazily, supports both block sizes and refuses stale sessions',async t=>{
  const dir=fs.mkdtempSync(join(require('node:os').tmpdir(),'wave-bulk-'))
  const host='127.0.0.1',cert=await certificate(host),db=liveLibrary(128)
  const app=require('../mobile/connect.cjs').create(db,host,()=>true,cert)
  const job=require('../src/phone-export.cjs').controller()
  t.after(async()=>{job.cancel();app.revoke();app.server.close();await db.close();fs.rmSync(dir,{recursive:true,force:true})})
  await new Promise(resolve=>app.server.listen(0,host,resolve))
  const get=(path,key,headers={})=>new Promise((resolve,reject)=>{
    require('node:https').get({host,port:app.server.address().port,path,ca:cert.ca,agent:false,
      headers:{authorization:'Bearer '+key,...headers}},res=>{
        const parts=[]
        res.on('data',data=>parts.push(data))
        res.on('end',()=>resolve({status:res.statusCode,data:Buffer.concat(parts)}))
      }).on('error',reject)
  })
  const key=(await get('/pair/123456',app.link().split('/').pop())).data.toString()
  const headers={'X-Wave-Inbox':'android-1','X-Wave-Block':'8'}
  await get('/inbox',key)
  assert.equal(app.receiver().android,false)
  await get('/inbox',key,headers)
  assert.equal(app.receiver().android,true)
  const audio=pathToFileURL(join(dir,'resource')).href,map=pathToFileURL(join(dir,'track.osu')).href
  const fixture=Buffer.alloc(10*1048576,9)
  fixture.write('OggS')
  fs.writeFileSync(join(dir,'resource'),fixture)
  fs.writeFileSync(join(dir,'track.osu'),'[Metadata]\nTitle: A\nArtist: B\n[TimingPoints]\n0,500,4')
  const cover=pathToFileURL(join(dir,'art')).href
  fs.writeFileSync(join(dir,'art'),Buffer.from('89504e470d0a1a0a','hex'))
  const index=new Map([[audio,{audio,cover,map,source:'lazer',title:'A',artist:'B',setId:1,mapId:4,charts:[{}]}]])
  let folder
  async function begin(){
    const sending=job.save(index,{songs:[audio],lists:[]},()=>dir,app.receiver())
    let info
    for(let i=0;i<100;i++){
      info=JSON.parse((await get('/inbox',key,headers)).data)
      if(info.id)break
      await new Promise(resolve=>setTimeout(resolve,10))
    }
    assert.ok(info.id)
    folder=join(dir,fs.readdirSync(dir).find(s=>s.startsWith('osu-wave-')))
    assert.deepEqual(fs.readdirSync(folder),[])
    return {sending,url:'/inbox/'+info.id,size:info.sizes[0]}
  }
  const first=await begin()
  assert.equal((await get(first.url+'/0/0','invalid')).status,403)
  assert.equal((await get(first.url+'/1/0',key)).status,416)
  const one=await get(first.url+'/0/0',key),eight=await get(first.url+'/0/0',key,headers)
  assert.equal(one.data.length,1048576)
  assert.equal(eight.data.length,8388608)
  assert.deepEqual(one.data,eight.data.subarray(0,1048576))
  const tail=await get(first.url+'/0/8388608',key,headers)
  const zip=Buffer.concat([eight.data,tail.data])
  assert.equal(zip.length,first.size)
  assert.ok(zip.includes('AudioFilename: audio.ogg')&&zip.includes('cover.png')&&zip.includes(fixture))
  assert.ok(!zip.includes('file:///'))
  assert.equal((await get(first.url+'/ok',key)).status,200)
  assert.deepEqual(await first.sending,{delivered:true})
  assert.equal(fs.existsSync(folder),false)
  assert.equal((await get(first.url+'/0/0',key)).status,404)
  const next=await begin()
  fs.appendFileSync(join(dir,'resource'),'changed')
  assert.equal((await get(next.url+'/0/0',key)).status,409)
  assert.deepEqual(await next.sending,{error:'file'})
  assert.equal(fs.existsSync(folder),false)
  const cancelled=await begin()
  job.cancel()
  assert.deepEqual(await cancelled.sending,{cancelled:true})
  assert.equal(fs.existsSync(folder),false)
  const lost=await begin()
  app.revoke()
  assert.deepEqual(await lost.sending,{error:'offline'})
  assert.equal(fs.existsSync(folder),false)
})

test('in-memory and saved ZIP volumes preserve identical bytes, including compact charts spilled to disk',async t=>{
  const dir=fs.mkdtempSync(join(require('node:os').tmpdir(),'wave-volumes-'))
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}))
  const job=require('../src/phone-export.cjs').controller()
  const a=join(dir,'a.wav'),m=join(dir,'a.osu'),audio=pathToFileURL(a).href
  fs.writeFileSync(a,'RIFF0000WAVEdata')
  fs.writeFileSync(m,'[Metadata]\nTitle: Red\nArtist: Blue\n[HitObjects]\n'+('1'.repeat(1023)+'\n').repeat(6300))
  const index=new Map([[audio,{audio,map:pathToFileURL(m).href,source:'stable',title:'Red',artist:'Blue',charts:[{file:'a.osu'}]}]])
  const data={songs:[audio],lists:[{name:'Both',songs:[audio,audio]}]}
  assert.equal((await job.save(index,data,()=>dir)).parts,1)
  const zip=fs.readFileSync(job.result())
  let folder,verified=false
  const receiver=async(out,parts,state,source)=>{
    folder=out
    assert.deepEqual(fs.readdirSync(out),['conversion.part'])
    assert.equal(source.sizes[0],zip.length)
    assert.deepEqual(await source.read(0),zip)
    verified=true
    return {delivered:true}
  }
  receiver.virtual=true
  await job.save(index,data,()=>dir,receiver)
  assert.equal(verified,true)
  assert.equal(fs.existsSync(folder),false)
})

test('phone export preserves playlist order, deduplicates files and refuses foreign paths',async t=>{
  const {plan,controller}=require('../src/phone-export.cjs')
  const root=fs.mkdtempSync(join(require('node:os').tmpdir(),'phone-export-'))
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}))
  const index=new Map()
  function fixture(id){
    const file=join(root,id+'.wav')
    const audio=pathToFileURL(file).href
    fs.writeFileSync(file,Buffer.from('RIFF0000WAVEfixture-'+id))
    const map=join(root,id+'.osu')
    fs.writeFileSync(map,'[General]\nAudioFilename: original.wav\n[Metadata]\nTitle: Song '+id+'\nArtist: Artist\n[Events]\nVideo,0,"unused.mp4"\n[TimingPoints]\n0,500,4\n')
    index.set(audio,{title:'Song '+id,artist:'Artist',setId:id,mapId:id,source:'stable',
      audio,map:pathToFileURL(map).href,charts:[{file:id+'.osu'}]})
    return audio
  }
  const a=fixture(1),b=fixture(2)
  const data={songs:[a],lists:[{name:'Road',songs:[b,a]},{name:'Morning',songs:[b]}]}
  const selected=plan(index,data)
  assert.equal(selected.rows.length,2)
  assert.deepEqual(JSON.parse(selected.payload).lists.map(list=>list.songs.map(x=>x.setId)),[[2,1],[2]])
  assert.equal(plan(index,{songs:[a],lists:[]}).payload,null)
  const job=controller()
  assert.deepEqual(await job.save(index,{...data,songs:['file:///unindexed.wav']},()=>root),{error:'selection'})
  assert.deepEqual(fs.readdirSync(root).sort(),['1.osu','1.wav','2.osu','2.wav'])
  assert.deepEqual(await job.save(index,data,()=>null),{cancelled:true})
  const result=await job.save(index,data,()=>root)
  assert.equal(result.parts,1)
  const zip=fs.readFileSync(job.result())
  assert.equal(zip.readUInt32LE(0),0x04034b50)
  const content=zip.toString()
  assert.ok(content.includes(selected.payload))
  assert.match(content,/catalog\.waveindex/)
  assert.match(content,/AudioFilename: audio\.wav/)
  assert.match(content,/0,500,4/)
  assert.equal(content.match(/RIFF0000WAVEfixture/g).length,2)
  assert.doesNotMatch(content,/file:|unused\.mp4|original\.wav/)
  let staged
  const ack=await job.save(index,data,()=>root,async(out,parts)=>{
    staged=out
    assert.equal(parts,1)
    assert.deepEqual(fs.readFileSync(join(out,'Phone-0001.zip')),zip)
    return {sent:true}
  })
  assert.equal(ack.sent,true)
  assert.equal(fs.existsSync(staged),false)
})

test('Connect firewall grant uses only the active private subnet, destination and listener',()=>{
  const {lanPermit}=require('../src/connect.cjs')
  const s={host:'192.168.1.134',port:28471,zone:'public'}
  const net=(bits,name='enp0s3')=>({[name]:[{address:s.host,cidr:s.host+'/'+bits}]})
  assert.equal(lanPermit(s,net(24)).rule,
    'rule family="ipv4" source address="192.168.1.0/24" destination address="192.168.1.134/32" port port="28471" protocol="tcp" accept')
  assert.equal(lanPermit(s,net(16)).subnet,'192.168.1.0/24')
  assert.equal(lanPermit(s,net(26)).subnet,'192.168.1.128/26')
  assert.match(lanPermit({...s,port:37399},net(24)).rule,/port="37399"/)
  for(const bad of [{port:22},{port:65536},{zone:'public --permanent'},{zone:''},{host:'192.168.1.135'}])
    assert.equal(lanPermit({...s,...bad},net(24)),undefined)
  assert.equal(lanPermit(s,net(24,'docker0')),undefined)
  assert.equal(lanPermit(s,net(32)),undefined)
})

test('persistent Connect rule targets a single LAN peer and local listener only',()=>{
  const {deviceRule}=require('../src/connect.cjs')
  const s={host:'192.168.1.134',port:28471,zone:'public'}
  const net={eth0:[{address:s.host,cidr:s.host+'/24'}]}
  assert.equal(deviceRule(s,'192.168.1.105',net),
    'rule family="ipv4" source address="192.168.1.105/32" destination address="192.168.1.134/32" port port="28471" protocol="tcp" accept')
  for(const ip of [s.host,undefined,'192.168.1.0','192.168.1.255','192.168.2.3','192.168.1.105/24','::1'])
    assert.equal(deviceRule(s,ip,net),undefined)
})
