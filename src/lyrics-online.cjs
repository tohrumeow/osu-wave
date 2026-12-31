// Read-only lyrics lookup. Use only library metadata from the main process.
// Results live in a bounded memory cache and never replace the listener's files.
const lyrics=require('./lyrics.js')
const agent='osu!wave/'+require('../package.json').version+' (https://github.com/tohrumeow/osu-wave)'
const limit=128*1024
const safe=s=>typeof s==='string'&&s.length<=220&&!/[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069\\]|(?:\b[a-z][a-z0-9+.-]*:\/)|(?:^|\s)(?:~?\/|\.\.\/)\S/i.test(s)?s.trim():''
const norm=s=>safe(s).normalize('NFKC').toLowerCase().replace(/[’‘]/g,"'").replace(/\s+/g,' ')
function timedWords(raw,duration){
  if(typeof raw!=='string'||Buffer.byteLength(raw)>4*limit)return
  const info=require('yaml').parse(raw,{maxAliasCount:0,resolveKnownTags:false,logLevel:'silent',prettyErrors:false})
  if(!Array.isArray(info?.lines)||!info.lines.length||info.lines.length>4000)return
  const valid=at=>Number.isSafeInteger(at)&&at>=0&&at<=duration*1000+2000
  let size=0,count=0
  const lines=[]
  for(const entry of info.lines){
    const {text,start_ms:at,end_ms:end,words}=entry
    if(!valid(at)||at<lines.at(-1)?.at||typeof text!=='string'||text.length>4096||(size+=text.length)>limit)return
    const row={text,at}
    if(valid(end)&&end>at)row.end=end
    if(Array.isArray(words)&&words.length&&words.length<=512){
      const parts=[]
      for(const w of words){
        if(!valid(w?.start_ms)||w.start_ms<at||w.start_ms<parts.at(-1)?.at||typeof w.text!=='string'||++count>16000)return
        const part={text:w.text,at:w.start_ms}
        if(valid(w.end_ms)&&w.end_ms>=part.at)part.end=w.end_ms
        parts.push(part)
      }
      if(parts.map(w=>w.text).join('')===text)row.words=parts
    }
    lines.push(row)
  }
  if(lines.some(l=>l.words&&l.text.trim()))return {synced:true,lines}
}
// Some edits carry a whole verse stamped into the last second. Do not
// scroll through that burst or try to stretch a full release into a cut.
function checked(data,duration){
  if(!data.synced)return data
  let previous,burst=0,phrase
  for(const line of data.lines){
    if(!line.text.trim())continue
    burst=line.at-previous<240?burst+1:0
    if(!burst)phrase=line.at
    if(burst>=4||burst>=2&&phrase>duration*1000-1500||line.at>duration*1000+2500||line.words?.at(-1)?.at>duration*1000+2500)
      return {synced:false,unverified:true,lines:data.lines.filter(l=>l.text).map(({text})=>({text}))}
    previous=line.at
  }
  return data
}
function content(entry,duration){
  let rejected
  if(entry.hasWordSync===true){
    try{
      const data=timedWords(entry.lyricsfile,duration)
      if(data){rejected=checked(data,duration);if(rejected.synced)return rejected}
    }catch{ /* an invalid word file may still have usable LRC or plain text */ }
  }
  for(const value of [entry.syncedLyrics,entry.plainLyrics]){
    if(typeof value!=='string'||!value.trim()||Buffer.byteLength(value)>limit||/[\0\uFFFD]/.test(value))continue
    try{
      const data=lyrics.parse(value)
      if(!data.lines.some(l=>l.text))continue
      if(!data.synced)return rejected||data
      rejected=checked(data,duration)
      if(rejected.synced)return rejected
    }catch{}
  }
  return rejected
}
// Compare credits locally. A guest sometimes appears after the artist and
// sometimes in the title. Keep the guest as part of the recording identity.
const clean=s=>norm(s).replace(/[‐‑‒–—−]/g,'-').replace(/[“”]/g,'"').replace(/\s*-\s*/g,'-')
const loose=s=>s.normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[\s.,!?'"・:〜~_-]/gu,'')
// Romanisations are only hints for manual selection. Never use a
// phonetic approximation alone to authorize automatic playback.
const roman=s=>loose(s.replace(/\band\b/g,'&')).replace(/shi/g,'si').replace(/chi/g,'ti').replace(/tsu/g,'tu').replace(/ou/g,'o')
const shortCut=/^(?:tv|ova|oad|op|ed|short|game|osu!|radio|cut)$/
function credit(name){
  const m=name.match(/^(.+?)(?:\s*[(\[]\s*|\s+)(?:feat(?:uring)?|ft)(?:\.\s*|\s+)([^()[\]]+?)[)\]]?$/i)
  return m?{name:m[1].trim(),guest:clean(m[2])}:{name,guest:''}
}
function edition(name){
  const tv=lyrics.tvBase(name)
  if(tv)return {base:tv,kind:'tv'}
  const cut=name.match(/^(.+?)(?:\s*[(\[]|\s*-\s*)(short|game|osu!|radio|cut|ova|oad|op|ed)(?:[ .-]*(?:ver(?:sion)?|size|edit|cut|mix))?[ .)\]-]*$/i)
  if(cut)return {base:cut[1].trim(),kind:cut[2].toLowerCase()}
  const version=name.match(/^(.+?)(?:\s*[(\[]|\s+-\s+)([^()[\]]*(?:mix|edit|ver\.?|version|cut|size|live|nightcore|sped up|slowed|remaster(?:ed)?)(?:\s+\d{4})?)[)\]]?$/i)
  return version?{base:version[1].trim(),kind:clean(version[2])}:{base:name,kind:''}
}
function describe(name,by){
  const artist=credit(by),song=credit(name),version=edition(song.name)
  const base=credit(version.base)
  return {artist:clean(artist.name),guest:[artist.guest,song.guest,base.guest].filter(Boolean).join(' '),
    title:clean(song.name),base:clean(base.name),kind:version.kind}
}
function compare(want,found,broader){
  const sameArtist=want.artist===found.artist
  if(!sameArtist&&(!broader||!loose(want.artist)||roman(want.artist)!==roman(found.artist)))return
  if(want.guest&&found.guest&&want.guest!==found.guest)return
  const sameSong=want.base===found.base&&want.kind===found.kind
  if(sameSong&&sameArtist&&want.guest===found.guest)return 'exact'
  if(found.title.startsWith(want.title+' (')||found.title.startsWith(want.title+' ['))return 'choice'
  if(!broader||!loose(want.base)||roman(want.base)!==roman(found.base))return
  if(want.kind&&found.kind&&want.kind!==found.kind&&!(shortCut.test(want.kind)&&shortCut.test(found.kind)))return
  return 'choice'
}
const quality=m=>(m.exact?10:0)+(m.data.synced?2:0)+(m.data.lines.some(l=>l.words?.length>1)?1:0)
function rank(matches,duration){
  if(matches.some(m=>!m.data.unverified))matches=matches.filter(m=>!m.data.unverified)
  const diff=m=>Math.abs(m.duration-duration)
  matches.sort((a,b)=>quality(b)-quality(a)||diff(a)-diff(b))
  const seen=new Set()
  return matches.filter(m=>!seen.has(m.id)&&seen.add(m.id)).slice(0,3)
}
function select(rows,t,duration,broader=false,allowText=false){
  if(!Array.isArray(rows))throw Error('Invalid response')
  const aliases=(a,b)=>[...new Set([a,b].map(safe).filter(Boolean))]
  const wanted=aliases(t.title,t.titleUnicode).flatMap(name=>aliases(t.artist,t.artistUnicode).map(by=>describe(name,by)))
  // A translation sometimes omits the cut or guest. An incomplete alias
  // can suggest a recording, but must not undo the stricter primary credit.
  const hasEdition=wanted.some(w=>w.kind),hasGuest=wanted.some(w=>w.guest)
  const candidates=[]
  let instrumental=false
  for(const r of rows.slice(0,30)){
    if(!Number.isSafeInteger(r?.id)||r.id<=0||!Number.isFinite(r.duration)||r.duration<=0||
      !safe(r.trackName)||!safe(r.artistName))continue
    const gap=Math.abs(duration-r.duration)
    const far=gap>(broader?Math.max(2,Math.min(8,duration*.06)):2)
    if(far&&(!allowText||r.duration<=duration||r.duration>duration*5))continue
    const found=describe(r.trackName,r.artistName)
    if(far&&(found.kind||!wanted.some(w=>shortCut.test(w.kind)&&w.artist===found.artist&&
        w.guest===found.guest&&loose(w.base)===loose(found.base))))continue
    const hits=wanted.map(w=>compare(w,found,broader))
    if(!hits.some(Boolean))continue
    const exact=gap<=2&&hits.includes('exact')&&(!hasEdition||!!found.kind)&&(!hasGuest||!!found.guest)
    if(r.instrumental===true){if(exact)instrumental=true;continue}
    candidates.push({r,exact,far})
  }
  const score=({r,exact})=>(exact?20:0)+(r.hasWordSync?4:r.syncedLyrics?2:0)-Math.abs(duration-r.duration)/3
  const usable=[]
  for(const {r,exact,far} of candidates.sort((a,b)=>score(b)-score(a))){
    let data=content(r,far?r.duration:duration)
    if(!data)continue
    if(far)data={synced:false,unverified:true,lines:data.lines.filter(l=>l.text).map(({text})=>({text}))}
    usable.push({id:r.id,title:safe(r.trackName),artist:safe(r.artistName),duration:r.duration,exact:exact&&!data.unverified,data})
    if(usable.length===6)break
  }
  const matches=rank(usable,duration)
  return {matches,status:matches.length?'ok':instrumental?'instrumental':'missing'}
}
async function getJSON(request,url,max=4*1024*1024,signal=AbortSignal.timeout(9000)){
  const res=await request(url,{
    headers:{'User-Agent':agent,Accept:'application/json'},redirect:'error',signal
  })
  if(res.status===404)return []
  if(!res.ok)throw Object.assign(Error('Lyrics request failed'),{status:res.status})
  const chunks=[]
  let bytes=0
  for await(const part of res.body){
    bytes+=part.byteLength
    if(bytes>max)throw Error('Response too large')
    chunks.push(part)
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8'))
}
async function fallback(request,title,artist){
  if([title,artist].some(s=>s==='.'||s==='..'||s.includes('/')))return
  const url='https://api.lyrics.ovh/v1/'+encodeURIComponent(artist)+'/'+encodeURIComponent(title)
  const response=await getJSON(request,url,limit*2)
  const raw=response?.lyrics
  if(typeof raw!=='string'||Buffer.byteLength(raw)>limit||/[\0\uFFFD]/.test(raw))return
  const data=lyrics.parse(raw)
  if(!data.lines.some(l=>l.text))return
  // This service has no recording ID or verifiable duration. Never select
  // an edit automatically, or imply that the timestamps have been verified.
  return {id:0,provider:'Lyrics.ovh',title,artist,exact:!edition(title).kind&&!/[([].*(?:edit|short|cut|mix|ver\b|size|live|sped|slowed)/i.test(title),data}
}
function create(request=fetch){
  const cache=new Map(),pending=new Map()
  let retry=0
  async function search(track,title,artist,duration){
    // Share one deadline across successive attempts. Only a miss needs the
    // broader title query, and every response still has to match the artist.
    const signal=AbortSignal.timeout(9000)
    const queries=[],seen=new Set()
    function add(name,by){
      name=safe(name)
      const key=JSON.stringify([norm(name),norm(by)])
      if(!name||by!==undefined&&!safe(by)||seen.has(key))return
      seen.add(key)
      queries.push(new URLSearchParams(by?{track_name:name,artist_name:by}:{track_name:name}))
    }
    const original=safe(track.titleUnicode)||title,by=safe(track.artistUnicode)||artist
    const base=name=>credit(edition(credit(name).name).base).name
    const simple=base(title),main=credit(artist).name
    add(title,artist)
    add(original,by)

    // Prefer a distinct native query when both tags include a cut.
    // Keep a title-only search within the same deadline. For song names
    // containing decorative delimiters try the distinctive leading title.
    const native=base(original)
    const head=simple.split(/\s*[~〜～]\s*|\s+[—–-]\s+/u)[0].trim()
    add(simple,main)
    if(native!==simple&&head===simple)add(native,credit(by).name)
    add(native)
    if(head.length>=4&&head!==simple)add(head)
    add(simple)
    const compact=simple.replace(/[~〜～・:!?,]/gu,' ').replace(/\s+/g,' ').trim()
    if(compact!==simple)add(compact)
    let matches=[]
    const maxQueries=(native!==original&&native!==simple)||compact!==simple||head!==simple?5:3
    for(const params of queries.slice(0,maxQueries)){
      if(signal.aborted)break
      if(!params.has('artist_name')&&matches.some(m=>m.exact))break
      try{
        const rows=await getJSON(request,'https://lrclib.net/api/search?'+params,undefined,signal)
        const result=select(rows,track,duration,true,true)
        if(result.status==='instrumental'&&!matches.some(m=>m.exact))return result
        matches=rank([...matches,...result.matches],duration)
        if(matches.some(m=>m.exact&&m.data.synced))break
      }catch(error){
        if(!matches.length)throw error
        if(error.status===429)retry=Date.now()+60000
        break
      }
    }
    return {matches,status:matches.length?'ok':'missing'}
  }
  async function lookup(track,duration,backup=false){
    const title=safe(track?.title)||safe(track?.titleUnicode)
    const artist=safe(track?.artist)||safe(track?.artistUnicode)
    if(!title||!artist||!Number.isFinite(duration)||duration<1||duration>3600)return {status:'unsupported'}
    const base=JSON.stringify([title,artist,norm(track.titleUnicode),norm(track.artistUnicode),duration])
    const key=backup?base+'+backup':base
    if(cache.get(key)?.until>Date.now())return cache.get(key).value
    if(pending.has(key))return pending.get(key)
    // Enabling the fallback just after an empty result must not re-query
    // LRCLIB or hit its cooldown. Keep the two opt-in states independent.
    const previous=cache.get(base)
    const reuse=backup&&(pending.get(base)||(previous?.until>Date.now()&&Promise.resolve(previous.value)))
    if(!reuse&&Date.now()<retry||pending.size>=2)return {status:'busy'}
    if(!reuse)retry=Date.now()+850
    const primary=reuse||search(track,title,artist,duration).catch(error=>{
      if(error.status===429)retry=Date.now()+60000
      return {matches:[],status:error.status===429?'busy':'offline'}
    })
    const work=primary.then(async result=>{
      const value={...result,matches:[...(result.matches||[])]}
      if(backup&&value.status!=='instrumental'&&value.status!=='busy'&&!value.matches.some(m=>m.exact)){
        const edit=edition(title)
        let other
        try{
          other=await fallback(request,title,artist)
          if(!other&&shortCut.test(edit.kind)&&safe(edit.base)){
            other=await fallback(request,edit.base,artist)
            if(other){
              other.exact=false
              other.data={synced:false,unverified:true,lines:other.data.lines.map(({text})=>({text}))}
            }
          }
        }catch{ /* Do not retry failed or throttled requests. */ }
        if(other){
          if(value.matches.length||edition(safe(track.titleUnicode)).kind)other.exact=false
          value.matches.push(other)
          value.status='ok'
        }
      }
      if(['busy','offline'].includes(value.status))return {status:value.status}
      if(cache.size>=12)cache.delete(cache.keys().next().value)
      cache.set(key,{value,until:Date.now()+(value.matches.length?1800000:180000)})
      return value
    }).catch(error=>{
      if(error.status===429)retry=Date.now()+60000
      return {status:error.status===429?'busy':'offline'}
    }).finally(()=>pending.delete(key))
    pending.set(key,work)
    return work
  }
  return lookup
}
module.exports={create,select,timedWords,safe,getJSON}
