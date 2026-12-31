// Only a single shard is read on a page visit. Nothing in this index is
// fetched at startup or constructed from a user-supplied path or URL.
const {readFile}=require('node:fs/promises')
const {join}=require('node:path')
const artists=require('./artists.js')
const count=32
function shard(key){
  let n=0
  for(let i=0;i<key.length;i++)n=(n*31+key.charCodeAt(i))|0
  return (n>>>0)%count
}
async function tracks(name){
  if(typeof name!=='string'||name.length>256||!name.trim())return []
  const key=artists.creditKey(name)
  const data=JSON.parse(await readFile(join(__dirname,'artist-maps',shard(key)+'.json'),'utf8'))
  if(!Object.hasOwn(data,key)||!Array.isArray(data[key]))return []
  const result=[]
  for(const [setId,artist,title] of data[key]){
    if(Number.isSafeInteger(setId)&&setId>0&&typeof artist==='string'&&typeof title==='string'&&artist&&title)
      result.push({setId,artist,title})
  }
  return result
}
module.exports={tracks,shard,count}
