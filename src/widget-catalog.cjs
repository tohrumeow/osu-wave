// The site publishes only reviewed manifests. Never accept a URL from a renderer.
const extensionFile=require('../docs/site/manifest.js')
const site='https://tohrumeow.github.io/osu-wave/site/'
const root=site+'widgets/'
const limit=512*1024

async function readCatalog(request,signal){
  const res=await request(root+'catalog.json',{signal,redirect:'error',credentials:'omit',cache:'no-cache'})
  // The site can serve the SDK examples before publishing its first catalog.
  if(res.status===404){await res.body?.cancel();return new Map()}
  if(!res.ok||!res.body){await res.body?.cancel();throw Error('Catalog unavailable')}
  const buffers=[]
  let total=0
  for await(const part of res.body){
    total+=part.length
    if(total>limit)throw Error('Catalog too large')
    buffers.push(part)
  }
  const feed=JSON.parse(Buffer.concat(buffers).toString('utf8'))
  if(feed?.version!==1||!Array.isArray(feed.items))throw Error('Unknown catalog')
  const entries=new Map()
  for(const item of feed.items){
    if(!item||typeof item!=='object')continue
    const name=extensionFile(item)
    if(!name||!item.category||entries.has(name))continue
    const {repository,category,tag,versions,platforms,access,description}=item
    const images=(item.screenshots||[]).map(shot=>site+'screens/'+name.slice(0,-5)+'/'+shot+'?v='+encodeURIComponent(tag))
    entries.set(name,{id:name,name:item.name,repository,category,tag,versions,platforms,access,description,images})
  }
  return entries
}
function catalog(request,open){
  let items=new Map(),expires=0,controller,unavailable=false
  return async(action,choice)=>{
    if(action==='cancel'){
      controller?.abort()
      controller=null
      return
    }
    if(action==='open'){
      const entry=items.get(choice?.id)
      if(!entry||!entry.platforms.includes(choice.platform))return false
      const tag=entry.versions?.[choice.platform]||entry.tag
      if(tag!==choice.tag)return false
      const url='https://github.com/'+entry.repository+'/releases/tag/'+encodeURIComponent(tag)
      try{await open(url);return true}catch{return false}
    }
    if(action!=='list'&&action!=='refresh')return
    if(action==='list'&&Date.now()<expires)return {items:[...items.values()],unavailable}
    controller?.abort()
    const active=controller=new AbortController()
    const timer=setTimeout(()=>active.abort(),6500)
    try{
      const latest=await readCatalog(request,active.signal)
      if(active.signal.aborted)return
      items=latest
      unavailable=false
      expires=Date.now()+5*60000
      return {items:[...items.values()]}
    }catch{
      if(controller===active){unavailable=true;expires=Date.now()+30000}
      return {items:[...items.values()],unavailable:true}
    }finally{
      clearTimeout(timer)
      if(controller===active)controller=null
    }
  }
}
module.exports={catalog,readCatalog}

