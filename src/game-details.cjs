const fs=require('node:fs')
const {createHash}=require('node:crypto')
const digest=value=>createHash('sha256').update(value).digest('hex')
const locations=new WeakMap()
// Keep playback URLs and sync identifiers resident. The renderer already
// has every cover. Main needs artwork only for a requested export or track.
const artwork=['cover','otherCovers','mapper']
const fields=['charts','sampleIndex','assetIndex','map',...artwork]
const firstArtwork=fields.length-artwork.length
const fieldIndex=new Map(fields.map((key,i)=>[key,i]))
const descriptors=fields.map((key,index)=>({
  __proto__:null,
  enumerable:true,configurable:true,
  get(){
    const entry=locations.get(this)
    if(Array.isArray(entry))return entry[index]
    restore(entry,undefined,index>=firstArtwork)
    return this[key]
  },
  set(value){
    const entry=locations.get(this)
    if(Array.isArray(entry)){entry[index]=value;return}
    restore(entry,undefined,index>=firstArtwork)
    this[key]=value
  }
}))

// Define the shared accessors as each row is built. Retrofitting properties
// on thousands of parsed objects makes V8 allocate a dictionary per song.
// Keep field order and unknown fields. Until the cache has been verified,
// the getters use the original values and never issue a disk read.
function cacheRow(raw,prepared){
  if(Object.hasOwn(raw,'__proto__')){prepared?.add(raw);return raw}
  const row={},values=new Array(fields.length)
  // When preparing IPC, project the ordinary cache shape in the same pass
  // as the lazy descriptors. Legacy resource arrays need visible()'s
  // compatibility conversion. Unknown metadata keeps its original order.
  const pub=prepared&&!('assets' in raw||'samples' in raw)&&('assetIndex' in raw||'sampleIndex' in raw)?{}:null
  for(const key in raw){
    if(pub&&key!=='assetIndex'&&key!=='sampleIndex')pub[key]=raw[key]
    const index=fieldIndex.get(key)
    if(index===undefined||raw[key]==null)row[key]=raw[key]
    else{
      values[index]=raw[key]
      Object.defineProperty(row,key,descriptors[index])
    }
  }
  prepared?.add(pub||raw)
  locations.set(row,values)
  return row
}

// Capture the same immutable snapshot as JSON.stringify before the first
// await. Only the small metadata envelope can span more than one batch.
function encodeCache(snapshot){
  const shell=JSON.stringify({...snapshot,tracks:[]})
  const key=',"tracks":['
  const split=shell.indexOf(key)+key.length
  const parts=[Buffer.from(shell.slice(0,split))]
  for(const [index,rows] of snapshot.tracks.entries()){
    parts.push(Buffer.from(index?',[':'['))
    for(let i=0;i<rows.length;i+=96){
      const data=JSON.stringify(rows.slice(i,i+96))
      parts.push(Buffer.from((i?',':'')+data.slice(1,-1)))
    }
    parts.push(Buffer.from(']'))
  }
  parts.push(Buffer.from(shell.slice(split)))
  return parts
}

