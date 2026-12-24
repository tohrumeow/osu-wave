// Run with Electron after packaging. Use only a temporary profile and synthetic beatmaps.
const {app}=require('electron')
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict')
const {execFileSync}=require('node:child_process')
const wait=ms=>new Promise(r=>setTimeout(r,ms))
const root=fs.mkdtempSync(path.resolve('dist/widget-run-'))
const packed=path.resolve('dist/osu-wave/resources/app')
app.setPath('userData',root)
app.commandLine.appendSwitch('mute-audio')
for(let i=1;i<=3;i++){
  const folder=path.join(root,'Songs',String(i))
  fs.mkdirSync(folder,{recursive:true})
  const wave=Buffer.alloc(480044)
  wave.write('RIFF');wave.writeUInt32LE(wave.length-8,4);wave.write('WAVEfmt ',8)
  wave.writeUInt32LE(16,16);wave.writeUInt16LE(1,20);wave.writeUInt16LE(1,22)
  wave.writeUInt32LE(8000,24);wave.writeUInt32LE(16000,28);wave.writeUInt16LE(2,32);wave.writeUInt16LE(16,34)
  wave.write('data',36);wave.writeUInt32LE(wave.length-44,40)
  fs.writeFileSync(path.join(folder,'audio.wav'),wave)
  fs.copyFileSync('dist/wave.png',path.join(folder,'bg.png'))
  fs.writeFileSync(path.join(folder,'map.osu'),['osu file format v14','[General]','AudioFilename: audio.wav','Mode: 0',
      '[Metadata]','Title:Track '+i,'Artist:Artist '+i,'Creator:Cycle','Version:Test',
      'BeatmapID:'+(8100+i),'BeatmapSetID:'+(7100+i),'[Events]','0,0,"bg.png",0,0','[TimingPoints]','0,500,4,2,0,100,1,0',''].join('\n'))
}
fs.writeFileSync(path.join(root,'folders.json'),JSON.stringify([path.join(root,'Songs')]))
async function until(test,label){
  for(let i=0;i<100;i++){if(await test())return;await wait(100)}
  throw Error('Timeout '+label)
}
const hashes=[1,2,3].map(i=>require('crypto').createHash('md5').update(fs.readFileSync(path.join(root,'Songs',String(i),'map.osu'))).digest('hex'))
fs.writeFileSync(path.join(root,'osu!.db'),Buffer.concat(hashes.flatMap(hash=>[Buffer.from([11,32]),Buffer.from(hash),Buffer.from([11,7]),Buffer.from('map.osu')])))
const os=require('os'),net=require('net')
let offline=true;os.networkInterfaces=()=>offline?{}:({test:[{family:'IPv4',internal:false,address:'192.168.10.24',netmask:'255.255.255.0'}]})
const listen=net.Server.prototype.listen
net.Server.prototype.listen=function(...a){if(a[1]==='192.168.10.24')a[1]='127.0.0.1';return listen.apply(this,a)}
async function run(win){
 const js=s=>win.webContents.executeJavaScript(s,true)
 await until(()=>js("!busy&&all.length===3&&!$('phoneConnect').hidden"),'ready')
 await js("$('phoneConnect').click()")
 await until(()=>js("$('phoneDialog').open&&!$('phoneRetry').hidden"),'network retry')
 offline=false
 await js("$('phoneRetry').click()")
 await until(()=>js("!$('phoneStart').disabled&&$('phoneStart').offsetWidth>0"),'Connect')
 await js("$('phoneStart').click()")
 const check="!$('phoneQR').hidden&&$('phoneQR').offsetWidth>100&&$('phoneQR').width>100"
 await until(()=>js(check),'initial QR')
 await js("window.firstCode=$('phoneQR').toDataURL();$('phoneNew').click()")
 await until(()=>js(check+"&&window.firstCode!==$('phoneQR').toDataURL()"),'renew QR')
 await js("$('phoneDialog').close();player.connect('stop').then(()=>true)")
 console.log('PASS QR: network refresh, create, renew')
 await js("shelf.navigate('owc').then(()=>true)")
 for(const [mode,count] of Object.entries({osu:17,mania4K:13,mania7K:10,catch:15,taiko:16})){
   await js("document.querySelector('[data-cup="+mode+"]').click()")
   assert.equal(await js("document.querySelectorAll('.edition').length"),count)
   await until(()=>js("document.querySelector('.edition img').naturalWidth>0"),mode+' banner')
   if(mode==='mania4K')fs.writeFileSync('dist/cups.png',(await win.webContents.capturePage()).toPNG())
   await js("document.querySelector('.edition').click()")
   assert(await js("visible.length>0&&visible.every(t=>(t.pool.mode||'osu')==='"+mode+"'&&t.pool.year===2026)"))
   assert(await js("$('stage').options.length>2&&$('mod').options.length>2"))
   await js("$('mod').selectedIndex=1;$('mod').onchange()")
   assert(await js("visible.length>0&&visible.every(t=>t.pool.mod===$('mod').value)"))
   await js("$('stage').value=visible[0].pool.stage;$('stage').onchange()")
   assert(await js("visible.length>0&&visible.every(t=>t.pool.mod===$('mod').value&&t.pool.stage===$('stage').value)"))
   await js("$('back').click()")
   await until(()=>js("!!document.querySelector('[data-cup="+mode+"][aria-pressed=true]')"),'return')
   console.log('PASS',mode,count)
 }
}
app.once('browser-window-created',(_,win)=>{
 win.webContents.once('did-finish-load',()=>run(win).then(()=>app.exit(0),e=>{console.error(e);app.exit(1)}))
})
setTimeout(()=>app.exit(2),60000)
require(path.join(packed,'src/main.cjs'))
