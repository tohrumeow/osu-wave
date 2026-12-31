// Local export only. Renderer selections are keys in the last verified scan,
// never paths to read, archive names or paths to write.
const fs=require('node:fs')
const path=require('node:path')
const {fileURLToPath}=require('node:url')
const {Worker,workerData,parentPort}=require('node:worker_threads')
const {track}=require('../mobile/export-library.cjs')
const {charts,volumes,writeZip,zipSize}=require('../mobile/export-audio.cjs')
const MB=1048576

function plan(index,{songs,lists}){
  if(!index||!Array.isArray(songs)||!Array.isArray(lists)||lists.length>3000)throw Error('selection')
  const rows=new Map()
  function include(url){
    if(rows.has(url))return rows.get(url).meta
    const t=index.get(url)
    const meta=t&&track(t)
    if(!t||t.audio!==url||!['stable','lazer'].includes(t.source)||!url.startsWith('file:///')||
       !t.map?.startsWith('file:///')||!meta)throw Error('selection')
    rows.set(url,{meta,audio:url,map:t.map,cover:t.cover,source:t.source,
      charts:t.charts?.map(({file,setId,mapId,name,bpm,mode})=>({file,setId,mapId,name,bpm,mode}))||[]})
    return meta
  }
  songs.forEach(include)
  let count=0
  const selected=lists.map(list=>{
    if(typeof list.name!=='string'||!list.name.trim()||!Array.isArray(list.songs)||!list.songs.length||
        (count+=list.songs.length)>50000)throw Error('selection')
    const name=list.name.trim().replace(/[\x00-\x1f]/g,' ').slice(0,90).replace(/[\ud800-\udbff]$/,'')
    return {name,songs:list.songs.map(include)}
  })
  const payload=selected.length?JSON.stringify({format:'osu!wave-library',version:1,lists:selected,favorites:[]}):null
  if(!rows.size||rows.size>50000||payload&&Buffer.byteLength(payload)>24*MB)throw Error('selection')
  return {rows:[...rows.values()],payload}
}

