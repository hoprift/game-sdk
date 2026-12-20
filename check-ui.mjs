import {chromium} from '../agent-threejs-os/node_modules/playwright/index.mjs'
import {readFile} from 'node:fs/promises'
import assert from 'node:assert/strict'

const browser=await chromium.launch({channel:'msedge',headless:true})
try{
  const page=await browser.newPage()
  await page.setContent('<main style="position:relative;height:400px"></main>')
  const source=await readFile(new URL('ui.js',import.meta.url),'utf8')
  await page.evaluate(async code=>{
    const url=URL.createObjectURL(new Blob([code],{type:'text/javascript'}))
    const {gameUI}=await import(url)
    URL.revokeObjectURL(url)
    window.events=[]
    window.ui=gameUI(document.querySelector('main'),{
      hud:[{key:'health',label:'Health',max:100},{key:'goal',label:'Quest'}],
      menus:{
        pause:{title:'Paused',items:[{label:'Resume',next:null},{label:'Bag',next:'bag'}]},
        bag:{title:'Items',items:state=>state.items.map(label=>({label,action:'use',value:label}))}
      },
      onAction:(...args)=>events.push(args)
    })
    ui.update({health:75,goal:'<b>Explore</b>',items:['Apple']})
    ui.open('pause')
  },source)
  assert.equal(await page.locator('progress').evaluate(el=>el.value),75)
  assert.equal(await page.locator('output').innerText(),'<b>Explore</b>')
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('Enter')
  await page.getByText('Apple').click()
  assert.deepEqual(await page.evaluate(()=>events),[['use','Apple']])
  await page.evaluate(()=>ui.update({items:['Wood']}))
  await page.getByText('Wood').waitFor()
  await page.keyboard.press('Escape')
  assert.equal(await page.evaluate(()=>ui.active),null)
  await page.evaluate(()=>{ui.dispose();ui.dispose()})
  assert.equal(await page.locator('main > div').count(),0)
  console.log('HUD, keyboard menus, inventory and cleanup passed')
}finally{await browser.close()}