// Only cut between whole tracks. Keep the byte ranges of complete lazer
// batches so parking them needs neither a second serialization nor a second
// pass over the file. A nested marker fails parsing and uses the old reader.
async function readCache(file,verify,collectRanges=true,prime=false){
  const handle=await fs.promises.open(file,'r')
  let background
  try{
    // Large, primed snapshots use the same four reusable blocks as the
    // updater. Hash the bytes already read, never reopen a second snapshot.
    if(prime&&verify){
      const size=(await handle.stat()).size
      if(size>=16*1024*1024)background=require('./download-digest.cjs')(size)
    }
    const bytes=Buffer.allocUnsafe(1048576)
    const marker=Buffer.from(',{"setId":')
    const hash=verify&&!background?createHash('sha256'):null
    const ranges=[]
    const prepared=prime?require('./media-index.cjs').prepare():undefined
    // Keep individual startup tasks short so file navigation and the
    // renderer can progress during the initial read. Large rows may still
    // use the complete 1 MiB buffer before falling back to the full parser.
    // Match the digest worker's 512 KiB block without growing the read
    // buffer. Keep independent verification ranges at 128 KiB or less.
    const slice=prime?512*1024:bytes.length
    const subtle=prime&&collectRanges?require('node:crypto').webcrypto?.subtle:null
    let used=0,header,offset=0,limit=slice
    for(;;){
      const {bytesRead}=await handle.read(bytes,used,limit-used)
      if(background)await background.add(bytes.subarray(used,used+bytesRead))
      else hash?.update(bytes.subarray(used,used+bytesRead))
      used+=bytesRead
      if(bytesRead&&used<limit)continue
      const window=bytes.subarray(0,used)
      // Independent block checks can run during JSON parsing. Never keep
      // more than this input slice in flight or publish an unchecked block.
      const checks=[]
      let start=0
      try{
        while(true){
          const cut=window.indexOf(marker,start+98304)
          if(cut<0&&bytesRead)break
          const last=cut<0
          const part=window.toString('utf8',start,last?used:cut)
          const batch=JSON.parse((header?'{"tracks":[[':'')+part+(last?'':']]}'))
          let projected=false
          if(header){
            const rows=batch.tracks[0]
            // Only complete, independently verifiable blocks can be parked.
            if(collectRanges&&!last&&batch.tracks.length===1&&cut-start<=131072&&
               rows.every(t=>t.source==='lazer'&&Array.isArray(t.charts))){
              const chunk=window.subarray(start,cut)
              const range={at:offset+start,size:cut-start,rows}
              if(subtle){
                checks.push(subtle.digest('SHA-256',chunk).then(value=>{
                  range.hash=Buffer.from(value).toString('hex')
                },()=>{range.hash=digest(chunk)}))
              }else range.hash=digest(chunk)
              for(let i=0;i<rows.length;i++)rows[i]=cacheRow(rows[i],prepared)
              projected=true
              ranges.push(range)
            }
            const target=header.tracks.at(-1)
            for(const row of rows)target.push(row)
            for(let i=1;i<batch.tracks.length;i++)header.tracks.push(batch.tracks[i])
            if(last)header={...header,...batch,tracks:header.tracks}
          }else header=batch
          if(prepared&&!projected)for(const group of batch.tracks)for(const t of group)prepared.add(t)
          if(last){
            if(checks.length)await Promise.all(checks)
            if(ranges.length)ranges.stat=await handle.stat()
            const proof=background?await background.finish():hash?.digest('hex')
            return {saved:header,hash:proof,ranges,prepared}
          }
          start=cut+1
        }
      }catch{break}
      if(checks.length)await Promise.all(checks)
      if(!start){
        if(limit===bytes.length)break
        limit=bytes.length
        continue
      }
      offset+=start
      used=bytes.copy(bytes,0,start,used)
      limit=used<slice?slice:bytes.length
    }
  }finally{
    await Promise.all([handle.close(),background?.close()])
  }
  const body=await fs.promises.readFile(file)
  return {saved:JSON.parse(body.toString()),hash:verify?digest(body):undefined}
}

// One small read for an individual hit sound or storyboard. The renderer
// retains its searchable chart data and never depends on these file reads.
function restore(block,bulkFd,artOnly=false){
  const {file,at,size,hash,rows,owner}=block
  let data,fd
  try{
    fd=bulkFd??fs.openSync(file,'r')
    const buffer=Buffer.allocUnsafe(size)
    if(fs.readSync(fd,buffer,0,size,at)===size&&digest(buffer)===hash)
      data=JSON.parse('['+buffer.toString()+']')
  }catch{ /* Treat a failed read like a changed snapshot. */ }
  finally{if(fd!=null&&bulkFd==null)fs.closeSync(fd)}
  // A cover read must not pin all hit samples and storyboard metadata for
  // its neighbours. Reuse the same verified block for later detail reads.
  // On error retire all accessors together, as for a failed detail read.
  const partial=artOnly&&data
  for(let i=0;i<rows.length;i++){
    const t=rows[i]
    for(const key of partial?artwork:fields){
      if(!Object.getOwnPropertyDescriptor(t,key)?.get)continue
      const value=data?data[i][key]:key==='charts'?[]:undefined
      Object.defineProperty(t,key,{value,writable:true,configurable:true,enumerable:true})
    }
    if(!partial)locations.delete(t)
  }
  if(partial)return
  owner.release(block)
  if(!data)owner.invalidate()
}

