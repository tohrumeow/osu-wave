// Offline Windows release host. Only the public OpenPGP certificate belongs in git.
const fs=require('node:fs')
const path=require('node:path')
const os=require('node:os')
const {createHash,randomBytes}=require('node:crypto')
const {spawnSync}=require('node:child_process')
const {dpapi}=require('./update-signing.cjs')
const pin=path.resolve(__dirname,'../packaging/linux/osu-wave-linux.asc')
const windows=process.platform==='win32'
const home=windows&&path.join(process.env.LOCALAPPDATA,'osu-wave','update-signing','appimage')
const passFile=home&&path.join(home,'passphrase.dpapi')
const uid='osu!wave Linux (tohrumeow)'
const gpgPath=windows&&path.join(process.env.ProgramFiles,'Git','usr','bin')
function run(name,args,input,cwd){
  const bin=windows?path.join(gpgPath,name+'.exe'):name
  // Git for Windows ships the MSYS2 version of GnuPG.
  if(windows)args=args.map(arg=>/^[A-Za-z]:[\\/]/.test(arg)
    ?'/'+arg[0].toLowerCase()+arg.slice(2).replaceAll('\\','/'):arg)
  const r=spawnSync(bin,args,{cwd,input,windowsHide:true,timeout:120000,maxBuffer:1024*1024})
  if(r.error)throw r.error
  if(r.status!==0)throw Error(name+' failed: '+r.stderr.toString().slice(-460))
  return r.stdout
}
function privateGpg(args){
  const pass=dpapi('Unprotect',fs.readFileSync(passFile))
  try{
    return run('gpg',['--no-options','--homedir',home,'--batch','--no-tty','--pinentry-mode','loopback',
      '--passphrase-fd','0',...args],pass)
  }finally{pass.fill(0)}
}
function exported(){
  const pub=run('gpg',['--no-options','--homedir',home,'--batch','--armor','--export',uid])
  if(!pub.toString().startsWith('-----BEGIN PGP PUBLIC KEY BLOCK-----'))throw Error('Missing Linux certificate')
  return Buffer.from(pub.toString().replace(/\r\n/g,'\n'))
}
function initialize(){
  if(!windows||process.env.CI||fs.existsSync(pin))throw Error('Refusing to replace Linux signing identity')
  if(fs.existsSync(home)){
    if(fs.readdirSync(home).sort().join()!=='gpg-agent.conf,passphrase.dpapi')throw Error('Signing directory is in use')
  }else prepareStorage()
  privateGpg(['--quick-generate-key',uid,'rsa3072','sign','0'])
  fs.writeFileSync(pin,exported(),{flag:'wx'})
}
function prepareStorage(){
  const pass=Buffer.from(randomBytes(36).toString('base64')+'\n')
  try{
    const locked=dpapi('Protect',pass)
    if(!dpapi('Unprotect',locked).equals(pass))throw Error('Could not protect passphrase')
    fs.mkdirSync(home,{mode:0o700})
    fs.writeFileSync(passFile,locked,{flag:'wx'})
  }finally{pass.fill(0)}
  fs.writeFileSync(path.join(home,'gpg-agent.conf'),'default-cache-ttl 1\nmax-cache-ttl 1\nignore-cache-for-signing\n',{flag:'wx'})
}
function certificate(){
  return Buffer.from(fs.readFileSync(pin,'utf8').replace(/\r\n/g,'\n'))
}

