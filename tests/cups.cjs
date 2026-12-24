const assert=require('node:assert/strict')
const test=require('node:test')
const fs=require('node:fs')
const rows=require('../src/cups.json')
test('World Cup editions have valid charts, stages, filters and artwork',()=>{
  assert.equal(rows.length,4845)
  for(const [mode,count] of Object.entries({mania4K:13,mania7K:10,catch:15,taiko:16})){
    const entries=rows.filter(t=>t.mode===mode)
    assert.equal(new Set(entries.map(t=>t.year)).size,count)
    for(const t of entries){
      assert.ok(t.mapId>0&&t.setId>0&&t.stage&&t.mod&&t.title&&t.slot>0)
      assert.ok(['osu','fruits','mania','taiko'].includes(t.ruleset))
      if(t.banner)assert.ok(fs.statSync(__dirname+'/../src/assets/owc/'+t.banner).size>1000)
      else assert.ok(t.mode==='catch'&&[2011,2013].includes(t.year))
    }
  }
})
