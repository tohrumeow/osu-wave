const fs=require('node:fs'),path=require('node:path')
const dir=path.join(__dirname,'..','native')
const name=process.platform==='win32'?'osu_wave_native.dll':process.platform==='darwin'?'libosu_wave_native.dylib':'libosu_wave_native.so'
const src=path.join(dir,'target','release',name)
const dst=path.join(dir,'osu-wave-native.node')
fs.copyFileSync(src,dst)
console.log('Copied native addon ->',dst)
