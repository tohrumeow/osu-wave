// Rebuild the small native profile icons from the two desktop sprite sheets.
const {Resvg}=require('@resvg/resvg-js')
const fs=require('node:fs'),path=require('node:path')
const source=name=>fs.readFileSync(path.join(__dirname,'../src/assets/'+name+'.svg'),'utf8')
const out=path.join(__dirname,'profile-icons')
fs.mkdirSync(out,{recursive:true})
const render=(name,art)=>fs.writeFileSync(path.join(out,name+'.png'),new Resvg(art,{fitTo:{mode:'width',value:128}}).render().asPng())
for(const [id,names] of [['profile-frames','neko sakura seraph volt headset lunar'],['frame-collection','snowfall candy laurel ace diamond orbitals valentine abyss imp sprite bamboo pixel']]){
  const svg=source(id)
  names.split(' ').forEach((name,n)=>render(name,svg.replace(/width="\d+" height="128" viewBox="0 0 \d+ 128"/,'width="128" height="128" viewBox="'+(128*n)+' 0 128 128"')))
}
for(const badge of ['on-repeat','wysi','new-year-2027'])render(badge,source(badge))
// Simple gradient rings use a vector fallback on older Android and iOS.
const rings={
  classic:['ff80ab','ff80ab'],orbit:['ff8fbc','ffb18b','66 8'],prism:['acf4ff','a979ff'],
  crown:['ffdc86','d58936','11 3'],aurora:['83efc5','4f8abc'],pulse:['ff4669','ffa2ad','4 3'],
  eclipse:['f7834f','402622'],vinyl:['eeeaf5','39363e','1.5 2'],halo:['f0d7ff','643e99','54 5'],
  petal:['ffeef6','ff70a9','22 3'],comet:['84b8ff','5872ed','132 16'],frost:['aff3ff','508897','5 2']
}
for(const [name,[a,b,dash='none']] of Object.entries(rings)){
  render(name,'<svg xmlns="http://www.w3.org/2000/svg" width="128" height="128"><defs><linearGradient id="t" x2="95%" y2="100%"><stop stop-color="#'+a+'"/><stop offset="60%" stop-color="#'+b+'"/><stop offset="100%" stop-color="#'+a+'"/></linearGradient></defs><circle cx="64" cy="64" r="47" stroke="url(#t)" stroke-width="'+(name==='classic'?3:6)+'" fill="none" stroke-dasharray="'+dash+'"/></svg>')
}
