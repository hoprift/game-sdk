import {test} from 'node:test'
import assert from 'node:assert/strict'
import {bindInput,bindHud,touchButtons,lookDelta,keyboardLabels,germanKeyLabel,bindReplica,lookInput,drawCrosshair} from './game.js'

function send(target,name,values){
  target.dispatchEvent(Object.assign(new Event(name),values))
}

test('mouse, keyboard and wheel transitions are balanced and disposable',()=>{
  const keys=[],target=new EventTarget()
  const stop=bindInput(target,(code,down)=>keys.push([code,down]))
  for(const name of ['keydown','keyup'])send(target,name,{code:'KeyE'})
  for(const name of ['mousedown','mouseup'])send(target,name,{button:2})
  for(const deltaY of [0,-5])send(target,'wheel',{deltaY})
  stop()
  send(target,'keydown',{code:'KeyQ'})
  assert.deepEqual(keys,['KeyE','Mouse2','WheelUp'].flatMap(code=>[[code,true],[code,false]]))
})

test('multi-touch release waits for the last finger and cleanup clears held actions',()=>{
  const target=Object.assign(new EventTarget(),{dataset:{key:'jump'},setPointerCapture(){}})
  const released=[]
  const stop=touchButtons([target],()=>{},key=>released.push(key))
  for(const pointerId of [1,2])send(target,'pointerdown',{pointerId})
  send(target,'lostpointercapture',{pointerId:1})
  assert.deepEqual(released,[])
  send(target,'pointercancel',{pointerId:2})
  send(target,'lostpointercapture',{pointerId:2})
  send(target,'pointerdown',{pointerId:3})
  stop()
  assert.deepEqual(released,['jump','jump'])
})

test('keyboard labels are independent and localized',async()=>{
  const labels=keyboardLabels()
  assert.equal(labels.normalizeKey('ShiftRight'),'ShiftLeft')
  assert.equal(labels.allowedKey('MetaLeft'),false)
  assert.equal(labels.keyName({bindings:{aim:'Mouse2'}},'aim'),'Right click')
  assert.equal(germanKeyLabel('ControlLeft'),'Strg')
  await labels.readLayout()
})

test('HUD writes text, meter values and visibility',()=>{
  const score={},hp={tagName:'PROGRESS'},prompt={}
  const update=bindHud({score:{element:score},hp:{element:hp},prompt:{element:prompt,read:s=>s.hp<=5}})
  update({score:'<span>',hp:4})
  assert.equal(score.textContent,'<span>')
  assert.equal(hp.value,4)
  assert.equal(prompt.hidden,false)
  update({score:2,hp:10})
  assert.equal(prompt.hidden,true)
  const styles=new Map()
  const sight={style:{setProperty:(name,value)=>styles.set(name,value)},classList:{add(){}}}
  drawCrosshair(sight,{length:5,dot:true})
  assert.equal(styles.get('--sight-size'),'5px')
  assert.equal(sight.innerHTML,'<span></span>'.repeat(5))
})

test('look filters cursor warps, accepts canvas drag and resets on abort',()=>{
  assert.deepEqual(lookDelta({getCoalescedEvents:()=>[{movementX:8,movementY:5},{movementX:999,movementY:1}]}),{x:8,y:5})
  const canvas=new EventTarget(),controller=new AbortController()
  canvas.ownerDocument={defaultView:canvas}
  const {look}=lookInput(canvas,controller.signal,()=>()=>true)
  send(canvas,'mousedown',{clientX:1,clientY:2})
  send(canvas,'mousemove',{clientX:3,clientY:5,buttons:1})
  assert.deepEqual(look,{x:2,y:3,zoom:0})
  controller.abort()
  assert.deepEqual(look,{x:0,y:0,zoom:0})
})

test('subscriber requests an initial snapshot, coalesces gaps, resyncs and detaches',()=>{
  let requests=0,send,closed=0,invalid=0
  const binding=bindReplica({tick:-1,receive:p=>p.status},{
    subscribe(fn){send=fn;return ()=>closed++},
    requestSnapshot(){requests++},
    onInvalid(){invalid++}
  })
  assert.equal(requests,1)
  for(const status of ['applied','gap','gap','invalid'])send({status})
  assert.equal(requests,2)
  assert.equal(invalid,1)
  binding.resync()
  binding.dispose()
  binding.dispose()
  binding.resync()
  assert.equal(requests,3)
  assert.equal(closed,1)
})
