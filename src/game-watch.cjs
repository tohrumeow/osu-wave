// Only report whether an osu! client is running. No paths leave this module.
const fs=require('node:fs/promises')
const path=require('node:path')
const {execFile}=require('node:child_process')
const client=name=>/^(osu!|osu!\.exe|osu\.appimage|osu!\.appimage|osu!lazer|osu!lazer\.exe|osu\.Game\.Desktop)$/i.test(name)
async function running(){
  if(process.platform==='win32'){
    const tasklist=path.join(process.env.SystemRoot,'System32','tasklist.exe')
    return new Promise((resolve,reject)=>execFile(tasklist,
      ['/fo','csv','/nh','/fi','IMAGENAME eq osu!*'],{windowsHide:true,timeout:3000},(err,out)=>{
        if(err)return reject(err)
        resolve(out.split(/\r?\n/).some(line=>client(line.split('"')[1]||'')))
      }))
  }
  if(process.platform!=='linux')throw Error('Unsupported')
  const dirs=(await fs.readdir('/proc')).filter(name=>/^\d+$/.test(name))
  for(let i=0;i<dirs.length;i+=16){
    const matches=await Promise.all(dirs.slice(i,i+16).map(async id=>{
      try{
        const command=(await fs.readFile('/proc/'+id+'/comm','utf8')).trim()
        if(client(command))return true
        if(!/^(wine(64)?(-preloader)?|osu\.Game\.Deskto|osu)$/i.test(command))return false
        const args=(await fs.readFile('/proc/'+id+'/cmdline','utf8')).split('\0')
        return client(path.win32.basename(/^wine/i.test(command)?args[1]||'':args[0]))
      }catch{return false}
    }))
    if(matches.some(Boolean))return true
  }
  return false
}

function watch(change,probe=running,period=4000){
  let stopped=false,timer,active=false,misses=0
  async function poll(){
    let found
    try{found=await probe()}catch{found=false}
    if(stopped)return
    if(found)misses=0
    else if(active&&++misses<2)found=true
    if(active!==found){active=found;change(found)}
    timer=setTimeout(poll,period)
  }
  poll()
  return ()=>{stopped=true;clearTimeout(timer)}
}
module.exports={watch,client,running}
