// Fingerprints only. The decks, EQ and normalization never use this signal.
// A small windowed-sinc filter keeps the original sample clock across chunk
// boundaries. Discard each input block once its last filter window is done.
function monoAnalysis(rate,simd){
  if(!Number.isInteger(rate)||rate<8000||rate>96000)throw Error('Unsupported rate')
  const target=8000,radius=32,taps=radius*2,phases=[]
  const cutoff=7400/rate
  function kernel(phase){
    let table=phases[phase]
    if(table)return table
    table=new Float32Array(taps)
    let sum=0
    for(let i=0;i<taps;i++){
      const d=i-(radius-1)-phase/target
      const x=Math.PI*cutoff*d
      const window=.5+.5*Math.cos(Math.PI*d/radius)
      sum+=(table[i]=(x?Math.sin(x)/x:1)*window)
    }
    for(let i=0;i<taps;i++)table[i]/=sum
    phases[phase]=table
    return table
  }
  // Common rates need at most 160 distinct phases. Unusual clocks and
  // runtimes without SIMD use the same window and clock in JavaScript.
  let a=target,b=rate
  while(b){const next=a%b;a=b;b=next}
  const period=target/a
  const fast=period<=256?simd:null
  const capacity=16384
  const buffer=fast?new Float32Array(fast.memory.buffer,0,capacity):new Float32Array(capacity)
  const output=fast?new Float32Array(fast.memory.buffer,65536,capacity):new Float32Array(capacity)
  if(fast){
    // The first window has zero padding, including when reusing the worker.
    buffer.fill(0,0,radius-1)
    const table=new Float32Array(fast.memory.buffer,131072)
    for(let i=0;i<period;i++)table.set(kernel(i*rate%target),i*taps)
    phases.length=0
  }
  function scalar(used,clock){
    let count=0
    for(let pos=0;pos+taps<=used;pos=Math.floor(clock/target)){
      const weights=kernel(clock%target)
      let value=0
      for(let i=0;i<taps;i++)value+=buffer[pos+i]*weights[i]
      output[count++]=value
      clock+=rate
    }
    return count
  }
  // Whole four-sample groups and 160-sample frames never straddle pages.
  const pages=[],size=64000
  let used=radius-1,total=0,out=0
  function push(left,right=left){
    if(left.length!==right.length||left.length>rate*10)throw Error('Invalid channel size')
    total+=left.length
    if(total>rate*601)throw Error('Too long')
    for(let offset=0;offset<left.length;){
      const n=Math.min(capacity-used,left.length-offset)
      buffer.set(left.subarray(offset,offset+n),used)
      if(left!==right){
        const vector=fast?n-n%4:0
        if(vector){
          output.set(right.subarray(offset,offset+vector),used)
          fast.mix(used,used+vector)
        }
        for(let i=vector;i<n;i++)buffer[used+i]=(buffer[used+i]+right[offset+i])*.5
      }
      used+=n
      offset+=n
      const clock=out*rate%target
      const count=fast?fast.filter(used,rate,clock,out%period,period):scalar(used,clock)
      const consumed=Math.floor((clock+count*rate)/target)
      buffer.copyWithin(0,consumed,used)
      used-=consumed
      for(let i=0;i<count;){
        const start=out%size
        if(!start)pages.push(new Float32Array(size))
        const len=Math.min(count-i,size-start)
        pages[pages.length-1].set(output.subarray(i,i+len),start)
        out+=len
        i+=len
      }
    }
  }
  function finish(paged=false){
    const length=Math.round(total*target/rate)
    push(new Float32Array(radius))
    if(!length||out<length)throw Error('Incomplete signal')
    pages.length=Math.ceil(length/size)
    if(length%size)pages[pages.length-1]=pages.at(-1).subarray(0,length%size)
    // Matching consumes pages directly. Flatten only for PCM consumers or recovery.
    const flatten=()=>{
      const result=new Float32Array(length)
      for(let i=0;i<pages.length;i++)result.set(pages[i],i*size)
      return result
    }
    return paged?{length,pages,flatten}:flatten()
  }
  return {push,finish}
}
async function decodeComparison(bytes,simd,paged=false){
  const head=new DataView(bytes.buffer,bytes.byteOffset,4).getUint32(0)
  let decoder,filter,rate
  if(head>>>8===0x494433||head>>>21===0x7ff){
    try{
      if(typeof mp3Analysis==='undefined')importScripts('analysis-mp3.js')
      const stream=await mp3Analysis((hz,left,right)=>{
        filter??=monoAnalysis(hz,simd)
        filter.push(left,right)
      })
      stream.push(bytes)
      stream.finish()
      return filter.finish(paged)
    }catch{
      // Discard any partial fingerprint before restarting on the original bytes.
      filter=undefined
    }
    if(!self['mpg123-decoder'])importScripts('../node_modules/mpg123-decoder/dist/mpg123-decoder.min.js')
    decoder=new self['mpg123-decoder'].MPEGDecoder()
  }else if(head===0x4f676753&&String.fromCharCode(...bytes.subarray(0,64)).includes('vorbis')){
    if(!self['ogg-vorbis-decoder'])importScripts('../node_modules/@wasm-audio-decoders/ogg-vorbis/dist/ogg-vorbis-decoder.min.js')
    decoder=new self['ogg-vorbis-decoder'].OggVorbisDecoder()
  }else return
  function consume({sampleRate,channelData,samplesDecoded,errors}){
    if(errors?.length)throw Error('Damaged stream')
    if(!samplesDecoded)return
    if(rate&&rate!==sampleRate||channelData.length>2||channelData[0].length!==samplesDecoded)
      throw Error('Unsupported stream')
    rate=sampleRate
    filter??=monoAnalysis(rate,simd)
    filter.push(channelData[0],channelData[1])
    // The filter has copied its short overlap. Retire only complete,
    // individually owned outputs, never a subarray of the decoder heap.
    for(const channel of channelData){
      const data=channel.buffer
      if(data.byteLength&&data.byteLength===channel.byteLength)data.transfer?.(0)
    }
  }
  try{
    await decoder.ready
    for(let i=0;i<bytes.length;i+=16384)consume(await decoder.decode(bytes.subarray(i,i+16384)))
    if(decoder.flush)consume(await decoder.flush())
    return filter?.finish(paged)
  }finally{decoder.free()}
}
if(typeof module!=='undefined')module.exports={monoAnalysis,decodeComparison}
