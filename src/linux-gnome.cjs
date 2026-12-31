// Optional, per-user GNOME Shell host. Install only on an explicit settings click.
const fs=require('node:fs')
const {join,isAbsolute}=require('node:path')
const {randomBytes}=require('node:crypto')
const {execFile}=require('node:child_process')
const uuid='capsule-preview@osuwave.app'
function owned(dir){
  if(!dir||!isAbsolute(dir))throw Error('Missing desktop directory')
  const s=fs.lstatSync(dir)
  if(!s.isDirectory()||(process.getuid&&(s.uid!==process.getuid()||(s.mode&0o022))))throw Error('Unsafe desktop directory')
}
function write(file,body){
  const tmp=file+'.'+randomBytes(8).toString('hex')
  fs.writeFileSync(tmp,body,{mode:0o600,flag:'wx'})
  try{fs.renameSync(tmp,file)}catch(e){fs.unlinkSync(tmp);throw e}
}
function install(data){
  const dir=join(data,'gnome-shell','extensions',uuid)
  fs.mkdirSync(dir,{recursive:true,mode:0o700})
  owned(dir)
  const metadata=join(dir,'metadata.json')
  if(fs.readdirSync(dir).length&&JSON.parse(fs.readFileSync(metadata,'utf8')).uuid!==uuid)
    throw Error('Existing extension')
  const source=fs.readFileSync(join(__dirname,'linux-extension.mjs'))
  write(metadata,JSON.stringify({uuid,name:'osu!wave Preview',description:'Display and control the local osu!wave capsule.',
    'shell-version':['47','48','49','50','51'],version:1}))
  write(join(dir,'extension.js'),source)
  return dir
}
function installed(data){
  return fs.existsSync(join(data,'gnome-shell','extensions',uuid,'extension.js'))
}
async function enable(data,run=execFile){
  try{install(data)}catch{return false}
  return new Promise(resolve=>run('/usr/bin/gnome-extensions',['enable',uuid],{timeout:4000},
    error=>resolve(error?'installed':'enabled')))
}
function publish({port,token},dir=process.env.XDG_RUNTIME_DIR){
  owned(dir)
  const file=join(dir,'osuwave-preview-panel.json')
  const body=JSON.stringify({port,token})
  write(file,body)
  return ()=>{try{if(fs.readFileSync(file,'utf8')===body)fs.unlinkSync(file)}catch{}}
}
module.exports={install,installed,enable,publish,uuid}
