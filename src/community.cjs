// Public invitation only. Independent of Discord Rich Presence and account state.
const code='FAJURHXqvY'
const invite='https://discord.gg/'+code
const endpoint='https://discord.com/api/v10/invites/'+code+'?with_counts=true'
// The main process owns the fixed request. Renderer network permissions stay unchanged.
function online(send,{request=fetch,now=Date.now,later=setTimeout,cancel=clearTimeout}={}){
  let active=false,controller,timer,next=0
  function schedule(ms){
    cancel(timer)
    if(active)timer=later(refresh,ms)
  }
  async function refresh(){
    if(!active||controller)return
    const current=controller=new AbortController()
    const timeout=later(()=>current.abort(),6000)
    let count=null,delay=120000
    try{
      const response=await request(endpoint,{credentials:'omit',redirect:'error',signal:current.signal})
      if(!response.ok){
        const wait=Number(response.headers.get('Retry-After'))
        if(Number.isFinite(wait))delay=Math.max(delay,Math.min(wait*1000,2147483647))
        await response.body?.cancel()
      }else{
        const data=await response.json()
        const n=data.approximate_presence_count
        if(data.guild?.id==='1585652389443141764'&&Number.isSafeInteger(n)&&n>=0){
          count=n
          delay=60000
        }
      }
    }catch{}finally{cancel(timeout)}
    if(current!==controller)return
    controller=null
    next=now()+delay
    send(count)
    schedule(delay)
  }
  return visible=>{
    if(active===visible)return
    active=visible
    if(!visible){
      cancel(timer)
      controller?.abort()
      controller=null
    }else{
      if(next&&now()>=next)send(null)
      schedule(next?Math.max(0,next-now()):3500)
    }
  }
}
module.exports={invite,online}
