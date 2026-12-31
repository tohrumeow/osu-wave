const test=require('node:test')
const assert=require('node:assert/strict')
const vm=require('node:vm')
const fs=require('node:fs')
const script=new vm.Script(fs.readFileSync(require.resolve('../src/media-artwork.js'),'utf8'))
const turn=()=>new Promise(resolve=>setImmediate(resolve))

function player(update){
  const ui=fs.readFileSync(require.resolve('../src/ui.js'),'utf8')
  const view=fs.readFileSync(require.resolve('../src/room-view.js'),'utf8')
  const context=vm.createContext({
    transport:{mediaArtwork:update},music:{title:t=>t.title,artist:t=>t.artist},
    surface:{parked:()=>false},miniArtwork:{matches:false},miniImage:{},
    current:{title:'Library',artist:'First',cover:'file:///first.jpg'},
    mediaSleeve:{complete:true,naturalWidth:300,naturalHeight:300,id:7,
      getAttribute(){return this.src},src:'file:///first.jpg',currentSrc:'file:///first.jpg'},
    jacket:null,frame:null,local:null,guest:false
  })
  vm.runInContext(view.slice(view.indexOf('function roomImage('),view.indexOf('function display(s,cover)'))+
    'const roomSession={following:()=>guest,mediaTrack};'+
    ui.slice(ui.indexOf('function publishArtwork()'),ui.indexOf("mediaSleeve?.addEventListener('load'")),context)
  return context
}
test('room guest publishes the host track, ignores local sleeve events and restores the library on leave',async()=>{
  const {session,update,reads,decodes}=fixture()
  const p=player(update)
  p.publishArtwork()
  p.guest=true
  p.publishArtwork()
  assert.equal(session.metadata,null)
  p.frame={song:{title:'Host song',artist:'Second',setId:251}}
  p.local={cover:'file:///second.jpg'}
  for(let n=0;n<12;n++)p.publishArtwork()
  await turn()
  assert.equal(session.metadata.title,'Host song')
  assert.deepEqual(reads.map(r=>r.url),['file:///second.jpg'])
  decodes[0]({id:9,width:320,height:320,close(){}})
  await turn()
  assert.equal(session.metadata.artwork[0].src,'data:image/jpeg;base64,9')
  p.local=null
  p.frame.song.setId=252
  p.publishArtwork()
  assert.equal(session.metadata.artwork[0].src,'https://assets.ppy.sh/beatmaps/252/covers/cover.jpg')
  p.guest=false
  p.publishArtwork()
  assert.equal(session.metadata.title,'Library')
  assert.equal(session.metadata.artwork[0].src,'data:image/jpeg;base64,7')
})
test('a previous decoded image cannot be cached as the new track sleeve',()=>{
  const {session,update,reads,draws}=fixture()
  const p=player(update)
  p.mediaSleeve.currentSrc='file:///previous.jpg'
  p.publishArtwork()
  assert.equal(session.metadata.artwork.length,0)
  p.mediaSleeve.currentSrc=p.mediaSleeve.src
  for(let n=0;n<12;n++)p.publishArtwork()
  assert.equal(draws.length,1)
  assert.equal(reads.length,0)
})

