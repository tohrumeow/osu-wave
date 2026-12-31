// Sample completed writes. A rolling window smooths the bursts produced by
// CDNs and concurrent writes. No polling and no history after completion.
function meter(publish,now=()=>performance.now()){
  let samples=[],last=-Infinity,previous=-1
  return message=>{
    const {state,bytes=0,total=0}=message
    const time=now()
    if(state!=='loading'){
      samples=[]
      last=-Infinity
      previous=-1
      return publish(message)
    }
    if(bytes<previous){samples=[];last=-Infinity}
    previous=bytes
    if(time-last<250&&(!total||bytes<total))return
    last=time
    while(samples.length>1&&time-samples[1].time>=1600)samples.shift()
    const first=samples[0]
    const speed=first&&time>first.time?Math.round((bytes-first.bytes)*1000/(time-first.time)):0
    samples.push({bytes,time})
    if(samples.length>10)samples.shift()
    const percent=total>0?Math.min(99,Math.floor(bytes*100/total)):null
    publish({...message,bytes,total,percent,speed})
  }
}

// Preview supports an explicit transfer check, never an install or a launch.
// The renderer cannot supply a URL, a filename, a digest or a destination.
function transfers({updater,launcher,platform,quit,send,temp,request=fetch}){
  let active,last
  const post=m=>{last=m;send(m)}
  const publish=meter(post)
  const onBytes=(bytes,total)=>publish({state:bytes===total?'verifying':'loading',bytes,total})
  const installer=updater.installer({file:launcher,platform,quit,onBytes,progress:()=>{}})
  async function check(signal){
    const fs=require('node:fs/promises'),path=require('node:path')
    const release=await require('./updates.cjs').latestRelease(request,signal)
    if(release.draft||release.prerelease)throw Error('release')
    const asset=updater.artifact(release,platform==='win32'?'osu-wave.exe':'osu-wave-linux-'+process.arch+'.AppImage')
    if(!asset)throw Error('asset')
    await updater.authenticate(asset,signal,request)
    signal.throwIfAborted()
    const dir=await fs.mkdtemp(path.join(temp(),'wave-check-'))
    try{
      onBytes(0,asset.size)
      await updater.download(asset,path.join(dir,'check.bin'),platform,signal,()=>{},request,onBytes)
    }finally{await fs.rm(dir,{recursive:true,force:true,maxRetries:3})}
  }
  return {
    cancel(){active?.abort();installer.cancel()},
    async start(asset){
      if(active)return 'busy'
      const controller=active=new AbortController()
      publish({state:'connecting'})
      const start=performance.now()
      let result='failed'
      try{
        if(asset){
          onBytes(0,asset.size)
          result=await installer.install(asset)
        }else{
          await check(AbortSignal.any([controller.signal,AbortSignal.timeout(600000)]))
          controller.signal.throwIfAborted()
          result='checked'
        }
      }catch{if(controller.signal.aborted)result='cancelled'}
      finally{
        const total=last.total||0
        active=undefined
        publish({state:result,total,bytes:last.bytes||0,ms:Math.round(performance.now()-start)})
      }
      return result
    }
  }
}
module.exports={meter,transfers}
