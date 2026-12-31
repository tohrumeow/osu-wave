// Keep large lazer resource lists out of the object graph until a specific
// chart or storyboard needs them. 32-byte hashes take 43 base64url characters.
function pack(rows){
  return rows.map(([name,hash])=>Buffer.from(hash,'hex').toString('base64url')+name.replaceAll('%','%25').replaceAll('\n','%0A')).join('\n')
}
function unpack(data,legacy){
  if(typeof data!=='string')return Array.isArray(legacy)?legacy:[]
  const rows=[]
  for(const entry of data.split('\n')){
    if(entry.length<=43||!/^[a-zA-Z0-9_-]{43}/.test(entry))continue
    const name=entry.slice(43).replaceAll('%0A','\n').replaceAll('%25','%')
    rows.push([name,Buffer.from(entry.slice(0,43),'base64url').toString('hex')])
  }
  return rows
}
function media(assets,samples){
  const result={}
  if(assets.length){
    result.visuals=assets.find(([name])=>name.endsWith('.osb'))?.[1]||assets.length
    result.assetIndex=pack(assets)
  }
  if(samples.length)result.sampleIndex=pack(samples)
  return result
}
function visible(row){
  // Read-only transport: ordinary tracks have no private indexes to strip.
  if(!('assets' in row||'samples' in row||'assetIndex' in row||'sampleIndex' in row)){
    // Keep accessor-backed cache rows out of JSON.stringify's inner loop.
    return Object.getOwnPropertyDescriptor(row,'charts')?.get?{...row}:row
  }
  const {assets,samples,assetIndex,sampleIndex,...track}=row
  if(Array.isArray(assets))track.visuals=assets.find(([name])=>name.endsWith('.osb'))?.[1]||assets.length
  return track
}
// Prepare the initial public reply in small slices during file I/O.
// Reuse the UTF-8 revision input for IPC. The renderer can discard each
// decoded part without keeping a second UTF-16 library through startup.
function batches(binary=false){
  const encoder=binary?new TextEncoder():null
  const hash=require('node:crypto').createHash('sha256').update('{"tracks":[')
  const parts=[]
  function append(rows){
    const part=JSON.stringify(rows)
    if(parts.length)hash.update(',')
    if(encoder){
      const bytes=encoder.encode(part)
      hash.update(bytes.subarray(1,-1))
      parts.push(bytes)
    }else{
      hash.update(part.slice(1,-1))
      parts.push(part)
    }
  }
  function finish(collections,status,previous){
    const lists=JSON.stringify(collections)
    hash.update(lists===undefined?']}':'],"collections":'+lists+'}')
    const revision=hash.digest('hex')
    return revision===previous?{...status,revision}:{...status,revision,data:parts,lists}
  }
  return {append,finish}
}
function prepare(){
  const chunks=batches(true),pending=[]
  function add(row){
    pending.push(visible(row))
    if(pending.length===96){chunks.append(pending);pending.length=0}
  }
  function finish(collections,status,previous){
    if(pending.length)chunks.append(pending)
    return chunks.finish(collections,status,previous)
  }
  return {add,finish}
}
// Send one string across Electron's isolated bridge instead of cloning every
// difficulty twice. Source status can change even when no song has changed.
function transport({tracks,collections,...status},previous,compact=false,prepared){
  if(prepared)return prepared.finish(collections,status,previous)
  if(compact&&tracks.length>500){
    // Keep the wire revision identical to the single-string path. Batching
    // limits UTF-16 expansion to the batches that actually need it.
    const chunks=batches()
    for(let i=0;i<tracks.length;i+=96)chunks.append(tracks.slice(i,i+96))
    return chunks.finish(collections,status,previous)
  }
  const data=JSON.stringify({tracks,collections})
  const revision=require('node:crypto').createHash('sha256').update(data).digest('hex')
  return revision===previous?{...status,revision}:{...status,revision,data}
}
// Automatic deltas use a separate position-based payload in main.cjs.
const batchLibrary=action=>action==='cache'||action===undefined||action==='refresh'
module.exports={media,prepare,visible,pack,unpack,transport,batchLibrary}