function local(file,limit){
  const stat=fs.lstatSync(file)
  if(!stat.isFile()||stat.size<1||stat.size>limit)throw Error('size')
  return fs.readFileSync(file)
}
function mapEntries(row,audio,cover){
  const base=fileURLToPath(row.map),folder=path.dirname(base),out=[]
  // Preserve difficulty, timing and notes. Storyboards, videos and skin samples
  // are not used by the phone player. Give all resources local, fixed names.
  for(const [i,diff] of row.charts.entries()){
    let file
    if(row.source==='lazer'&&/^[a-f0-9]{64}$/i.test(diff.file))
      file=path.join(folder,'..','..',diff.file[0],diff.file.slice(0,2),diff.file)
    else if(row.source==='stable'&&/^[^\\/:*?"<>|\0]+\.osu$/i.test(diff.file))
      file=path.join(folder,diff.file)
    else if(!i)file=base
    if(!file)continue
    let text
    try{text=local(file,8*MB).toString('utf8')}catch{continue}
    const lines=['osu file format v14','[General]','AudioFilename: '+audio,'WaveCompact:1']
    let section=''
    for(const line of text.split(/\r?\n/)){
      const s=line.trim()
      if(s.startsWith('[')){
        section=s
        if(['[Metadata]','[Difficulty]','[TimingPoints]','[HitObjects]'].includes(section))lines.push(s)
        if(section==='[Metadata]'&&cover)lines.splice(-1,0,'[Events]','0,0,"'+cover+'",0,0')
      }else if(section==='[General]'&&/^Mode:\s*\d$/.test(s)||
               section==='[Metadata]'&&/^(Title(Unicode)?|Artist(Unicode)?|Creator|Version|Beatmap(Set)?ID):/.test(s)||
               section==='[Difficulty]'&&/^\w+:\s*[\d.]+$/.test(s)||
               (section==='[TimingPoints]'||section==='[HitObjects]')&&/^-?\d/.test(s))lines.push(s)
    }
    if(lines.includes('[Metadata]'))out.push(['map-'+i+'.osu',Buffer.from(lines.join('\r\n')+'\r\n')])
  }
  if(out.length)return out
  return charts({...row.meta,charts:row.charts},!!cover,audio,cover)
}
function fill(fd,bytes,at=0){
  let done=0
  while(done<bytes.length){
    const count=fs.readSync(fd,bytes,done,bytes.length-done,at+done)
    if(!count)throw Error('short read')
    done+=count
  }
  return bytes
}
// Capture the identity and signature of a verified library file. Recheck
// before delivery, including on retry, so an edited track cannot shift a ZIP.
function entry(file,limit){
  const stat=fs.lstatSync(file)
  if(!stat.isFile()||stat.size<1||stat.size>limit)throw Error('size')
  const {size,dev,ino,mtimeMs}=stat
  function read(dest){
    const fd=fs.openSync(file,'r')
    try{
      const current=fs.fstatSync(fd)
      if(!current.isFile()||current.size!==size||current.dev!==dev||current.ino!==ino||current.mtimeMs!==mtimeMs)throw Error('file changed')
      return fill(fd,dest||Buffer.allocUnsafe(size))
    }finally{fs.closeSync(fd)}
  }
  return {length:size,mtimeMs,read}
}
// Small charts stay in memory. Spill large charts and converted recordings
// to one private file, never a second copy of the complete library.
function spool(out){
  let fd,offset=0,free=6*MB
  function slice(position,length){
    return {length,read(dest){return fill(fd,dest||Buffer.allocUnsafe(length),position)}}
  }
  function keep(data){
    if(!Buffer.isBuffer(data))return data
    if(data.length<=free){free-=data.length;return data}
    fd??=fs.openSync(path.join(out,'conversion.part'),'wx+',0o600)
    const start=offset
    while(offset-start<data.length){
      const done=offset-start
      const n=fs.writeSync(fd,data,done,data.length-done,offset)
      if(!n)throw Error('short write')
      offset+=n
    }
    return slice(start,data.length)
  }
  return {keep,close(){if(fd!=null)fs.closeSync(fd)}}
}
async function prepare(row,android=false,original=false){
  let bytes=entry(fileURLToPath(row.audio),192*MB)
  const head=bytes.read(Buffer.allocUnsafe(Math.min(bytes.length,12))),magic=head.toString('latin1',0,4)
  // Older iOS clients require AAC for Ogg. Only pass it through when
  // the connected device has explicitly requested native Android formats.
  let ext=magic.startsWith('ID3')||head[0]===255&&(head[1]&0xe0)===0xe0?'mp3':
    magic==='RIFF'&&head.toString('latin1',8,12)==='WAVE'?'wav':
    magic==='fLaC'?'flac':head.toString('latin1',4,8)==='ftyp'?'m4a':
    android&&magic==='OggS'?'ogg':null
  let cover,image
  if(original&&(!ext||bytes.length>32*MB||row.size&&row.size!==bytes.length||
    row.modified&&row.modified!==bytes.mtimeMs||
    ext==='m4a'&&head.toString('latin1',8,12)!=='M4A '))return null
  if(!ext||bytes.length>128*MB){
    bytes=null
    const entries=await new Promise((resolve,reject)=>{
      const job=new Worker(path.join(__dirname,'connect-worker.cjs'),{workerData:{
        song:{...row.meta,audio:row.audio,cover:row.cover},rate:128}})
      const timeout=setTimeout(()=>job.terminate(),180000)
      job.once('message',result=>result?resolve(result):reject(Error('audio')))
      job.once('error',reject)
      job.once('exit',()=>{clearTimeout(timeout);reject(Error('audio'))})
    })
    ext='m4a'
    bytes=Buffer.from(entries.find(([key])=>key==='audio.m4a')[1])
    const art=entries.find(([key])=>key==='cover.jpg')
    if(art){image=Buffer.from(art[1]);cover='cover.jpg'}
  }else if(row.cover?.startsWith('file:///'))try{
    image=entry(fileURLToPath(row.cover),8*MB)
    const header=image.read(Buffer.allocUnsafe(Math.min(image.length,original?12:4)))
    if(header[0]===255&&header[1]===216)cover='cover.jpg'
    else if(header.readUInt32BE(0)===0x89504e47)cover='cover.png'
    else if(original&&header.toString('latin1',0,4)==='RIFF'&&header.toString('latin1',8,12)==='WEBP')cover='cover.webp'
  }catch{}
  const audio='audio.'+ext
  // From PC uses the same indexed map IDs and modes as the AAC stream,
  // including aliases merged from stable and lazer. No chart reread needed.
  if(original&&row.cover&&!cover)return null
  const entries=original?charts({...row.meta,charts:row.charts},!!cover,audio,cover)
    :mapEntries(row,audio,cover)
  entries.push([audio,bytes])
  if(cover)entries.push([cover,image])
  return entries
}
async function run({rows,payload,out,android},notify,onPart){
  const scratch=onPart&&spool(out)
  const bundle=volumes(out,payload,onPart?24*MB:176*MB,onPart)
  let last=0
  try{
    for(const [i,row] of rows.entries()){
      if(i===rows.length-1||Date.now()-last>=120){
        notify({done:i,title:row.meta.title})
        last=Date.now()
      }
      const entries=await prepare(row,android)
      if(scratch)for(const item of entries)item[1]=scratch.keep(item[1])
      bundle.add(i+1,entries)
      if(onPart)rows[i]=null
    }
    const parts=bundle.finish()
    if(scratch)return {parts,close:scratch.close}
    return parts
  }catch(e){scratch?.close();throw e}
}
// One worker handles local Android pulls in order. Never run codecs in it:
// unsupported files go back through the normal, serialized AAC queue.
if(parentPort&&workerData?.originalImport){
  parentPort.on('message',async row=>{
    try{
      const entries=await prepare(row,true,true)
      const size=entries&&zipSize(entries)
      if(!size||size>32*MB)return parentPort.postMessage(null)
      const zip=Buffer.allocUnsafeSlow(size)
      writeZip(zip,entries)
      parentPort.postMessage(zip,[zip.buffer])
    }catch{parentPort.postMessage(null)}
  })
}
function originalReader(){
  let worker,idle
  const pending=[]
  function stop(){
    clearTimeout(idle)
    const old=worker
    worker=null
    for(const done of pending.splice(0))done(null)
    return old?.terminate()
  }
  function read(song){
    if(pending.length>=2||!['stable','lazer'].includes(song.source)||
      !song.audio.startsWith('file:///')||song.audio.startsWith('file:////')||
      song.cover&&(!song.cover.startsWith('file:///')||song.cover.startsWith('file:////')))return null
    clearTimeout(idle)
    if(!worker){
      const current=worker=new Worker(__filename,{workerData:{originalImport:true}})
      current.on('message',data=>{
        if(current!==worker)return
        pending.shift()(data)
        if(!pending.length)idle=setTimeout(stop,4000)
      })
      current.once('error',()=>{if(current===worker)stop()})
      current.once('exit',()=>{if(current===worker)stop()})
    }
    return new Promise(resolve=>{
      worker.postMessage({meta:track(song),audio:song.audio,cover:song.cover,size:song.audioBytes,modified:song.audioModified,
        charts:song.charts?.map(({setId,mapId,mode})=>({setId,mapId,mode}))})
      pending.push(resolve)
    })
  }
  return {read,stop}
}
if(parentPort&&workerData?.phoneExport){
  const groups=[],sizes=[]
  const post=m=>parentPort.postMessage(m)
  const fail=e=>post({error:e.code==='ENOSPC'?'space':'file'})
  run(workerData,post,workerData.virtual?(entries,size)=>{groups.push(entries);sizes.push(size)}:null).then(result=>{
    if(!workerData.virtual)return post({parts:result})
    parentPort.on('message',i=>{
      try{
        if(i==='close'){result.close();parentPort.close();return}
        const bytes=Buffer.allocUnsafeSlow(sizes[i])
        writeZip(bytes,groups[i])
        parentPort.postMessage({bytes},[bytes.buffer])
      }catch(e){fail(e)}
    })
    post({parts:result.parts,sizes})
  },fail)
}
function controller(){
  let worker,state={},result
  return {
    result:()=>result,status:()=>state,
    cancel(){if(state.running){state.cancelled=true;worker?.terminate()}},
    async save(index,data,choose,deliver){
      if(state.running)return {error:'busy'}
      state={running:true,done:0}
      result=null
      let out,exit
      try{
        let selection=plan(index,data)
        state.total=selection.rows.length
        const destination=await choose()
        if(!destination||state.cancelled)return {cancelled:true}
        out=fs.mkdtempSync(path.join(destination,'osu-wave-'))
        const virtual=!!deliver?.virtual
        worker=new Worker(__filename,{workerData:{...selection,phoneExport:true,out,virtual,android:!!deliver?.android}})
        selection=null
        let pending,ended=false
        const answer=await new Promise((resolve,reject)=>{
          worker.on('message',m=>{
            if(pending){
              const reply=pending
              pending=null
              if(m.bytes)reply.resolve(Buffer.from(m.bytes.buffer,m.bytes.byteOffset,m.bytes.length))
              else reply.reject(Error(m.error||'file'))
            }else if(m.parts||m.error)resolve(m)
            else Object.assign(state,m)
          })
          worker.once('error',e=>{pending?.reject(e);reject(e)})
          exit=new Promise(done=>worker.once('exit',()=>{
            ended=true
            pending?.reject(Error('worker stopped'))
            resolve({error:'file'})
            done()
          }))
        })
        if(state.cancelled)return {cancelled:true}
        if(answer.parts&&deliver){
          const read=i=>new Promise((resolve,reject)=>{
            if(ended||pending||state.cancelled)return reject(Error('unavailable'))
            pending={resolve,reject}
            worker.postMessage(i)
          })
          return await deliver(out,answer.parts,state,virtual?{sizes:answer.sizes,read}:null)
        }
        if(answer.parts)result=path.join(out,'Phone-0001.zip')
        return {...answer,title:state.title}
      }catch(e){return {error:e.message==='selection'?'selection':'file'}}
      finally{
        if(worker){
          if(!state.cancelled&&deliver?.virtual)worker.postMessage('close')
          await exit
          worker=null
        }
        if(out&&!result)try{
          for(const name of fs.readdirSync(out))if(/^(?:Phone-\d{4,5}\.(?:part|zip)|conversion\.part)$/.test(name))fs.unlinkSync(path.join(out,name))
          fs.rmdirSync(out)
        }catch{}
        state={running:false}
      }
    }
  }
}
module.exports={plan,run,controller,originalReader}
