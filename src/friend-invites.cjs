// Main process only. No OAuth code, key or full contact list crosses the
// renderer boundary. Lazy-loaded on the first explicit opt-in.
const {promisify}=require('node:util')
const crypto=require('node:crypto')
const {WebSocket}=require('ws')
const {authorizeFriends}=require('./oauth.cjs')
const {validCode,member}=require('./room.js')
const generate=promisify(crypto.generateKeyPair)
const pageSize=8

function endpoint(url){
  const u=new URL(url)
  if(u.username||u.password||u.search||u.hash||u.pathname!=='/api/friends'||
    !(u.protocol==='wss:'||u.protocol==='ws:'&&u.hostname==='127.0.0.1'))throw Error('endpoint')
  return u.href
}
function create({open,notify,authorize=authorizeFriends,url=process.env.OSUWAVE_FRIENDS_URL??'wss://rooms.osuwave.app/api/friends'}){
  let link,mode='idle',result='',pair
  function state(){
    return {state:link?.state||'off',owner:link?.owner,result,
      incoming:pair?.incoming?{key:pair.key,...member(pair.person),accepted:!!pair.accepted}:undefined,
      outgoing:pair&&!pair.incoming?pair.person.id:undefined}
  }
  const changed=()=>notify(state())
  function stop(reason=''){
    const old=link
    link=pair=null
    result=reason
    if(!old)return
    clearTimeout(old.timeout)
    old.abort.abort()
    clearTimeout(old.retry)
    old.socket?.terminate()
    changed()
  }
  function send(data){
    if(link?.socket?.readyState!==WebSocket.OPEN)return false
    link.socket.send(JSON.stringify(data))
    return true
  }
  function requestMode(value){
    const next=['idle','hosting','busy'].includes(value)?value:'busy'
    if(mode===next)return
    mode=next
    pair=null
    result=''
    if(link?.state==='ready')send({type:'mode',value:mode})
  }
  function roster(query='',page=0){
    if(link?.state!=='ready')return state()
    const term=typeof query==='string'?query.trim().toLowerCase().slice(0,32):''
    const rows=[...link.people.values()].filter(p=>!term||p.username.toLowerCase().includes(term))
    rows.sort((a,b)=>Number(b.available)-Number(a.available)||Number(b.online)-Number(a.online)||
      a.username.localeCompare(b.username))
    const offset=Math.min(Math.max(0,Number.isSafeInteger(page)?page:0),Math.max(0,Math.ceil(rows.length/pageSize)-1))
    return {...state(),page:offset,pages:Math.ceil(rows.length/pageSize),total:rows.length,
      rows:rows.slice(offset*pageSize,(offset+1)*pageSize)}
  }
  async function receive(s,m){
    if(s!==link)return
    if(m.type==='error')return stop(['denied','duplicate','account'].includes(m.error)?m.error:'unavailable')
    if(s.state==='opening'&&m.type==='hello'&&typeof m.id==='string'&&/^[1-9]\d{0,9}$/.test(m.id)){
      s.state='authorizing'
      changed()
      const {code,verifier}=await authorize(m.id,open,s.abort.signal)
      if(s!==link)return
      s.state='loading'
      changed()
      return send({type:'auth',code,verifier,owner:s.owner,mode})
    }
    if(s.state==='loading'&&m.type==='ready'){
      if(m.id!==s.owner||!Array.isArray(m.friends)||m.friends.length>2000)return stop('account')
      clearTimeout(s.timeout)
      for(const row of m.friends){
        const person=member(row)
        if(person&&person.id!==s.owner)s.people.set(person.id,{...person,online:row.online===true,available:row.available===true})
      }
      s.state='ready'
      send({type:'mode',value:mode})
      return changed()
    }
    if(s.state!=='ready')return
    const person=s.people.get(m.id)
    if(m.type==='presence'&&person){
      if(person.available===(m.available===true))return
      person.available=m.available===true
      return changed()
    }
    if(m.type==='failed'){
      pair=null
      result=m.result==='limit'?'limit':'unavailable'
      return changed()
    }
    if(typeof m.key!=='string'||!/^[a-f0-9-]{36}$/.test(m.key))return
    if(m.type==='offer'){
      if(!person||mode!=='idle'||pair)return send({type:'decline',key:m.key})
      pair={key:m.key,person,incoming:true}
      result=''
      return changed()
    }
    if(m.type==='sent'){
      if(!pair||pair.incoming||pair.person!==person||mode!=='hosting')return send({type:'cancel',key:m.key})
      pair.key=m.key
      return changed()
    }
    if(!pair||pair.key!==m.key)return
    if(m.type==='end'){
      result=pair.incoming?'':(['expired','declined','accepted'].includes(m.result)?m.result:'closed')
      pair=null
      return changed()
    }
    // Only the invited desktop generates a one-time decryption key, and
    // only after acceptance. Bind the envelope to both users and this offer.
    if(m.type==='accept'&&!pair.incoming&&mode==='hosting'&&pair.code){
      const key=crypto.createPublicKey({key:Buffer.from(m.pub,'base64'),type:'spki',format:'der'})
      if(key.asymmetricKeyType!=='rsa'||key.asymmetricKeyDetails.modulusLength!==2048)throw Error('key')
      const body=JSON.stringify([m.key,s.owner,pair.person.id,pair.code])
      const box=crypto.publicEncrypt({key,oaepHash:'sha256'},Buffer.from(body))
      pair.code=null
      send({type:'deliver',key:m.key,box:box.toString('base64')})
    }
    if(m.type==='deliver'&&pair.incoming&&pair.privateKey&&mode==='idle'){
      const raw=crypto.privateDecrypt({key:pair.privateKey,oaepHash:'sha256'},Buffer.from(m.box,'base64'))
      const [key,from,to,code]=JSON.parse(raw.toString())
      if(key!==m.key||from!==pair.person.id||to!==s.owner||!validCode(code))throw Error('envelope')
      pair=null
      notify({...state(),join:code,from,key})
    }
  }
  function connect(owner){
    if(link)return
    if(!url)return stop('unconfigured')
    result=''
    const target=endpoint(url)
    const s=link={owner,people:new Map(),abort:new AbortController(),state:'opening'}
    s.timeout=setTimeout(()=>{if(link===s)stop('expired')},300000)
    // Only the first handshake may be retried. Never repeat consent or replay an OAuth code.
    function dial(retried){
      if(link!==s)return
      let socket
      try{socket=s.socket=new WebSocket(target,{perMessageDeflate:false,handshakeTimeout:8000,maxPayload:512*1024})}
      catch{return stop('unavailable')}
      const current=()=>link===s&&socket===s.socket
      socket.on('message',raw=>{
        if(!current())return
        let m
        try{m=JSON.parse(raw.toString())}catch{return stop('unavailable')}
        receive(s,m).catch(e=>{
          if(current())stop(['denied','port','browser'].includes(e.message)?e.message:'unavailable')
        })
      })
      socket.on('error',err=>{
        if(!current())return
        const network=['ENOTFOUND','EAI_AGAIN','ECONNRESET','ETIMEDOUT'].includes(err.code)||
          err.message==='Opening handshake has timed out'
        if(retried||s.state!=='opening'||!network)return stop('unavailable')
        s.socket=null
        socket.terminate()
        s.retry=setTimeout(dial,700,true)
      })
      socket.on('close',code=>{if(current())stop(code===4001?'expired':'unavailable')})
    }
    dial(false)
  }
  async function handle(owner,action,value){
    if(!Number.isSafeInteger(owner)||owner<1||link&&link.owner!==owner){
      stop('account')
      return state()
    }
    if(action==='off')stop()
    if(action==='mode')requestMode(value)
    if(action==='connect'){
      requestMode(value)
      try{connect(owner)}catch{stop('unavailable')}
    }
    if(action==='list')return roster(value?.query,value?.page)
    if(link?.state!=='ready')return state()
    if(action==='offer'&&mode==='hosting'&&!pair&&validCode(value?.code)){
      const person=link.people.get(value.id)
      if(!person?.available)return {...state(),result:'unavailable'}
      pair={person,code:value.code}
      result=''
      send({type:'offer',id:person.id})
    }else if(action==='cancel'&&pair&&!pair.incoming){
      if(pair.key)send({type:'cancel',key:pair.key})
      pair=null
    }else if(action==='decline'&&pair?.incoming&&pair.key===value){
      send({type:'decline',key:pair.key})
      pair=null
    }else if(action==='accept'&&pair?.incoming&&pair.key===value&&!pair.accepted&&mode==='idle'){
      const current=pair
      current.accepted=true
      changed()
      try{
        const {publicKey,privateKey}=await generate('rsa',{modulusLength:2048})
        if(current!==pair)return state()
        pair.privateKey=privateKey
        send({type:'accept',key:value,pub:publicKey.export({type:'spki',format:'der'}).toString('base64')})
      }catch{if(current===pair)stop('unavailable')}
    }
    return state()
  }
  return {handle,stop,state}
}
module.exports={create,endpoint}
