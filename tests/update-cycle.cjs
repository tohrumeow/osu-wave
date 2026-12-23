// Run only in a disposable Actions checkout. Builds use a disposable publisher.
const fs=require('node:fs')
const path=require('node:path')
const {spawn,execFileSync}=require('node:child_process')
const crypto=require('node:crypto')
const assert=require('node:assert/strict')
const {setTimeout:wait}=require('node:timers/promises')
const {digest}=require('../src/updates.cjs')
const win=process.platform==='win32'
const name=win?'osu-wave.exe':'osu-wave-linux-x64.AppImage'
const asset=i=>path.resolve('dist/candidate-'+i,name)

// Inject a transport fixture into test packages only. Drive the real renderer IPC.
function probe(){
  const {app}=require('electron')
  const fs=require('node:fs'),path=require('node:path')
  const root=process.env.CYCLE_DIR
  const mark=x=>fs.appendFileSync(path.join(root,'events'),x+'\n')
  const version=require('../package.json').version
  const old=version==='3.0.0'
  const first=old&&!fs.existsSync(path.join(root,'events'))
  const release=JSON.parse(fs.readFileSync(path.join(root,'release.json')))
  app.setPath('userData',root)
  mark('start '+version)
  if(!old&&process.env.CYCLE_FAIL==='1')process.exit(42)
  const fetchOriginal=globalThis.fetch
  globalThis.fetch=async(url,opts)=>{
    const address=String(url)
    if(address==='https://api.github.com/repos/tohrumeow/osu-wave/releases/latest')return Response.json(release)
    const file=release.assets.find(a=>a.browser_download_url===address)
    if(!file)return fetchOriginal(url,opts)
    mark('request '+file.name)
    if(file.name.endsWith('.sig')&&!fs.existsSync(path.join(root,'valid')))return new Response(Buffer.alloc(64))
    return new Response(require('node:stream').Readable.toWeb(fs.createReadStream(path.join(root,file.name))))
  }
  app.once('browser-window-created',(_,window)=>{
    window.webContents.once('did-finish-load',async()=>{
      try{
        mark('ui '+version)
        if(!first){
          setTimeout(()=>app.quit(),15000)
          return
        }
        const invoke=js=>window.webContents.executeJavaScript(js)
        const offer=await invoke("player.updates('check')")
        if(!offer.installable)throw Error(JSON.stringify(offer))
        const install="player.updates('install',"+JSON.stringify(offer.revision)+")"
        if(await invoke(install)!=='failed')throw Error('bad signature accepted')
        mark('rejected')
        fs.writeFileSync(path.join(root,'valid'),'ok')
        const result=await invoke(install)
        if(result!=='restart')throw Error('install '+result)
      }catch(e){mark('error '+e);app.exit(1)}
    })
  })
}
async function run(){
  assert.equal(process.env.GITHUB_ACTIONS,'true')
  assert.equal(process.env.GITHUB_WORKFLOW,'Desktop update cycle')
  const pair=crypto.generateKeyPairSync('ed25519')
  fs.writeFileSync('src/update-key.pem',pair.publicKey.export({format:'pem',type:'spki'}))
  const main='src/main.cjs'
  fs.writeFileSync(main,'('+probe.toString()+')();\n'+fs.readFileSync(main,'utf8'))
  const meta=require('../package.json')
  delete meta.preview
  for(const i of [1,2]){
    meta.version=i===1?'3.0.0':'3.1.0'
    fs.writeFileSync('package.json',JSON.stringify(meta))
    for(const script of ['pack','candidate'])
      execFileSync(process.execPath,['scripts/'+script+'.cjs','--build-'+i],{stdio:'inherit',windowsHide:true})
  }
  await require('../scripts/update-signing.cjs').signFile(asset(2),meta,pair.privateKey)
  const previous=await digest(asset(1)),next=await digest(asset(2))
  assert.notEqual(previous,next)
  const release={tag_name:'v3.1',assets:[]}
  for(const suffix of ['','.sig']){
    const file=asset(2)+suffix
    release.assets.push({name:name+suffix,state:'uploaded',size:fs.statSync(file).size,digest:await digest(file),
      browser_download_url:'https://github.com/tohrumeow/osu-wave/releases/download/v3.1/'+name+suffix})
  }
  for(const fail of [false,true]){
    const root=fs.mkdtempSync(path.join(process.env.RUNNER_TEMP,'cycle-'))
    const file=path.join(root,win?'player.exe':'player.AppImage')
    fs.copyFileSync(asset(1),file)
    for(const suffix of ['','.sig'])fs.copyFileSync(asset(2)+suffix,path.join(root,name+suffix))
    fs.writeFileSync(path.join(root,'release.json'),JSON.stringify(release))
    const child=spawn(file,[],{env:{...process.env,CYCLE_DIR:root,CYCLE_FAIL:fail?'1':'0',APPIMAGE_EXTRACT_AND_RUN:'1'},windowsHide:true,stdio:'inherit'})
    child.on('exit',code=>console.log('First launcher exited',code))
    let events='',swapped=false
    const end=Date.now()+240000
    while(Date.now()<end){
      await wait(500)
      if(!fs.existsSync(path.join(root,'events')))continue
      const log=fs.readFileSync(path.join(root,'events'),'utf8')
      if(log!==events){console.log(log.slice(events.length));events=log}
      assert(!log.includes('error '),log)
      if(!log.includes('start 3.1.0'))continue
      if(!swapped){assert.equal(await digest(file),next);swapped=true}
      if(fs.readdirSync(root).some(n=>n.startsWith('.osuwave-update-')))continue
      if(fail&&log.split('ui 3.0.0').length!==3)continue
      break
    }
    assert(swapped&&events.includes('rejected')&&events.includes('ui 3.0.0'))
    assert.equal(events.split('request '+name+'\n').length,2)
    assert.equal(events.split('request '+name+'.sig\n').length,3)
    assert.equal(fs.readdirSync(root).some(n=>n.startsWith('.osuwave-update-')),false)
    if(fail)assert.equal(events.split('ui 3.0.0').length,3)
    else assert(events.includes('ui 3.1.0'))
    assert.equal(await digest(file),fail?previous:next)
    console.log(fail?'PASS rollback and original UI':'PASS install and startup receipt',await digest(file))
  }
}
run().catch(e=>{console.error(e);process.exit(1)})