function fixture(missingCover){
  const session={},reads=[],decodes=[],draws=[],requests=[]
  const context=vm.createContext({
    AbortController,MediaMetadata:class{constructor(m){Object.assign(this,m)}},
    document:{createElement(){
      let id
      return {getContext:()=>({drawImage:(image,...args)=>{id=image.id;draws.push(args)}}),
        toDataURL:()=>'data:image/jpeg;base64,'+id}
    }},
    fetch:async(url,{signal})=>{
      reads.push({url,signal})
      return {ok:true,headers:{get:()=>url.endsWith('large')?20*1024*1024:null},
        body:{cancel(){requests.push('cancel')}},blob:()=>({size:32})}
    },
    createImageBitmap:()=>new Promise(resolve=>decodes.push(resolve))
  })
  script.runInContext(context)
  return {session,reads,decodes,draws,requests,update:context.createMediaArtwork(session,missingCover)}
}
test('Windows uses the scaled sleeve and never publishes a personal mini wallpaper',async()=>{
  const {session,reads,decodes,draws,update}=fixture()
  const p=player(update)
  p.jacket={url:p.current.cover,src:'data:image/jpeg;base64,scaled'}
  p.mediaSleeve.src=p.mediaSleeve.currentSrc=p.jacket.src
  p.publishArtwork()
  assert.equal(session.metadata.artwork[0].src,'data:image/jpeg;base64,7')
  assert.equal(reads.length,0)
  p.miniArtwork.matches=true
  p.current.cover='file:///Songs/second.jpg'
  p.mediaSleeve.src=p.mediaSleeve.currentSrc='file:///wallpaper.jpg'
  p.publishArtwork()
  await turn()
  assert.equal(session.metadata.artwork.length,0)
  assert.equal(draws.length,1)
  assert.deepEqual(reads.map(r=>r.url),[p.current.cover])
  decodes[0]({id:8,width:320,height:320,close(){}})
  await turn()
  assert.equal(session.metadata.artwork[0].src,'data:image/jpeg;base64,8')
  p.current.cover=null
  p.publishArtwork()
  assert.equal(session.metadata.artwork.length,0)
})
test('uses the existing sleeve once, including pause, tray handoff and a title change',()=>{
  const {session,reads,draws,update}=fixture()
  const src='file:///Songs/cover.jpg'
  update('Song','A',src,null)
  assert.equal(session.metadata.artwork.length,0)
  const img={id:1,naturalWidth:1280,naturalHeight:720}
  update('Song','A',src,img)
  const metadata=session.metadata
  update('Song','A',src,img)
  update('Song','A',src)
  assert.equal(metadata,session.metadata)
  update('Next','A',src)
  assert.equal(session.metadata.title,'Next')
  assert.equal(session.metadata.artwork[0].sizes,'192x192')
  assert.deepEqual(draws,[[280,0,720,720,0,0,192,192]])
  assert.equal(reads.length,0)
  update('Next','A',null,null)
  assert.equal(session.metadata.artwork.length,0)
  update(null)
  assert.equal(session.metadata,null)
})
test('Linux replaces stale system art once per coverless run and restores the next real sleeve',async()=>{
  const logo='file:///dist/wave.png'
  const {session,reads,decodes,update}=fixture(logo)
  update('Track','A','file:///1.jpg',{naturalWidth:80,naturalHeight:80,id:1})
  update('No cover','B',null,null)
  await turn()
  assert.equal(reads[0].url,logo)
  decodes[0]({width:128,height:128,id:2,close(){}})
  await turn()
  update('No cover either','C','')
  assert.equal(reads.length,1)
  assert.equal(session.metadata.artwork[0].src,'data:image/jpeg;base64,2')
  update('Track','A','file:///2.jpg',{naturalWidth:80,naturalHeight:80,id:3})
  assert.equal(session.metadata.artwork[0].src,'data:image/jpeg;base64,3')
  update(null)
  assert.equal(session.metadata,null)
})
test('same artist and title, new art, delayed tray decode cannot overwrite active track',async()=>{
  const {session,reads,decodes,update}=fixture()
  update('Same','A','file:///files/ab')
  update('Same','A','file:///files/ab')
  await turn()
  update('Same','A','file:///files/cd')
  await turn()
  assert.equal(reads.length,1)
  assert.equal(reads[0].signal.aborted,true)
  const closed=[]
  const bitmap=id=>({id,width:640,height:480,close:()=>closed.push(id)})
  decodes[0](bitmap(1))
  await turn()
  assert.equal(reads.length,2)
  assert.equal(session.metadata.artwork.length,0)
  decodes[1](bitmap(2))
  await turn()
  assert.equal(session.metadata.artwork[0].src,'data:image/jpeg;base64,2')
  assert.deepEqual(closed,[1,2])
})
test('skip unsupported sources, oversized and invalid art while keeping text and controls',async()=>{
  const {session,reads,decodes,requests,update}=fixture()
  for(const src of ['https://assets.ppy.sh.badhost/1','file://host/a','file:////host/a','data:text/html,hi','javascript:1']){
    update('Song','A',src)
    assert.equal(session.metadata.artwork.length,0)
  }
  assert.equal(reads.length,0)
  update('Song','A','file:///large')
  await turn()
  assert.deepEqual(requests,['cancel'])
  update('Song','A','file:///bad')
  await turn()
  decodes[0](Promise.reject(Error('invalid image')))
  await turn()
  assert.equal(session.metadata.title,'Song')
  assert.equal(session.metadata.artwork.length,0)
})

for(const platform of ['linux','win32'])test(platform+' keeps its position updates with artwork enabled',()=>{
  const ui=fs.readFileSync(require.resolve('../src/ui.js'),'utf8')
  const events={},positions=[]
  let at=100
  const audio={paused:false,playbackRate:1,duration:50,currentTime:1,
    addEventListener(name,fn){
      const previous=events[name]
      events[name]=()=>{previous?.();fn()}
    }}
  const code=ui.slice(ui.indexOf('let lastMediaPosition='),ui.indexOf('async function start(){',ui.indexOf('let lastMediaPosition=')))
  vm.runInNewContext(code,{audio,player:{platform},transport:{mediaArtwork(){}},current:{},apiActive:false,
    performance:{now:()=>at},publishLocal(){},playbackSession:{setPositionState:v=>positions.push(v)}})
  events.playing()
  at+=1000;audio.currentTime+=1;events.timeupdate()
  at+=1000;audio.currentTime+=1;events.timeupdate()
  assert.equal(positions.length,platform==='linux'?1:3)
  at+=1000;events.timeupdate()
  assert.equal(positions.at(-1).position,3)
  audio.currentTime=20;events.seeked()
  assert.equal(positions.at(-1).position,20)
  audio.playbackRate=1.5;events.ratechange()
  assert.equal(positions.at(-1).playbackRate,1.5)
  at+=1000;audio.currentTime+=1.5;events.timeupdate()
  assert.equal(positions.length,platform==='linux'?4:7)
  audio.ended=true;events.ended()
  assert.equal(positions.at(-1),undefined)
})

