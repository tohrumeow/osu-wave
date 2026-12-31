// Coalesce fragmented responses without buffering entire assets or delaying the first write.
async function* batches(body,signal){
  let group=[],size=0,first=true
  for await(const bytes of body){
    signal?.throwIfAborted()
    if(!bytes.length)continue
    group.push(bytes)
    size+=bytes.length
    if(first||size>=384*1024||group.length>=32){
      first=false
      yield group
      group=[]
      size=0
    }
  }
  signal?.throwIfAborted()
  if(group.length)yield group
}
module.exports=async function* downloadChunks(body,signal){
  for await(const group of batches(body,signal))yield group.length===1?group[0]:Buffer.concat(group)
}
// Write the HTTP or ZIP reader's own buffers. At most one group is on disk
// while the next is collected. No pooled memory is transferred or detached.
async function writeAll(fd,group,position){
  let i=0
  while(i<group.length){
    let {bytesWritten:n}=await fd.writev(i?group.slice(i):group,position)
    if(!n)throw Error('short write')
    if(position!==undefined)position+=n
    while(i<group.length&&n>=group[i].length)n-=group[i++].length
    if(n)group[i]=group[i].subarray(n)
  }
}
module.exports.write=async function write(fd,body,limit,consume,signal,progress,offset){
  let pending,size=0
  try{
    for await(const group of batches(body,signal)){
      const position=offset===undefined?undefined:offset+size
      for(const part of group){
        size+=part.length
        if(size>limit)throw Error('size')
        const result=consume(part)
        if(result?.then)await result
      }
      await pending
      signal?.throwIfAborted()
      const done=size
      pending=writeAll(fd,group,position).then(()=>progress?.(done))
      pending.catch(()=>{})
    }
  }finally{await pending}
  signal?.throwIfAborted()
  return size
}
