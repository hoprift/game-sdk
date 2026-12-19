import {chromium} from '../shooter/node_modules/playwright/index.mjs'
import assert from 'node:assert/strict'
import {resolve} from 'node:path'
const browser=await chromium.launch({
 executablePath:process.env.CHROME_PATH,
 channel:!process.env.CHROME_PATH&&process.platform==='win32'?'msedge':undefined,
 args:['--enable-unsafe-swiftshader']
})
try{
for(const dir of ['shooter','racing']){
 const {createServer}=await import('../'+dir+'/node_modules/vite/dist/node/index.js')
 const server=await createServer({root:resolve('..',dir),server:{host:'127.0.0.1',port:5372},logLevel:'error'})
 try{
 await server.listen()
 const page=await browser.newPage()
 page.on('pageerror',e=>console.error(e.message))
 page.setDefaultTimeout(25000)
 await page.addInitScript(game=>{
  if(sessionStorage.seed)return
  sessionStorage.seed=1
  if(game==='shooter')localStorage['riptide.settings.v1']=JSON.stringify({graphics:'high',third:true,volMusic:.42,crosshair:{gap:12},bindings:{KeyW:'KeyZ'}})
  else{
   localStorage['apex-preferences-v1']=JSON.stringify({graphics:'low',fov:78,keys:{w:['KeyZ','ArrowUp']}})
   localStorage['apex-rush-garage']=JSON.stringify({plate:'LEGACY'})
   localStorage['apex-mix']=JSON.stringify({music:32,musicOn:false})
  }
 },dir)
 await page.goto(server.resolvedUrls.local[0],{waitUntil:'domcontentloaded'})
 if(dir==='shooter'){
  await page.click('#options')
  assert.equal(await page.inputValue('[name=graphics]'),'high')
  await page.selectOption('[name=graphics]','ultra')
  await page.click('[data-tab="1"]')
  await page.click('[data-bind=KeyW]')
  await page.keyboard.press('s')
  const s=await page.evaluate(()=>JSON.parse(localStorage['riptide.settings.v1']))
  assert.equal(s.bindings.KeyS,'KeyZ')
  assert.equal(s.crosshair.gap,12)
  assert.equal(s.volMusic,.42)
  assert.equal(s.third,true)
 }else{
  await page.click('#mixButton')
  assert.equal(await page.inputValue('#graphics'),'low')
  await page.selectOption('#graphics','high')
  await page.click('[data-panel=controlPrefs]')
  await page.locator('#bindings button').first().click()
  await page.keyboard.press('s')
  await page.click('[data-panel=mixer]')
  assert.equal(await page.isChecked('#musicOn'),false)
  assert.equal(await page.locator('#levels input').last().inputValue(),'32')
  await page.check('#musicOn')
  const s=await page.evaluate(()=>JSON.parse(localStorage['apex-preferences-v1']))
  assert.equal(s.keys.s[0],'KeyZ')
  assert.equal(s.fov,78)
  assert.equal(s.graphics,'high')
 }
 const runtime=await page.evaluate(async()=>{
  const {game}=await import('/hoprift-session.js')
  return {phase:game.lifecycle.phase,id:game.manifest.id,saves:game.supports('saves')}
 })
 assert.deepEqual(runtime,{phase:'ready',id:dir==='shooter'?'riptide':'apex',saves:true})
 if(dir==='racing')assert.equal(await page.evaluate(()=>JSON.parse(localStorage['apex-rush-garage.v1']).plate),'LEGACY')
 console.log(dir,'OK')
 await page.close()
 }catch(e){console.error(dir,e.message);process.exitCode=1}finally{await server.close()}
}
}finally{await browser.close()}
