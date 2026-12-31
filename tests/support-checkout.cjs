// Run with electron tests/support-checkout.cjs. All upstreams are isolated fixtures.
const {app,BrowserWindow}=require('electron')
const assert=require('node:assert/strict')
const fs=require('node:fs'),path=require('node:path')
const http=require('node:http')
const {once}=require('node:events')
const support=require('../gateway/support.cjs')
const {coins}=require('../gateway/bybit.cjs')
app.disableHardwareAcceleration()
app.setPath('userData',fs.mkdtempSync(path.join(app.getPath('temp'),'wave-checkout-')))
const env={WAVE_LIBRARY_SECRET:'s'.repeat(44),WAVE_SUPABASE_URL:'https://abcde12345.supabase.co',
  WAVE_SUPABASE_SECRET:'sb_secret_fixture',WAVE_BYBIT_KEY:'test',WAVE_BYBIT_SECRET:'fixture'}
const user={id:42,username:'Test',session:support.issue(env,42,Date.now(),'Test')}
let rows=[],posts=0,mode='',calls=[],handler
async function request(url,options){
  const u=new URL(url)
  if(u.host==='api.bybit.com'){
    const coin=u.searchParams.get('coin'),chain=coins[coin]?.[0]
    const result={
      '/v5/user/query-api':{readOnly:1},
      '/v5/asset/deposit/query-record':{rows:[]},
      '/v5/asset/coin/query-info':{rows:[{coin,chains:[{chain,chainDeposit:'1',depositMin:'0.000001',minAccuracy:'8'}]}]},
      '/v5/asset/deposit/query-address':{coin,chains:[{chain,addressDeposit:coins[coin]?.[2]}]},
      '/v5/market/tickers':{list:[{symbol:u.searchParams.get('symbol'),lastPrice:'1000'}]}
    }[u.pathname]
    return Response.json({retCode:0,result})
  }
  assert.equal(u.origin,env.WAVE_SUPABASE_URL)
  if(!u.pathname.endsWith('/wave_support'))return Response.json([])
  if(options.method==='POST'){
    const row={...JSON.parse(options.body),created_at:new Date().toISOString()}
    rows.unshift(row)
    return Response.json([row])
  }
  const filter=u.searchParams.get('currency')
  return Response.json(rows.filter(x=>!filter||filter.includes(x.currency)))
}
function stub(){
  sessionStorage.setItem('wave-support',document.documentElement.dataset.fixture)
  window.byId=id=>document.getElementById(id)
  window.words=()=>JSON.parse(byId('supportStrings').textContent)
  Object.defineProperty(navigator,'clipboard',{value:{writeText:async value=>{window.copied=value}}})
  const localFetch=window.fetch
  window.fetch=(url,options)=>{
    if(!['https://osu-wave-connect.vercel.app/api/support','https://connect.osuwave.app/api/support'].includes(url)||
      options.credentials!=='omit'||options.redirect!=='error')throw Error('unexpected destination')
    return localFetch('/fixture/'+new URL(url).hostname,options)
  }
}
async function run(){
  const root=path.join(__dirname,'../docs')
  const server=http.createServer(async(req,res)=>{
    const route=req.url.split('?')[0]
    if(route.startsWith('/fixture/')){
      const direct=route.endsWith('.vercel.app')
      calls.push([direct,req.method])
      if(req.method==='POST')posts++
      if(mode==='blocked'||(mode==='fallback'&&direct)){
        res.writeHead(403,{'Content-Type':'text/html'});return res.end('checkpoint')
      }
      if(mode==='expired'){res.writeHead(401);return res.end('{}')}
      if(mode==='limited'){res.writeHead(429);return res.end()}
      if(mode==='unavailable'&&req.method==='POST'){res.writeHead(503);return res.end('{}')}
      if(mode==='lost'&&req.method==='POST'){
        const end=res.end.bind(res)
        res.end=()=>end('incomplete')
      }
      return handler(req,res)
    }
    if(/^\/(ru\/|ja\/)?support\/$/.test(route)){
      let html=fs.readFileSync(path.join(root,route,'index.html'),'utf8')
      const lang=route.split('/')[1]==='support'?'en':route.split('/')[1]
      const rendered=require('../scripts/site-support.cjs').page(lang,()=>'', '#','#','+70000000000')
      const main=/<main class="giving wrap"[\s\S]*?<\/main>/
      html=html.replace(main,()=>rendered.match(main)[0])
      res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'})
      return res.end(html.replace('<head>',"<head><script>document.documentElement.dataset.fixture="+
        JSON.stringify(JSON.stringify(user))+";("+stub+")()</script>"))
    }
    if(/^\/site\/[\w.-]+$/.test(route)&&fs.existsSync(root+route)){
      const type={'.css':'text/css','.js':'text/javascript','.json':'application/json'}[path.extname(route)]
      res.writeHead(200,{'Content-Type':type||'application/octet-stream'})
      return res.end(fs.readFileSync(root+route))
    }
    res.writeHead(404);res.end()
  }).listen(0,'127.0.0.1')
  await once(server,'listening')
  const base='http://127.0.0.1:'+server.address().port+'/'
  const win=new BrowserWindow({show:false,useContentSize:true,webPreferences:{sandbox:true,backgroundThrottling:false}})
  const wc=win.webContents,js=code=>wc.executeJavaScript(code)
  wc.session.webRequest.onBeforeRequest((req,next)=>next({cancel:!req.url.startsWith(base)&&!req.url.startsWith('data:')}))
  async function until(code){
    for(let i=0;i<120;i++){
      if(await js(code))return
      await new Promise(resolve=>setTimeout(resolve,25))
    }
    throw Error(mode+' timeout '+code)
  }
  async function open(state='',lang='ru/',width=390){
    rows=[];posts=0;calls=[];mode=state
    handler=support.create({env,request})
    win.setContentSize(width,820)
    await win.loadURL(base+lang+'support/')
    await until("!byId('check').disabled&&!!byId('who').textContent||byId('notice').textContent===words().againLogin")
    assert.ok(calls[0]?.[0])
  }
  const submit="byId('rub').click();byId('go').click();byId('gift').requestSubmit();true"
  for(const [state,lang,w] of [['','ru/',320],['fallback','',390],['lost','ja/',1360]]){
    await open(state,lang,w)
    await js(submit)
    await until("!byId('receipt').hidden")
    assert.equal(posts,1)
    assert.equal(rows.length,1)
    assert.equal(rows[0].cents,15000)
    assert.equal(rows[0].currency,'RUB')
    assert.equal(calls.find(x=>x[1]==='POST')[0],state!=='fallback')
    if(state==='lost')assert.equal(calls.at(-1)[1],'GET')
    assert.ok(await js("!byId('rubChoice').hidden&&byId('pay').href.startsWith('https://t.tb.ru/')"))
    assert.ok(await js("['rubChoice','fundraiser','rubAlerts','pay'].every(id=>byId(id).offsetWidth>0&&byId(id).scrollWidth<=byId(id).clientWidth+1)"))
    assert.ok(await js("byId('rubPhone').click();byId('memberTransfer').hidden&&!byId('memberPhone').textContent&&byId('continueSbp').offsetWidth>0&&byId('pay').hidden"))
    await js("byId('copy').click();true")
    assert.equal(await js('window.copied'),rows[0].code)
    assert.ok(await js("byId('continueSbp').click();byId('memberTransfer').innerText.includes('Т‑Банк')&&byId('memberPhone').offsetWidth>0&&byId('continueSbp').hidden"))
    await js("byId('copyMemberPhone').click();true")
    await until("window.copied==='+70000000000'")
    assert.equal(await js("byId('copy').querySelector('code').textContent"),rows[0].code)
    await js("byId('rubAlerts').click();byId('copy').click();true")
    assert.equal(await js("byId('pay').href"),'https://www.donationalerts.com/r/tohru1221')
    assert.equal(await js('window.copied'),rows[0].code)
    await js("byId('check').click()")
    await until("!byId('check').disabled")
    assert.equal(await js("byId('rubAlerts').getAttribute('aria-pressed')"),'true')
    assert.ok(await js("byId('fundraiser').click();byId('pay').href.startsWith('https://t.tb.ru/')"))
    assert.ok(await js("byId('anon').click();!byId('anonymous').hidden&&byId('account').hidden&&!byId('anonymous').innerText.includes('WAVE-')"))
    assert.equal(posts,1)
  }
  for(const w of [320,390,1360]){
    await open('','ru/',w)
    await js(submit)
    await until("!byId('receipt').hidden")
    assert.ok(await js("byId('memberTransfer').hidden&&byId('fundraiser').getAttribute('aria-pressed')==='true'"))
    await js("byId('rubPhone').click();byId('continueSbp').click();byId('copyMemberPhone').click()")
    await until("window.copied==='+70000000000'&&byId('memberPhoneStatus').textContent.includes('скопирован')")
    assert.ok(await js("byId('memberTransfer').offsetWidth>0&&byId('pay').hidden&&!byId('pay').hasAttribute('href')&&byId('thank').hidden&&byId('instruction').textContent===words().phoneManual"))
    assert.ok(await js("['rubChoice','rubPhone','memberTransfer','copyMemberPhone','copy'].every(id=>byId(id).offsetWidth>0&&byId(id).scrollWidth<=byId(id).clientWidth+1)"))
    await js("byId('copy').click();byId('check').click()")
    await until("!byId('check').disabled")
    assert.equal(await js("window.copied"),rows[0].code)
    assert.ok(await js("byId('rubPhone').getAttribute('aria-pressed')==='true'&&byId('thank').hidden"))
    await js("navigator.clipboard.writeText=async()=>{throw Error('denied')};byId('copyMemberPhone').click()")
    await until("getSelection().toString()===byId('memberPhone').textContent&&byId('memberPhoneStatus').textContent.includes('вручную')")
    assert.ok(await js("byId('rubAlerts').click();byId('memberTransfer').hidden&&!byId('pay').hidden&&byId('pay').hostname==='www.donationalerts.com'"))
    assert.ok(await js("byId('rubPhone').click();byId('anon').click();!byId('memberPhone').offsetWidth&&byId('guestPhone').offsetWidth>0&&!byId('anonymous').innerText.includes('WAVE-')"))
    await js("byId('named').click()")
    await until("!byId('check').disabled")
    assert.ok(await js("byId('logout').click();byId('memberTransfer').hidden&&!byId('memberPhone').textContent&&!byId('copy').querySelector('code').textContent"))
    assert.equal(posts,1)
  }
  console.log('PASS manual SBP, separate code and phone, denied clipboard, guest, switching, logout and no duplicate on 320/390/1360')
  for(const coin of Object.keys(coins)){
    await open()
    await js("byId('crypto').click();Array.from(document.querySelectorAll('.coins button')).find(b=>b.textContent==='"+coin+"').click();byId('quote').click();byId('quote').click()")
    await until("!byId('receipt').hidden&&!byId('account').hidden")
    assert.equal(posts,1)
    assert.equal(rows[0].currency,coin)
    assert.equal(rows[0].cents,150)
    assert.equal(await js("document.querySelector('#copy code').textContent"),coins[coin][2])
    assert.ok((await js("byId('total').textContent")).includes(rows[0].crypto_amount+' '+coin))
    assert.ok(await js("byId('rubChoice').hidden&&byId('pay').hidden&&!byId('pay').hasAttribute('href')"))
  }
  for(const [state,msg] of [['expired','againLogin'],['blocked','connectionError'],['limited','limit']]){
    await open(state)
    assert.ok(await js("byId('notice').textContent===words()."+msg))
    assert.equal(calls.length,state==='blocked'?2:1)
    assert.equal(posts,0)
    if(state==='expired')assert.ok(await js("byId('member').hidden"))
  }
  await open('unavailable')
  await js("byId('crypto').click();byId('quote').click()")
  await until("byId('quoteStatus').textContent===words().problem&&!byId('quote').disabled")
  assert.equal(posts,1)
  assert.ok(await js("byId('receipt').hidden&&!byId('pay').hasAttribute('href')"))
  console.log('PASS checkout: 3 locales, 320/390/1360, RUB, switching, copy, guest isolation, double submit, lost response, fallback, 4 crypto quotes, 401/403/429/503')
  win.destroy()
  server.close()
}
app.whenReady().then(run).then(()=>app.quit()).catch(e=>{console.error(e);app.exit(1)})