// The pinned Type 2 runtime reserves these sections. Check its entire layout
// before writing any bytes. appimagetool sets .digest_md5 before signing.
const runtimeSize=944632, md5=932096, signature=933136, key=934160, end=942352
const runtimeHash='617aa77314d57c8b8e4fae9c3f0b35af7b30d5529cb69e98f64f92510ed98a46'
function header(file){
  const fd=fs.openSync(file,'r'),buf=Buffer.alloc(runtimeSize+4)
  try{
    if(fs.readSync(fd,buf)!==buf.length||buf.toString('ascii',runtimeSize)!=='hsqs')throw Error('Missing SquashFS')
  }finally{fs.closeSync(fd)}
  const runtime=Buffer.from(buf.subarray(0,runtimeSize))
  runtime.fill(0,md5,md5+16)
  runtime.fill(0,signature,end)
  if(createHash('sha256').update(runtime).digest('hex')!==runtimeHash)throw Error('Unexpected AppImage runtime')
  return buf.subarray(0,runtimeSize)
}
function block(data,size){
  if(data.length>=size)throw Error('OpenPGP data too large')
  const bytes=Buffer.alloc(size)
  data.copy(bytes)
  return bytes
}
async function hash(file,head){
  const h=createHash('sha256')
  if(head)h.update(head)
  for await(const b of fs.createReadStream(file,{start:head?runtimeSize:0}))h.update(b)
  return h.digest('hex')
}
async function verify(file){
  const head=header(file)
  if(!head.subarray(key,end).equals(block(certificate(),end-key)))throw Error('Wrong embedded certificate')
  const area=head.subarray(signature,key)
  const length=area.indexOf(0)
  if(length<1||area.subarray(length).some(Boolean))throw Error('Invalid signature section')
  const sig=Buffer.from(area.subarray(0,length))
  head.fill(0,signature,end)
  const original=await hash(file,head)
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'wave-verify-'))
  try{
    fs.writeFileSync(path.join(dir,'pub.gpg'),run('gpg',['--no-options','--homedir',dir,'--batch','--dearmor'],certificate(),dir))
    fs.writeFileSync(path.join(dir,'embedded.asc'),sig)
    const check=(name,input)=>run('gpgv',['--homedir',dir,'--keyring','pub.gpg','--status-fd','1',name,input],undefined,dir)
      .toString().match(/^\[GNUPG:\] VALIDSIG ([A-F0-9]{40}) /m)?.[1]
    fs.writeFileSync(path.join(dir,'digest'),original)
    const fingerprint=check('embedded.asc','digest')
    if(!fingerprint||check(path.resolve(file)+'.asc',path.resolve(file))!==fingerprint)throw Error('Signature mismatch')
    return {fingerprint,original,sha256:await hash(file)}
  }finally{
    for(const f of ['pub.gpg','embedded.asc','digest'])fs.rmSync(path.join(dir,f),{force:true})
    fs.rmdirSync(dir)
  }
}
async function sign(source,destination,expected){
  if(!windows||process.env.CI||!fs.existsSync(passFile)||!exported().equals(certificate()))throw Error('Use the original release account for Linux signing')
  if(!/^[a-f0-9]{64}$/.test(expected)||!fs.lstatSync(source).isFile())throw Error('Expected reviewed AppImage and SHA-256')
  if(!destination.endsWith('.AppImage')||['','.asc','.sha256'].some(ext=>fs.existsSync(destination+ext)))throw Error('Choose unused AppImage destination')
  const head=header(source)
  if(head.subarray(signature,end).some(Boolean))throw Error('Already signed')
  fs.copyFileSync(source,destination,fs.constants.COPYFILE_EXCL)
  if(await hash(destination)!==expected)throw Error('Unexpected source digest')
  const dir=path.dirname(destination),digestFile=path.join(dir,'digest-'+randomBytes(12).toString('hex'))
  const detach=file=>privateGpg(['--local-user',uid,'--digest-algo','SHA256','--armor','--output','-','--detach-sign',path.resolve(file)])
  fs.writeFileSync(digestFile,expected,{flag:'wx'})
  let sig
  try{sig=detach(digestFile)}finally{fs.unlinkSync(digestFile)}
  const fd=fs.openSync(destination,'r+')
  try{
    const data=Buffer.concat([block(sig,key-signature),block(certificate(),end-key)])
    if(fs.writeSync(fd,data,0,data.length,signature)!==data.length)throw Error('Short write')
  }finally{fs.closeSync(fd)}
  fs.writeFileSync(destination+'.asc',detach(destination),{flag:'wx'})
  const result=await verify(destination)
  if(result.original!==expected)throw Error('Payload changed while signing')
  fs.writeFileSync(destination+'.sha256',result.sha256+'  '+path.basename(destination)+'\n',{flag:'wx'})
  return result
}
module.exports={sign,verify,header}
if(require.main===module){
  const [action,...args]=process.argv.slice(2)
  ;(async()=>{
    if(action==='init'&&!args.length)return initialize()
    if(action==='verify'&&args.length===1)return console.log(await verify(args[0]))
    if(action==='sign'&&args.length===3)return console.log(await sign(...args))
    throw Error('Expected init, verify FILE, or sign SOURCE DESTINATION REVIEWED_SHA256')
  })().catch(e=>{console.error(e.message);process.exitCode=1})
}
