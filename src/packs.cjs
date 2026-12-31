// Read bounded ZIP entries for cursor skins and storyboards of older imports.
const {crc32}=require('node:zlib')
const MAX=128*1024*1024

async function limited(stream,max){
  const chunks=[]
  let size=0
  for await(const buf of stream){
    size+=buf.length
    if(size>max)throw Error('size')
    chunks.push(buf)
  }
  return Buffer.concat(chunks,size)
}
function check(z,e,limit){
  if(e.uncompressedSize>limit || e.compressedSize>MAX || e.isEncrypted())throw Error('size')
  return z.openReadStreamPromise(e)
}
async function readEntry(z,e,limit){
  const data=await limited(await check(z,e,limit),limit)
  if(data.length!==e.uncompressedSize || crc32(data)!==e.crc32)throw Error('crc')
  return data
}
// Only write into the private staging directory. The caller commits the set
// after every entry has passed both the declared length and CRC checks.
async function writeEntry(z,e,limit,file){
  const fs=require('node:fs/promises')
  const fd=await fs.open(file,'wx')
  try{
    const stream=await check(z,e,limit)
    let sum=0
    const size=await require('./download-chunks.cjs').write(fd,stream,e.uncompressedSize,part=>{
      sum=crc32(part,sum)
    })
    if(size!==e.uncompressedSize||sum!==e.crc32)throw Error('crc')
  }finally{await fd.close()}
}
module.exports={readEntry,writeEntry}
