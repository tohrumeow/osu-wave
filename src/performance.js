// The persistent audio document owns the override, including while parked.
function performanceModes(storage,notify){
  const valid=value=>['standard','light','gaming'].includes(value)
  let base=valid(storage.waveMode)?storage.waveMode:'standard'
  let auto=storage.waveAutoGame==='true',playing=false,manual=false
  function read(){
    const automatic=auto&&playing&&!manual&&base!=='gaming'
    return {base,auto,automatic,mode:automatic?'gaming':base}
  }
  function change(key,value){
    if(key==='base'&&valid(value)){
      base=storage.waveMode=value
      manual=playing
    }else if(key==='auto'){
      auto=value===true
      storage.waveAutoGame=String(auto)
      playing=manual=false
    }else if(key==='game'&&auto){
      playing=value===true
      if(!playing)manual=false
    }else return
    notify(read())
  }
  return {read,change}
}
if(typeof module!=='undefined')module.exports=performanceModes