// Windows must be able to replace the snapshot between reads. No extra files
// or format changes. Only unload fields whose exact bytes are available.
// Verify them again before use, even on a previously verified snapshot.
module.exports=function gameDetails(invalidate){
  const blocks=new Set()
  let pending,closed=false
  const owner={release(block){blocks.delete(block)},invalidate(){if(!closed)invalidate()}}
  function parkBlock(file,range){
    const block={file,...range,owner}
    blocks.add(block)
    for(const t of block.rows){
      const prepared=Array.isArray(locations.get(t))
      locations.set(t,block)
      if(!prepared)for(let j=0;j<fields.length;j++)if(t[fields[j]]!=null)Object.defineProperty(t,fields[j],descriptors[j])
    }
  }
  async function park(file,sources,active){
    const handle=await fs.promises.open(file,'r')
    try{
      if(closed||!active())return
      const buffer=Buffer.alloc(131072)
      const header=await handle.read(buffer,0,buffer.length,0)
      const prefix=Buffer.from('"tracks":[[')
      const begin=buffer.indexOf(prefix)
      if(begin<0||begin>=header.bytesRead)return
      let at=begin+prefix.length
      for(const s of sources.values()){
        for(let offset=0;offset<s.tracks.length;offset+=32){
          if(closed||!active())return
          const rows=s.tracks.slice(offset,offset+32)
          const data=JSON.stringify(rows).slice(1,-1)
          const size=Buffer.byteLength(data)
          const start=at
          at+=size+1
          if(size>buffer.length||!rows.every(t=>t.source==='lazer'&&Array.isArray(t.charts)))continue
          const part=buffer.subarray(0,size)
          const result=await handle.read(part,0,size,start)
          if(closed||!active()||result.bytesRead!==size||part.toString()!==data)return
          parkBlock(file,{at:start,size,hash:digest(part),rows})
        }
        at+=s.tracks.length?2:3
      }
    }finally{await handle.close()}
  }
  async function parkRanges(file,ranges,active){
    const now=await fs.promises.stat(file)
    if(['dev','ino','size','mtimeMs','ctimeMs'].some(key=>now[key]!==ranges.stat[key]))return
    for(let i=0;i<ranges.length;i++){
      if(i&&i%16===0)await new Promise(resolve=>setImmediate(resolve))
      if(closed||!active())return
      parkBlock(file,ranges[i])
    }
  }
  function compact(file,sources,active,ranges){
    if(closed||pending||blocks.size||!active())return
    const task=ranges?.length?parkRanges(file,ranges,active):park(file,sources,active)
    pending=task.finally(()=>{pending=null})
    return pending
  }
  async function warm(){
    if(pending)await pending.catch(()=>{})
    if(!blocks.size||closed)return
    // Yield between batches before bulk operations such as a refresh or BPM edit.
    const handle=await fs.promises.open(blocks.values().next().value.file,'r').catch(()=>null)
    try{
      for(const block of blocks){
        restore(block,handle?.fd)
        await new Promise(resolve=>setImmediate(resolve))
      }
    }finally{await handle?.close()}
  }
  function close(){
    closed=true
    blocks.clear()
  }
  return {compact,warm,close}
}
function releaseLibrary(minMiB=32){
  if(process.memoryUsage().heapUsed<minMiB*1024*1024)return
  let session
  try{
    const inspector=require('node:inspector')
    if(inspector.url())return
    session=new inspector.Session()
    session.connect()
    // Disconnect on the next turn. Re-entering the inspector while it is
    // delivering the response can block Electron's main event loop.
    session.post('HeapProfiler.collectGarbage',()=>setImmediate(()=>session.disconnect()))
  }catch{session?.disconnect()} // Some builds disable the inspector.
}
module.exports.releaseLibrary=releaseLibrary
module.exports.readCache=readCache
module.exports.encodeCache=encodeCache

