// Display only. Decode bounded chunks, accumulate channel energy and discard PCM.
// The player still uses its own source for sound, effects and normalization.
async function sketch(src,duration,fast=true,reuseInput=false){
  if(!src.startsWith('file:///')||!(duration>0&&duration<=1200))return
  const response=await fetch(src,{cache:'no-store'})
  const limit=32*1024*1024
  if(!response.ok||Number(response.headers.get('content-length'))>limit)return
  // Linux Lightweight can read into a single bounded store. Byte readers
  // transfer the supplied store and return it through the resulting view.
  // Some file handlers expose a regular stream, so keep its default reader.
  let reader,chunk
  if(reuseInput){
    try{reader=response.body.getReader({mode:'byob'})}catch{}
    if(reader)chunk=new Uint8Array(128*1024)
  }
  reader??=response.body.getReader()
  let decoder,stream,bytes=0,frames=0,rate=0
  const bins=new Float32Array(1200)
  function energy(sampleRate,left,right){
    const samplesDecoded=left.length
    if(!samplesDecoded)return
    if(!sampleRate||rate&&rate!==sampleRate)throw Error('Sample rate changed')
    rate=sampleRate
    const stride=duration*rate/bins.length
    let i=0
    while(i<samplesDecoded){
      const bin=Math.floor((frames+i)/stride)
      if(bin>=bins.length)break
      const end=Math.min(samplesDecoded,Math.max(i+1,Math.ceil((bin+1)*stride)-frames))
      let sum=0
      // Uniform decimation for a 1200-pixel power envelope, never for playback.
      for(;i<end;i+=4)sum+=left[i]*left[i]+right[i]*right[i]
      i=end
      bins[bin]+=sum
    }
    frames+=samplesDecoded
  }
  // Align the centre of each analysis window to the output samples. The
  // MDCT overlap accounts for another half granule beyond synthesis delay.
  function subbands(sampleRate,power,from,to){
    rate=sampleRate
    const scale=bins.length/(duration*rate)
    const width=1152/power.length
    const delay=power.length===2?529:241
    const base=frames-from+delay
    for(let i=0;i<power.length;i++){
      const left=Math.max(0,base+i*width)
      const right=base+Math.min(to,(i+1)*width)
      if(right<=left)continue
      const first=Math.floor(left*scale)
      if(first>=bins.length)break
      const stop=Math.min(right,(first+1)/scale)
      bins[first]+=power[i]*(stop-left)
      if(stop<right&&first+1<bins.length)bins[first+1]+=power[i]*(right-stop)
    }
    frames+=to-from
  }
  function accumulate({channelData,samplesDecoded,sampleRate}){
    if(!samplesDecoded)return
    energy(sampleRate,channelData[0],channelData[1]||channelData[0])
    // Each decoded channel owns its output buffer. Only the bins survive
    // this chunk. Release the PCM before decoding the next part of the song.
    for(const channel of channelData){
      const data=channel.buffer
      if(data.byteLength&&data.byteLength===channel.byteLength)data.transfer?.(0)
    }
  }
  try{
    for(;;){
      const {value,done}=chunk?await reader.read(chunk):await reader.read()
      if(done)break
      // The next read only starts after push or the awaited decoder has
      // consumed this chunk. Never reuse a view detached by the last read.
      if(chunk)chunk=new Uint8Array(value.buffer)
      bytes+=value.length
      if(bytes>limit)return
      if(!decoder&&!stream){
        if(value.length<4)return
        const head=new DataView(value.buffer,value.byteOffset,4).getUint32(0)
        if(head>>>8===0x494433||head>>>21===0x7ff){
          if(fast){
            importScripts('analysis-mp3.js')
            stream=await mp3Analysis(energy,duration>=2?subbands:null,duration>=90)
          }else{
            importScripts('../node_modules/mpg123-decoder/dist/mpg123-decoder.min.js')
            decoder=new self['mpg123-decoder'].MPEGDecoder()
          }
        }else if(head===0x4f676753&&String.fromCharCode(...value.subarray(0,64)).includes('vorbis')){
          importScripts('../node_modules/@wasm-audio-decoders/ogg-vorbis/dist/ogg-vorbis-decoder.min.js')
          decoder=new self['ogg-vorbis-decoder'].OggVorbisDecoder()
        }else return
        if(decoder)await decoder.ready
      }
      if(stream){stream.push(value);continue}
      for(let pos=0;pos<value.length;pos+=16384){
        accumulate(await decoder.decode(value.subarray(pos,pos+16384)))
      }
    }
    stream?.finish()
    if(decoder?.flush)accumulate(await decoder.flush())
    if(!rate||Math.abs(frames/rate-duration)>Math.max(.25,duration*.01))return
    const peak=Math.max(1e-10,...bins)
    return bins.map(n=>Math.pow(n/peak,.85))
  }catch(e){
    if(!fast||decoder)throw e
    // Re-open this local stream once. No partial envelope survives a fallback.
    return sketch(src,duration,false,reuseInput)
  }finally{
    decoder?.free()
    reader.cancel().catch(()=>{})
  }
}
self.onmessage=async({data})=>{
  const result=await sketch(data.src,data.duration,true,data.reuseInput).catch(()=>null)
  self.postMessage(result||null,result?[result.buffer]:[])
}
