// Join local, deferred classic scripts and their sibling styles in the staged
// Linux desktop package. Keep the original module paths for workers and Node.
const fs=require('node:fs')
const path=require('node:path')
const {Script}=require('node:vm')

function generate(dir,renderLogo){
  const read=file=>fs.readFileSync(path.join(dir,file),'utf8').replace(/^\uFEFF/,'')
  const files=new Map()
  // @fontsource/noto-sans-{jp,kr,sc} 6.0.1. Keep glyphs local and
  // demand-loaded even on minimal desktops without CJK system fonts.
  const jp='noto-sans-jp-japanese-500-normal.woff2'
  const kr='noto-sans-kr-korean-500-normal.woff2'
  const sc='noto-sans-sc-chinese-simplified-500-normal.woff2'
  if(renderLogo){
    for(const file of [jp,kr,sc,'OFL-Noto-Sans-JP.txt','OFL-Noto-Sans-KR.txt','OFL-Noto-Sans-SC.txt'])
      files.set(file,fs.readFileSync(path.join(__dirname,'../packaging/linux/fonts',file)))
  }
  // The window, tray and two small header logos don't need the 512px
  // artwork in every process. Keep that asset for large displays and MPRIS.
  const logo=(html,scale)=>renderLogo?html.replace('src="../dist/wave.png"',
    'src="linux-ui.png" srcset="linux-ui.png 1x, linux-ui.png '+scale+'x, ../dist/wave.png 8x"'):html
  if(renderLogo){
    files.set('linux-ui.png',renderLogo(128).asPng())
    files.set('launch.html',logo(read('launch.html'),2))
  }
  for(const name of ['transport','index']){
    const page=name+'.html'
    const styles=[]
    let group=0,bytes=0
    const chunks=[]
    const html=read(page).replace(/<link rel="stylesheet" href="([\w-]+\.css)">|<script defer src="([\w-]+\.js)"><\/script>/g,(tag,css,js)=>{
      const source=read(css||js)
      if(css){
        if(/^\s*@(import|charset|namespace)\b/m.test(source))throw Error('Separate stylesheet required for '+css)
        // Keep the selected family first, including in the karaoke editor.
        styles.push(renderLogo&&css==='theater.css'?source.replaceAll('WaveJP,','WaveJP,WaveKR,WaveSC,'):source)
        return styles.length===1?'<link rel="stylesheet" href="linux-start-'+name+'.css">':''
      }
      if(/^\s*["']use strict["']|document\.currentScript/.test(source))throw Error('Separate script required for '+js)
      // ui.js executes immediately between the core and feature handlers.
      // Keep that boundary so later declarations stay out of its lexical scope.
      if(js==='ui.js'){bytes=0;return tag}
      // Avoid a small extra request immediately before ui.js. A small tail
      // may share the previous chunk, without crossing the ui.js boundary.
      const start=!bytes||bytes+source.length>330000
      if(start){group++;chunks.push([]);bytes=0}
      bytes+=source.length
      chunks.at(-1).push(source)
      return start?'<script defer src="linux-start-'+name+'-'+group+'.js"></script>':''
    })
    if(!group)throw Error('Missing local assets in '+page)
    if(renderLogo&&name==='index')styles.push(
      '@font-face{font-family:WaveJP;src:local("Noto Sans CJK JP"),local("Noto Sans JP"),url('+jp+') format("woff2");font-weight:500;font-display:swap;unicode-range:U+3000-30FF,U+31F0-31FF,U+3400-9FFF,U+F900-FAFF,U+FF00-FFEF}',
      '@font-face{font-family:WaveKR;src:local("Noto Sans CJK KR"),local("Noto Sans KR"),url('+kr+') format("woff2");font-weight:500;font-display:swap;unicode-range:U+3131-318E,U+3200-321C,U+3260-327B,U+AC00-D7A3}',
      '@font-face{font-family:WaveSC;src:local("Noto Sans CJK SC"),local("Noto Sans SC"),url('+sc+') format("woff2");font-weight:500;font-display:swap;unicode-range:U+3000-303F,U+3400-9FFF,U+F900-FAFF,U+FF00-FFEF}',
      'body{font-family:Manrope,"Segoe UI",WaveJP,WaveKR,WaveSC,sans-serif}',
      // Preserve the full white quiet zone for Android's tightly framed QR reader.
      '#phoneQR{border-radius:0}',
      // Isolate clock reflow from the player on the software desktop.
      // The mini-player and A–B controls retain their own sizing.
      '@media(min-width:601px){.linuxLight .time:has(>#abControls[hidden])>:is(#elapsed,#duration){contain:strict;width:8ch;height:1lh}.linuxLight #duration{text-align:end}.linuxLight #seek{contain:strict}}')
    if(styles.length)files.set('linux-start-'+name+'.css',styles.join('\n'))
    chunks.forEach((parts,i)=>{
      const file='linux-start-'+name+'-'+(i+1)+'.js'
      const text=parts.join('\n;\n')
      new Script(text,{filename:file})
      files.set(file,text)
    })
    // Let the first layout use the same local font as the library rows.
    // The Cyrillic subset stays demand-loaded for non-Cyrillic catalogues.
    const font='../node_modules/@fontsource-variable/manrope/files/manrope-latin-wght-normal.woff2'
    files.set(page,name==='index'&&renderLogo?logo(html,4).replace('</title>',
      '</title>\n  <link rel="preload" href="'+font+'" as="font" type="font/woff2" crossorigin>'):html)
  }
  return files
}

module.exports=function packLinuxAssets(dir,renderLogo){
  const files=generate(dir,renderLogo)
  for(const [file,text] of files)fs.writeFileSync(path.join(dir,file),text)
  return Array.from(files.keys())
}
module.exports.generate=generate