// Keep a single, bounded copy of the public renderer payload. Reopening
// shouldn't materialize the private storyboard and sample indexes just to
// filter them out again. The original source tables remain authoritative.
function viewCache(){
  const {deflateRawSync,inflateRawSync}=require('node:zlib')
  let slot,released=false
  function clear(){
    const old=slot
    slot=null
    old?.handle?.close().catch(()=>{})
  }
  async function pack(current,parts,file){
    // Unlink the newly created file before writing any library data. The
    // anonymous handle lives only for this revision, even on a crash.
    const name=file+'.view-'+require('node:crypto').randomUUID()
    const handle=await fs.promises.open(name,'wx+',0o600)
    try{
      await fs.promises.unlink(name)
    }catch(error){
      await handle.close()
      await fs.promises.unlink(name).catch(()=>{})
      throw error
    }
    if(slot!==current)return handle.close()
    current.handle=handle
    const ends=[]
    const pending=[]
    let bytes=0,staged=0
    for(let i=0;i<parts.length;i++){
      if(slot!==current)return
      // Keep the encoder workspace small. Each batch is independent, so
      // even a large library needs just one small dictionary at a time.
      const value=deflateRawSync(parts[i],{level:1,windowBits:14,memLevel:6})
      parts[i]=null
      bytes+=value.length
      if(bytes>6*1024*1024){clear();return}
      ends.push(bytes)
      pending.push(value)
      staged+=value.length
      // Avoid holding an entire IPC reply across dozens of writes.
      // Bound the staging area and yield frequently to playback requests.
      if(staged>=192*1024||pending.length===8||i+1===parts.length){
        await handle.writeFile(Buffer.concat(pending,staged))
        pending.length=0
        staged=0
      }
    }
    current.ends=ends
    // Once the first large response is packed, the serialized IPC batches
    // and their temporary track copies no longer need to stay in the heap.
    if(!released&&parts.length>=32){
      released=true
      // For primed batches the transferred storage is external
      // to the JS heap. Collect after packing even below that threshold.
      setImmediate(()=>{if(slot===current)releaseLibrary(bytes>=1024*1024?0:16)})
    }
  }
  function remember(reply,file){
    if(slot&&slot.revision===reply.revision)return
    clear()
    if(!Array.isArray(reply.data)||!reply.data.length||reply.delta)return
    const parts=reply.data.slice()
    if(reply.lists!==undefined)parts.push(reply.lists)
    if(parts.length>512||parts.some(s=>s.length>524288))return
    const current=slot={revision:reply.revision,hasLists:reply.lists!==undefined}
    pack(current,parts,file).catch(()=>{if(slot===current)clear()})
  }
  async function recall(revision){
    const current=slot
    if(!current?.ends||current.revision!==revision)return
    try{
      const buffer=Buffer.allocUnsafe(current.ends.at(-1))
      const read=await current.handle.read(buffer,0,buffer.length,0)
      if(slot!==current||read.bytesRead!==buffer.length)return
      const data=current.ends.map((end,i)=>{
        const chunk=buffer.subarray(current.ends[i-1]??0,end)
        return inflateRawSync(chunk,{maxOutputLength:2097152}).toString()
      })
      const lists=current.hasLists?data.pop():undefined
      return {data,lists,revision}
    }catch{if(slot===current)clear()}
  }
  return {remember,recall,clear}
}
module.exports.viewCache=viewCache
