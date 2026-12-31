// Portable Windows wrapper / Linux AppImage. All inputs except the selected
// revision come from the main process and authenticated GitHub release metadata.
const fs=require('node:fs/promises')
const path=require('node:path')
const {spawn}=require('node:child_process')
const {digest}=require('./updates.cjs')
const {handoff}=require('./update-worker.cjs')
const {verifySignature}=require('./update-signature.cjs')
const hosts=['github.com','release-assets.githubusercontent.com','objects.githubusercontent.com']

function target(platform,env){
  const file=platform==='win32'?env.OSUWAVE_LAUNCHER:platform==='linux'?env.APPIMAGE:null
  if(!file||!path.isAbsolute(file)||!(platform==='win32'?/\.exe$/i:/\.AppImage$/i).test(file))return null
  return file
}
function artifact(release,name){
  const asset=release.assets?.find(a=>a.name===name&&a.state==='uploaded')
  if(!asset||!/^sha256:[a-f0-9]{64}$/.test(asset.digest)||!Number.isSafeInteger(asset.size)||
    asset.size<1024||asset.size>1024**3||!/^v?\d+(\.\d+){0,2}$/.test(release.tag_name))return
  const url='https://github.com/tohrumeow/osu-wave/releases/download/'+release.tag_name+'/'+name
  const sig=release.assets.find(a=>a.name===name+'.sig'&&a.state==='uploaded')
  if(asset.browser_download_url!==url||sig?.size!==64||sig.browser_download_url!==url+'.sig')return
  return {url,tag:release.tag_name,name,digest:asset.digest,size:asset.size}
}
async function response(source,signal,request,headers={}){
  let url=new URL(source),res
  for(let i=0;i<5;i++){
    if(url.protocol!=='https:'||!hosts.includes(url.hostname)||url.port||url.username||url.password)throw Error('origin')
    res=await request(url,{signal,redirect:'manual',credentials:'omit',headers:{'User-Agent':'osu-wave','Accept-Encoding':'identity',...headers}})
    if(![301,302,303,307,308].includes(res.status))return {res,url}
    await res.body?.cancel()
    url=new URL(res.headers.get('location'),url)
  }
  throw Error('redirect')
}
async function full(res){
  if(res.status===200&&res.body)return res.body
  await res.body?.cancel()
  throw Error('download')
}
async function authenticate(asset,signal,request=fetch){
  const body=await full((await response(asset.url+'.sig',signal,request)).res)
  const sig=Buffer.alloc(64)
  let length=0
  for await(const chunk of body){
    signal.throwIfAborted()
    if(length+chunk.length>64)throw Error('signature')
    sig.set(chunk,length)
    length+=chunk.length
  }
  verifySignature(asset,sig.subarray(0,length))
}
async function download(asset,file,platform,signal,progress,request=fetch,onBytes){
  signal.throwIfAborted()
  const chunks=require('./download-chunks.cjs')
  const controller=new AbortController()
  const active=AbortSignal.any([controller.signal,signal])
  let fd,hash,last=0,primary=0,extra=0,helpers
  function report(){
    const done=primary+extra
    if(active.aborted)return
    const percent=Math.min(99,Math.floor(done*100/asset.size))
    if(percent>last)progress(last=percent)
    onBytes?.(done,asset.size)
  }
  try{
    fd=await fs.open(file,'wx',0o700)
    const {res,url}=await response(asset.url,active,request)
    const body=await full(res)
    const etag=res.headers?.get('etag')
    const eligible=asset.size>=32*1024*1024&&res.headers?.get('accept-ranges')==='bytes'&&
      /^"[^"]+"$/.test(etag||'')&&Number(res.headers.get('content-length'))===asset.size&&
      !res.headers.get('content-encoding')
    hash=require('./download-digest.cjs')(asset.size)
    let cut=asset.size
    // The main response stays open. Helpers may write only into the suffix.
    // On a refused range, wait for their writes to stop, then let the original
    // stream overwrite the entire suffix, preserving the original hash state.
    function assist(start){
      const abort=new AbortController()
      const guard=AbortSignal.any([active,abort.signal])
      const part=Math.ceil((asset.size-start)/9)
      let next=start
      // A stalled helper must not hold up an otherwise healthy main stream.
      const idle=setTimeout(()=>abort.abort(),15000)
      async function lane(){
        while(next<asset.size){
          guard.throwIfAborted()
          const from=next
          next+=part
          const to=Math.min(asset.size,next)-1
          const length=to-from+1
          const headers={Range:'bytes='+from+'-'+to,'If-Range':etag}
          const {res:r}=await response(url,guard,request,headers)
          if(r.status!==206||!r.body||r.headers.get('etag')!==etag||
             r.headers.get('content-range')!=='bytes '+from+'-'+to+'/'+asset.size||
             (r.headers.has('content-length')&&Number(r.headers.get('content-length'))!==length)||
             !['identity',null].includes(r.headers.get('content-encoding'))){
            await r.body?.cancel()
            throw Error('range')
          }
          let previous=0
          const size=await chunks.write(fd,r.body,length,()=>{},guard,n=>{
            idle.refresh()
            extra+=n-previous
            previous=n
            report()
          },from)
          if(size!==length)throw Error('size')
        }
      }
      const tasks=Array.from({length:3},lane)
      return Promise.all(tasks).then(()=>true,async()=>{
        abort.abort()
        await Promise.allSettled(tasks)
        extra=0
        report()
        return false
      }).finally(()=>clearTimeout(idle))
    }
    async function* front(){
      let received=0,started
      for await(const bytes of body){
        active.throwIfAborted()
        if(received+bytes.length>asset.size)throw Error('size')
        // Measure the first second of the actual transfer, excluding redirects.
        // Leave fast servers and small downloads on the single-pass path.
        if(eligible&&!helpers){
          const now=performance.now()
          started??=now
          const ms=now-started
          if(ms>=1000&&received*1000<8*1024*1024*ms&&asset.size-received>=24*1024*1024){
            cut=received+Math.ceil((asset.size-received)/4)
            helpers=assist(cut)
          }
        }
        if(cut<asset.size&&received+bytes.length>=cut){
          const n=cut-received
          if(n)yield bytes.subarray(0,n)
          if(await helpers)return
          active.throwIfAborted()
          cut=asset.size
          if(n<bytes.length)yield bytes.subarray(n)
        }else yield bytes
        received+=bytes.length
      }
    }
    const size=await chunks.write(fd,eligible?front():body,asset.size,hash.add,active,n=>{
      primary=n
      report()
    },0)
    if(size!==cut||size+extra!==asset.size)throw Error('size')
    await fd.sync()
    active.throwIfAborted()
    const actual=cut===asset.size?'sha256:'+(await hash.finish()):await digest(file,active)
    if(actual!==asset.digest)throw Error('digest')
  }finally{
    controller.abort()
    if(helpers)await helpers
    await hash?.close()
    await fd?.close()
  }
  signal.throwIfAborted()
  await checkFormat(file,platform)
  signal.throwIfAborted()
  progress(100)
}
async function checkFormat(file,platform){
  if(!(await fs.lstat(file)).isFile())throw Error('target')
  const fd=await fs.open(file,'r')
  try{
    const b=Buffer.alloc(64)
    if((await fd.read(b,0,64,0)).bytesRead!==64)throw Error('format')
    if(platform==='win32'){
      const pe=Buffer.alloc(4)
      await fd.read(pe,0,4,b.readUInt32LE(60))
      if(b.toString('ascii',0,2)!=='MZ'||pe.readUInt32LE()!==0x4550)throw Error('format')
    }else if(b.readUInt32BE()!==0x7f454c46||b.readUInt16LE(18)!==62||b.toString('hex',8,11)!=='414902')throw Error('format')
  }finally{await fd.close()}
}
async function worker(job){
  const child=spawn(process.execPath,[require.resolve('./update-worker.cjs')],{
    detached:true,windowsHide:true,stdio:['ignore','ignore','ignore','ipc'],
    env:{...process.env,ELECTRON_RUN_AS_NODE:'1'}
  })
  const timer=setTimeout(()=>child.kill(),15000)
  try{
    const ready=new Promise((resolve,reject)=>{
      child.once('error',reject)
      child.once('exit',()=>reject(Error('worker')))
      child.once('message',msg=>msg==='ready'?resolve():reject(Error('worker')))
    })
    child.send(job)
    await ready
    child.send('install')
    child.disconnect()
    child.unref()
  }finally{clearTimeout(timer)}
}
function installer({file,platform,quit,progress,launch=worker,onBytes}){
  let active
  return {
    cancel(){active?.abort()},
    async install(asset){
      if(active||!file||!asset)return 'failed'
      const controller=active=new AbortController()
      let dir
      try{
        await checkFormat(file,platform)
        dir=await fs.mkdtemp(path.join(path.dirname(file),'.osuwave-update-'))
        const signal=AbortSignal.any([controller.signal,AbortSignal.timeout(600000)])
        await authenticate(asset,signal)
        await download(asset,path.join(dir,'next'),platform,signal,progress,fetch,onBytes)
        const previous=await digest(file)
        if(previous===asset.digest)throw Error('identical')
        signal.throwIfAborted()
        await launch({dir,file,previous,next:asset.digest,pid:process.pid})
        dir=null
        quit()
        return 'restart'
      }catch{
        const result=controller.signal.aborted?'cancelled':'failed'
        if(dir)await fs.rm(dir,{recursive:true,force:true}).catch(()=>{})
        active=null
        return result
      }
    }
  }
}
module.exports={target,artifact,authenticate,download,installer,handoff}
