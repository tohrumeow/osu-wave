// JDK 17 + standalone Android SDK 35. No Gradle download or signing credentials required.
const {execFileSync}=require('node:child_process')
const fs=require('node:fs'),path=require('node:path')
process.chdir(__dirname)
const sdk=process.env.ANDROID_HOME || process.env.ANDROID_SDK_ROOT
const tools=process.env.WAVE_BUILD_TOOLS || path.resolve(sdk,'build-tools/35.0.0')
const platform=process.env.WAVE_ANDROID_JAR || path.resolve(sdk,'platforms/android-35/android.jar')
const run=(bin,...args)=>execFileSync(bin,args,{stdio:'inherit',windowsHide:true})
const tool=name=>path.join(tools,name+(process.platform==='win32'?'.exe':''))
const jar=name=>path.join(tools,'lib',name+'.jar')
const files=fs.readdirSync('src').filter(x=>x.endsWith('.java')).map(x=>'src/'+x)
const smoke=process.argv.includes('--smoke')
const release=process.argv.includes('--release')
if(release&&smoke)throw Error('Release builds must not contain test instrumentation')
const devices=smoke && process.argv.includes('--room-devices')
const localRelay=devices&&!process.argv.includes('--live-room')
const roomEndpoint=localRelay?'ws://127.0.0.1:37821/api/room':'wss://rooms.osuwave.app/api/room'
const from43=smoke && process.argv.includes('--from-43')
fs.mkdirSync('out',{recursive:true})
const zxing='libs/zxing-core-3.5.3.jar'
if(require('node:crypto').createHash('sha256').update(fs.readFileSync(zxing)).digest('hex')!=='8d8064c1636fdaef7189dd9055c7d59950a8940a12f2293956446ec3c109fd82')throw Error('Unexpected ZXing Core')
const tmp=fs.mkdtempSync('out/build-')
const key=path.resolve('out/preview.keystore')
try {
  if(release&&!fs.existsSync(key))throw Error('Restore the original Android signing key to keep installed copies updatable')
  const assets=tmp+'/assets'
  fs.mkdirSync(assets)
  require('./wrapped.cjs')(assets)
  fs.copyFileSync('libs/ZXING-LICENSE.txt',assets+'/ZXING-LICENSE.txt')
  fs.copyFileSync('res/raw/manrope.ttf',assets+'/manrope.ttf')
  fs.copyFileSync('../../src/gallery.json',assets+'/gallery.json')
  fs.copyFileSync('../RoomFriends.html',assets+'/RoomFriends.html')
  fs.copyFileSync('../Community.html',assets+'/Community.html')
  fs.copyFileSync('../../docs/site/manifest.js',assets+'/manifest.js')
  fs.copyFileSync('../markers.json',assets+'/markers.json')
  fs.copyFileSync('../../docs/library.png',assets+'/connect-pc.png')
  fs.copyFileSync('../../docs/site/v221/phone-player.png',assets+'/connect-mobile.png')
  fs.copyFileSync('../../src/assets/seek-stickers.png',assets+'/seek-stickers.png')
  // aapt2 on Windows can leave literal backslashes in nested asset names.
  // jar normalizes paths on both hosts. Keep the directory out of -A.
  const markerRoot = '../../src/assets/markers'
  const ids = JSON.parse(fs.readFileSync('../markers.json','utf8')).flatMap(group=>group.items.map(item=>item.id))
  if(ids.length !== new Set(ids).size || !ids.includes('line')) throw Error('Invalid marker catalog')
  for(const id of ids.slice(7)) for(const prefix of ['', 'thumb/']){
    if(!/^[a-z0-9-]+$/.test(id) || !fs.existsSync(markerRoot+'/'+prefix+id+'.png')) throw Error('Missing marker '+id)
  }
  fs.mkdirSync(tmp+'/packs/assets',{recursive:true})
  fs.cpSync(markerRoot,tmp+'/packs/assets/markers',{recursive:true})
  fs.cpSync('../profile-icons',tmp+'/packs/assets/profile-icons',{recursive:true})
  for(let n=0;n<4;n++)fs.copyFileSync('../room-hit'+n+'.wav',assets+'/room-hit'+n+'.wav')
  for(const name of ['connect-peer.html','connect-peer.js'])fs.copyFileSync('../../src/'+name,assets+'/'+name)
  const scripts=['room.js','room-link.js','room-relay.js','room-client.js']
  for(const name of scripts)fs.copyFileSync(name==='room-client.js'?name:'../../src/'+name,assets+'/'+name)
  // Android 8/9 images may still have pre-80 WebView. Keep desktop sources intact.
  for(const name of ['room-link.js','connect-peer.js']){
    const file=assets+'/'+name
    const code=fs.readFileSync(file,'utf8')
      // Native library lookups finish on the next bridge tick.
      .replace("send({type:'queueResult',result})","Promise.resolve(result).then(result=>{if(!closed&&status==='live')send({type:'queueResult',result})})")
      .replace('onQueueResult?.(msg.result)','onQueueResult && onQueueResult(msg.result)')
      .replace(/\b(active|negotiating|relay)\?\.(close|destroy)\(\)/g,'$1 && $1.$2()')
      .replace(/\b(msg|req)\?\.(type|id)/g,'($1 && $1.$2)')
    if(code.includes('?.')||code.includes('??'))throw Error('Unsupported Android WebView syntax in '+name)
    fs.writeFileSync(file,code)
  }
  if(devices){
    const relay=assets+'/room-relay.js'
    fs.writeFileSync(relay,fs.readFileSync(relay,'utf8').replace(/wss:\/\/(?:connect|rooms)\.osuwave\.app\/api\/room/g,roomEndpoint))
  }else if(smoke){
    fs.copyFileSync('../../src/assets/owc/2025.jpg',assets+'/art.jpg')
    for(let i=0;i<6;i++)fs.copyFileSync('../../src/assets/owc/'+(2025-i)+'.jpg',assets+'/art'+i+'.jpg')
    fs.copyFileSync('test/loopback.js',assets+'/loopback.js')
    scripts.push('loopback.js')
  }
  fs.writeFileSync(assets+'/room.html',`<!doctype html><meta charset="utf-8">
    <meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src file:; connect-src ${roomEndpoint}; base-uri 'none'; form-action 'none'">
    `+scripts.map(name=>'<script src="'+name+'"></script>').join(''))
  run(tool('aapt2'),'compile','--dir','res','-o',tmp+'/res.zip')
  let manifest='AndroidManifest.xml'
  if(smoke){
    files.push(devices?'test/RoomDevices.java':'test/Device.java')
    let xml=fs.readFileSync(manifest,'utf8').replace('</manifest>',
      '<instrumentation android:name=".Device" android:targetPackage="com.tohrumeow.osuwave.preview"/></manifest>')
    // The upgrade fixture uses the previous version metadata and the same storage schema.
    if(from43)xml=xml.replace(/android:versionCode="\d+"/,'android:versionCode="43"')
      .replace(/android:versionName="[^"]+"/,'android:versionName="2.0"')
    if(devices)xml=xml.replace('android:name=".Device"','android:name=".RoomDevices"')
    if(localRelay)xml=xml.replace('android:usesCleartextTraffic="false"','android:usesCleartextTraffic="true"')
    manifest=tmp+'/AndroidManifest.xml'
    fs.writeFileSync(manifest,xml)
  }
  const appId='com.tohrumeow.osuwave.preview'
  run(tool('aapt2'),'link','--manifest',manifest,'-I',platform,'-A',assets,'--java',tmp,'-o',tmp+'/app.apk',tmp+'/res.zip')
  run('javac','--release','8','-encoding','UTF-8','-classpath',platform+path.delimiter+zxing,'-d',tmp+'/classes',...files,tmp+'/com/tohrumeow/osuwave/preview/R.java')
  run('javac','--release','8','-encoding','UTF-8','-classpath',tmp+'/classes','-d',tmp+'/test','test/MapsTest.java')
  run('java','-ea','-cp',tmp+'/classes'+path.delimiter+tmp+'/test','com.tohrumeow.osuwave.preview.MapsTest')
  run('jar','cf',tmp+'/classes.jar','-C',tmp+'/classes','.')
  run('java','-cp',jar('d8'),'com.android.tools.r8.D8','--min-api','26','--release','--lib',platform,'--output',tmp,tmp+'/classes.jar',zxing)
  run('jar','uf',tmp+'/app.apk','-C',tmp,'classes.dex','-C',tmp+'/packs','assets/markers','-C',tmp+'/packs','assets/profile-icons')
  const resources=new Set(execFileSync('jar',['tf',tmp+'/app.apk'],{encoding:'utf8',windowsHide:true}).split(/\r?\n/))
  for(const [root,dir] of [['../profile-icons','profile-icons'],[markerRoot,'markers'],[markerRoot+'/thumb','markers/thumb']]){
    for(const name of fs.readdirSync(root).filter(n=>n.endsWith('.png'))){
      if(!resources.has('assets/'+dir+'/'+name))throw Error('Missing native image '+dir+'/'+name)
    }
  }
  require(path.resolve('vorbis.cjs'))(tmp,run,sdk)
  run(tool('zipalign'),'-f','4',tmp+'/app.apk',tmp+'/aligned.apk')
  if(!fs.existsSync(key))run('keytool','-genkeypair','-keystore',key,'-storepass','android','-keypass','android','-alias','preview','-keyalg','RSA','-validity','3650','-dname','CN=Local Preview')
  const apk=devices?(localRelay?'out/devices.apk':'out/devices-live.apk'):
    from43?'out/from-43.apk':smoke?'out/smoke.apk':release?'out/osu-wave.apk':'out/osu-wave-preview.apk'
  run('java','-jar',jar('apksigner'),'sign','--ks',key,'--ks-pass','pass:android','--out',apk,tmp+'/aligned.apk')
  run('java','-jar',jar('apksigner'),'verify','--verbose',apk)
  const badging=execFileSync(tool('aapt2'),['dump','badging',apk],{encoding:'utf8',windowsHide:true})
  process.stdout.write(badging)
  if(!smoke){
    const match=badging.match(/^package: name='com\.tohrumeow\.osuwave\.preview' versionCode='(\d+)' versionName='([0-9.]+(?:-preview\d+)?)'/)
    if(!match || !badging.startsWith("package: name='"+appId+"' ") || badging.includes('instrumentation:') || release&&match[2]!==require('../../package.json').version)throw Error('Unexpected APK metadata')
    const output='out/osu-wave-android-v'+match[2]+'-'+match[1]+'.apk'
    fs.copyFileSync(apk,output)
    console.log('Verified APK: '+output)
  }
} finally {
  fs.rmSync(tmp,{recursive:true,force:true})
}
