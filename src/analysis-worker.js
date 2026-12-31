// Only decoded analysis data leaves this worker. The decks play the original.
const base='../node_modules/@ffmpeg/core/dist/umd/'
let ready,filter
// The player sends one recording at a time. Reuse 192 KiB of scratch space
// for the worker lifetime. A missing file or SIMD support is non-fatal.
function analysisFilter(){
  return filter??=fetch('analysis-filter.wasm').then(r=>r.arrayBuffer())
    .then(bytes=>WebAssembly.instantiate(bytes)).then(m=>m.instance.exports).catch(()=>null)
}
function fallback(){
  if(!ready)importScripts(base+'ffmpeg-core.js')
  return ready??=fetch(base+'ffmpeg-core.wasm').then(response=>{
    if(!response.ok)throw Error()
    return WebAssembly.compileStreaming(new Response(response.body,{headers:{'Content-Type':'application/wasm'}}))
  }).then(module=>createFFmpegCore({instantiateWasm(imports,receive){
    const instance=new WebAssembly.Instance(module,imports)
    receive(instance,module)
    return instance.exports
  }})).catch(()=>null)
}
// A match only needs the fingerprint. Compute it here while the decoded
// samples are hot and transfer the small arrays instead of the full PCM.
function reply(mono,compact){
  if(compact){
    try{
      if(typeof recordings==='undefined')importScripts('recordings.js')
      const signature=recordings.signature(mono)
      self.postMessage({signature},signature.wave?[signature.wave.buffer,signature.bands.buffer]:[])
      return
    }catch{ // Keep the original PCM fallback when compact matching is unavailable.
      if(mono.pages)mono=mono.flatten()
    }
  }
  self.postMessage([mono],[mono.buffer])
}
self.onmessage=async({data})=>{
  const compact=data.compact===true
  if(compact)data=data.bytes
  let core
  try{
    if(typeof decodeComparison==='undefined')importScripts('analysis-mono.js')
    const mono=await decodeComparison(new Uint8Array(data),await analysisFilter(),compact)
    if(mono){
      reply(mono,compact)
      return
    }
  }catch{ /* Unsupported streams still use the existing FFmpeg path. */ }
  try{
    core=await fallback()
    core.reset()
    core.setTimeout(15000)
    core.FS.writeFile('input',new Uint8Array(data),{canOwn:true})
    // Matching consumes only mono PCM at 8 kHz, never full-rate stereo.
    if(core.exec('-loglevel','error','-protocol_whitelist','file','-format_whitelist','mp3,ogg,flac',
      '-i','input','-map','0:a:0','-vn','-sn','-dn','-t','601',
      '-ar','8000','-ac','1','-f','f32le','out.pcm'))throw Error()
    const bytes=core.FS.readFile('out.pcm')
    if(!bytes.length||bytes.length>600*32000)throw Error()
    reply(new Float32Array(bytes.buffer),compact)
    return
  }catch{}finally{
    for(const name of ['input','out.pcm'])try{core.FS.unlink(name)}catch{}
  }
  self.postMessage(null)
}
