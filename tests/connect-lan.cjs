// Run on a disposable LAN host with Java and ZXing, no account or saved pairing.
const {desktop,addresses}=require('../src/connect.cjs')
const {spawn,execFileSync}=require('node:child_process')
const {once}=require('node:events')
const assert=require('node:assert/strict')
const fs=require('node:fs'),path=require('node:path')
const dir=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'lan-'))
const jar='mobile/android/libs/zxing-core-3.5.3.jar'
const diagnostics=process.argv.includes('--diagnostics')
const lines=[]
if(diagnostics){
  process.env.OSUWAVE_CONNECT_DEBUG='1'
  const write=console.error
  console.error=(...args)=>{
    if(args[0]==='[Connect]')lines.push(args.join(' '))
    else write(...args)
  }
}
const linux=process.argv.includes('--linux-port')
const pc=desktop(()=>({tracks:[],collections:[]}),()=>{},undefined,undefined,undefined,linux?'linux':process.platform)
async function run(){
  execFileSync('javac',['--release','8','-d',dir,'-cp',jar,'mobile/android/src/ConnectLink.java',
    'mobile/android/src/ConnectQR.java','mobile/android/test/LanPairTest.java'])
  const host=addresses()[0]
  if(!host)throw Error('Missing LAN interface')
  if(linux){
    const busy=require('node:net').createServer()
    busy.listen(28471,host)
    await once(busy,'listening')
    try{
      const state=await pc.handle('start',{host,rate:96})
      assert.notEqual(state.port,28471)
      assert.equal(+state.link.split('/')[4],state.port)
      pc.stop()
    }finally{busy.close()}
    console.log('PASS occupied port fallback')
  }
  if(diagnostics){
    const {port}=await pc.handle('start',{host,rate:96})
    await new Promise(resolve=>setTimeout(resolve,15200))
    if(linux)assert.equal((await pc.handle('state')).lan.waiting,true)
    assert(lines.some(s=>s.endsWith('no incoming TCP connection after 15s')))
    // A client using the default trust store must reject our self-signed cert.
    const req=require('node:https').get({host,port,agent:false,timeout:5000})
    const [error]=await once(req,'error')
    assert.equal(error.code,'DEPTH_ZERO_SELF_SIGNED_CERT')
    await new Promise(resolve=>setTimeout(resolve,200))
    assert(lines.some(s=>s.endsWith('TLS handshake failed')))
    pc.stop()
  }
  for(const mode of ['qr','link']){
    const {link,qr,port}=await pc.handle('start',{host,rate:96})
    if(linux)assert.equal(port,28471)
    const side=(qr.length+8)*5,pixels=Buffer.alloc(side*side,255)
    qr.forEach((row,y)=>row.forEach((black,x)=>{
      if(black)for(let i=0;i<5;i++){
        const pos=((y+4)*5+i)*side+(x+4)*5
        pixels.fill(0,pos,pos+5)
      }
    }))
    const client=spawn('java',['-cp',dir+path.delimiter+jar,'com.tohrumeow.osuwave.preview.LanPairTest',mode],
      {stdio:['pipe','ignore','inherit'],timeout:20000})
    const exit=once(client,'exit')
    client.stdin.end(mode==='qr'?[link,side,pixels.toString('base64'),''].join('\n'):link+'\n')
    while(client.exitCode===null&&!client.signalCode){
      if((await pc.handle('state')).peer){await pc.handle('answer',{code:'317524'});break}
      await new Promise(resolve=>setTimeout(resolve,30))
    }
    let version
    for(let i=0;i<100&&!version&&client.exitCode===null;i++){
      await new Promise(resolve=>setTimeout(resolve,50))
      version=(await pc.handle('summary')).phoneVersion
    }
    assert.ok(version)
    const tracks=await pc.handle('phoneTracks',{version})
    assert.equal(tracks[0].title,'Tablet only')
    assert.equal(tracks[0].file,undefined)
    assert.equal(await pc.handle('phoneAudio',{version,id:1}),null)
    assert.deepEqual(await pc.handle('phoneCovers',{version,ids:[0]}),['/9j/AAAA'])
    const returned=await pc.handle('phoneAudio',{version,id:0})
    assert.equal(returned.length,512000)
    assert.ok(returned.every((b,i)=>b===(i&255)))
    await exit
    assert.deepEqual(await pc.handle('phoneTracks',{version}),[])
    console.log('PASS phone catalog, audio and access revocation')
    if((await exit)[0]!==0||!(await pc.handle('state')).connected)throw Error(mode+' failed')
    console.log('PASS',process.platform,mode,'TLS, consent and catalog')
    pc.stop()
  }
  if(diagnostics){
    for(const stage of ['pair accepted','catalog accepted'])
      assert.equal(lines.filter(s=>s.endsWith(stage)).length,2)
    assert(!lines.some(s=>s.includes(host)||/317524|osuwave:|\/pair\/|[a-f0-9]{32}/i.test(s)))
    console.log('PASS idle listener, TLS rejection, QR and link stages, redacted log')
  }
}
run().finally(()=>{pc.stop();fs.rmSync(dir,{recursive:true,force:true})})
