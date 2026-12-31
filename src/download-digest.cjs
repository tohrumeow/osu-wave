// Large updates and large startup caches share this helper. Bound the queue
// to four reusable blocks and return them as the hash consumes the stream.
const {createHash}=require('node:crypto')
const {Worker,parentPort,workerData}=require('node:worker_threads')
if(workerData?.waveUpdateHash){
  const hash=createHash('sha256')
  parentPort.on('message',bytes=>{
    if(bytes===null){
      parentPort.postMessage(hash.digest('hex'))
      parentPort.close()
    }else{
      hash.update(bytes)
      parentPort.postMessage(bytes.buffer,[bytes.buffer])
    }
  })
}
module.exports=function createDigest(size){
  let worker
  if(size>=16*1024*1024){
    try{worker=new Worker(__filename,{workerData:{waveUpdateHash:true}})}catch{}
  }
  if(!worker){
    const hash=createHash('sha256')
    return {add:b=>hash.update(b),finish:()=>hash.digest('hex'),close(){}}
  }
  const limit=512*1024,free=[]
  let count=0,current,used=0,waiting,failure,complete=false
  const result=Promise.withResolvers()
  result.promise.catch(()=>{})
  function failed(error){
    failure=error
    waiting?.reject(error)
    result.reject(error)
  }
  worker.once('error',failed)
  worker.once('exit',()=>{if(!complete)failed(Error('verification worker stopped'))})
  worker.on('message',data=>{
    if(typeof data==='string'){complete=true;result.resolve(data);return}
    if(waiting){waiting.resolve(data);waiting=null}
    else free.push(data)
  })
  function flush(){
    if(!used)return
    worker.postMessage(current.subarray(0,used),[current.buffer])
    current=null
    used=0
  }
  return {
    async add(bytes){
      for(let offset=0;offset<bytes.length;){
        if(failure)throw failure
        if(!current){
          let buffer=free.pop()
          if(!buffer&&count<4){buffer=new ArrayBuffer(limit);count++}
          if(!buffer){waiting=Promise.withResolvers();buffer=await waiting.promise}
          current=new Uint8Array(buffer)
        }
        const n=Math.min(limit-used,bytes.length-offset)
        current.set(bytes.subarray(offset,offset+n),used)
        used+=n;offset+=n
        if(used===limit)flush()
      }
    },
    finish(){flush();worker.postMessage(null);return result.promise},
    close(){complete=true;return worker.terminate()}
  }
}
