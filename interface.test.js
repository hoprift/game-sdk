import {test} from 'node:test'
import assert from 'node:assert/strict'
import {directionInput,elimination,settingRows,limitFrames,hudHidden,hudText} from './game.js'

test('direction input balances keys, focus and disposal',()=>{
  const canvas=new EventTarget()
  const controller=new AbortController()
  const move=directionInput(canvas,{signal:controller.signal,horizontal:true})
  const press=code=>canvas.dispatchEvent(Object.assign(new Event('keydown',{cancelable:true}),{code}))
  assert.equal(press('ArrowUp'),true)
  assert.equal(press('ArrowRight'),false)
  assert.equal(move.x,1)
  press('ArrowLeft')
  assert.equal(move.x,0)
  canvas.dispatchEvent(new Event('blur'))
  press('ArrowLeft')
  assert.equal(move.x,-1)
  controller.abort()
  assert.equal(move.x,0)
  assert.equal(press('ArrowLeft'),true)
})
test('setting labels and keys are escaped',()=>{
  const fields=settingRows({a:[0,1,.1,'<script>']})
  assert.match(fields.slider('a'),/&lt;script&gt;/)
  assert.match(fields.toggle('"<','&'),/name="&quot;&lt;"/)
})
test('eliminations reject invalid kills and resolve relative teams',()=>{
  const players=['A','B','C'].map((name,id)=>({id,name,team:id<2?0:1}))
  const state={players,mode:'2v2',you:0,phase:'live'}
  const hit={killed:true,by:1,target:2}
  assert.deepEqual(elimination(hit,state),{killer:{name:'B',side:'ally'},victim:{name:'C',side:'enemy'}})
  assert.equal(elimination({...hit,by:2},state),undefined)
  assert.equal(elimination(hit,{...state,phase:'end'}),undefined)
})
test('frame limiter applies pause cap, bounds long frames and updates HUD text',()=>{
  const caps=[],steps=[],display={}
  const frame=limitFrames({framePacer:()=> (_,cap)=>caps.push(cap),
    frameStats:()=>({reset(){},sample:()=>59}),prefs:{showFps:true,cap:60},display})
  for(const [now,mode] of [[10,'live'],[500,'paused']])frame(now,t=>steps.push(t),mode)
  assert.deepEqual(steps,[0,.1])
  assert.deepEqual(caps,[60,15])
  frame(600,()=>{},'paused')
  assert.equal(display.textContent,'59 FPS')
  hudText(display,'60 FPS')
  hudHidden(display,true)
  assert.deepEqual(display,{textContent:'60 FPS',hidden:true})
})
