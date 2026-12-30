// Optional native Rust accelerator (napi-rs). Falls back cleanly to JS when absent.
const path=require('node:path')
let addon=null
if(process.env.OSUWAVE_NO_NATIVE!=='1'){
  try{addon=require(path.join(__dirname,'..','native','osu-wave-native.node'))}catch{}
}
module.exports=addon
