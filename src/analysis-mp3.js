// Worker-local, analysis only. Cache the compiled code, never decoder state or PCM.
// A rejected stream is replayed through the original decoder from byte zero.
let mp3Module
async function mp3Analysis(consume,energy,spectral=false){
  const module=await (mp3Module??=fetch('analysis-mp3.wasm').then(r=>r.arrayBuffer()).then(b=>WebAssembly.compile(b)))
  return mp3Stream(new WebAssembly.Instance(module).exports,consume,energy,spectral)
}
function mp3Stream(wasm,consume,energy,spectral=false){
  const power=energy&&new Float32Array(wasm.memory.buffer,wasm.envelope(spectral),spectral?2:36)
  const input=new Uint8Array(wasm.memory.buffer,wasm.input(),32768)
  const left=new Float32Array(wasm.memory.buffer,wasm.output(),1152)
  const right=new Float32Array(wasm.memory.buffer,wasm.output()+4608,1152)
  const view=new DataView(input.buffer,input.byteOffset,input.length)
  const kbps=[0,32,40,48,56,64,80,96,112,128,160,192,224,256,320,0]
  const rates=[44100,48000,32000]
  let used=0,skip=0,start=true,trailer=false,rate=0,frames=0,expected=0,begin=0,end=Infinity
  function fail(){throw Error('Use compatibility decoder')}
  function drain(final){
    let pos=0
    if(start){
      if(used<10)fail()
      if(view.getUint32(0)>>>8===0x494433){
        let size=0
        for(let i=6;i<10;i++){
          if(input[i]&128)fail()
          size=size*128+input[i]
        }
        pos=Math.min(used,size+10)
        skip=size+10-pos
      }
      start=false
    }
    // Hold back a complete header and the largest MPEG-1 Layer III frame.
    while(used-pos>=(final?4:1441)){
      if(final&&used-pos===128&&view.getUint32(pos)>>>8===0x544147){pos=used;break}
      if(trailer)fail()
      if(frames&&used-pos>=32&&view.getUint32(pos)===0x41504554&&view.getUint32(pos+4)===0x41474558){
        // APEv2 header. Its length includes the footer but excludes this header.
        const size=view.getUint32(pos+12,true)+32
        if(view.getUint32(pos+8,true)!==2000||!(input[pos+23]&32)||size<64)fail()
        trailer=true
        skip=Math.max(0,size-(used-pos))
        pos=Math.min(used,pos+size)
        continue
      }
      const h=input[pos+2],hz=rates[h>>2&3],bitrate=kbps[h>>4]
      if(input[pos]!==255||input[pos+1]!==251||input[pos+3]>=192||!hz||!bitrate||rate&&rate!==hz)fail()
      const size=Math.floor(144000*bitrate/hz)+(h>>1&1)
      if(size>used-pos)fail()
      if(!rate){
        rate=hz
        const magic=view.getUint32(pos+36)
        if(magic===0x496e666f||magic===0x58696e67){ // Info or Xing with LAME-compatible gapless fields
          if(size<180||view.getUint32(pos+40)!==15)fail()
          const encoder=view.getUint32(pos+156)
          if(encoder!==0x4c414d45&&encoder!==0x4c617663&&encoder!==0x4c617666)fail()
          expected=view.getUint32(pos+44)
          const gap=view.getUint32(pos+176)&0xffffff
          begin=(gap>>>12)+529
          end=expected*1152-Math.max(0,(gap&4095)-529)
          if(!expected||begin>=end)fail()
          pos+=size
          continue
        }
      }
      if(wasm.readFrame(pos,size)!==size)fail()
      const from=Math.max(0,begin-frames*1152),to=Math.min(1152,end-frames*1152)
      if(from<to){
        if(power)energy(rate,power,from,to)
        else if(!from&&to===1152)consume(rate,left,right)
        else consume(rate,left.subarray(from,to),right.subarray(from,to))
      }
      frames++
      pos+=size
    }
    input.copyWithin(0,pos,used)
    used-=pos
    if(final&&(used||skip||!frames||expected&&frames!==expected))fail()
  }
  function push(bytes){
    for(let i=0;i<bytes.length;){
      if(skip){
        const n=Math.min(skip,bytes.length-i)
        skip-=n
        i+=n
        continue
      }
      const n=Math.min(bytes.length-i,input.length-used)
      input.set(bytes.subarray(i,i+n),used)
      used+=n
      i+=n
      if(used===input.length)drain(false)
    }
  }
  return {push,finish:()=>drain(true)}
}
if(typeof module!=='undefined')module.exports={mp3Stream}
