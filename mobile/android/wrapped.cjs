// Package only the two desktop poster renderers. No shell, filesystem or Connect bridge.
const fs=require('node:fs')
module.exports=assets=>{
  const source=fs.readFileSync('../../src/wrapped.js','utf8')
  function part(start,end){
    const from=source.indexOf(start),to=source.indexOf(end,from+1)
    if(from<0||to<0)throw Error('Wrapped renderer changed. Check Android adapter.')
    return source.slice(from,to)
  }
  const renderer=part('  function displayType','  async function loadTexture')+
    part('  function blossom','  async function annual')+
    'function paint(c,info,fields,cut,background){\n'+part('    const pink=\'#ff80a9\'','    if(info.year){')+
    '    const count=value=>String(value)\n'+
    '    if(cut)cutRecap(c,info,fields,[],text,cover,count,background)\n'+
    '    else blossom(c,info,fields,[],text,cover,count)\n}\n'
  // Android 9 WebView understands SVG strings but lacks Path2D.addPath.
  // Both letter outlines use only absolute horizontal/vertical/line segments.
  const compatible=renderer
    .replace('const outline=new Path2D()', "let outlineData=''")
    .replace('outline.addPath(new Path2D(strokes[i]),new DOMMatrix().translate(advance,0))','outlineData+=shift(strokes[i],advance)')
    .replace('    c.save()','    const outline=new Path2D(outlineData)\n    c.save()')
    .replace(/const word=new Path2D\(\)\s+letters\.forEach[^\n]+/, "const word=new Path2D(letters.map((path,i)=>shift(path,i*105)).join(''))")
  if(compatible.includes('.addPath('))throw Error('Unsupported glyph transform')
  new Function(compatible)
  fs.writeFileSync(assets+'/poster.js',compatible+fs.readFileSync('poster.js','utf8').replace('wrapped-cut.jpg','data:image/jpeg;base64,'+fs.readFileSync('../../src/assets/wrapped-cut.jpg').toString('base64')))
  fs.writeFileSync(assets+'/poster.html',`<!doctype html><meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1, user-scalable=no">
    <meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src file:; img-src file: data:; font-src file:; style-src 'unsafe-inline'; base-uri 'none'">
    <style>@font-face{font-family:Manrope;src:url(manrope.ttf)}*{margin:0}canvas{display:block;width:100%;height:auto}</style>
    <canvas width="1080" height="1350"></canvas><script src="poster.js"></script>`)
}
