import {test} from 'node:test'
import assert from 'node:assert/strict'
import {componentStore,createEffects,lapHistory,modePlatform} from './game.js'

function storage(){
  const data=new Map()
  return {getItem:key=>data.get(key)??null,setItem:(key,value)=>data.set(key,value)}
}
test('slot migration, dirty checks, conflict resolution and stale writer rejection',async()=>{
  const disk=storage(),key='game.room-1.host'
  disk.setItem(key,JSON.stringify({version:1,state:{wood:2}}))
  const options={storage:disk,key,version:2,migrate:(state,from)=>({stock:state.wood,from}),validate:s=>Number.isSafeInteger(s.stock)}
  const a=componentStore(options),b=componentStore(options)
  assert.deepEqual(a.read(),{stock:2,from:1})
  const c=componentStore({...options,resolve:(local,current,prior)=>({stock:current.stock+local.stock-prior.stock})})
  assert.equal(a.write({stock:3}),true)
  assert.equal(a.write({stock:3}),false)
  assert.throws(()=>b.write({stock:4}),/conflict/)
  c.write({stock:4})
  assert.deepEqual(b.read(),{stock:5})
  assert.throws(()=>a.write({stock:3}),/conflict/)
  assert.throws(()=>b.write({stock:-Infinity}),/Invalid/)
  assert.throws(()=>componentStore({...options,version:1}).read(),/Unsupported/)
})
test('subscription coalesces changes, commits on detach and retries a failed cloud flush',async()=>{
  let fire,stopped=false,saves=0,attempts=0
  const stream=componentStore({storage:storage(),key:'x',version:1,sync:async()=>++attempts>1})
  const dispose=stream.bind({
    save:()=>({tick:++saves}),
    subscribe(cb){fire=cb;return ()=>{stopped=true}}
  })
  fire();fire()
  dispose()
  assert.equal(stopped,true)
  assert.equal(saves,1)
  assert.deepEqual(stream.read(),{tick:1})
  assert.ok(await stream.flush())
  assert.equal(attempts,2)
})
test('a late acknowledgement cannot clear more recent changes',async()=>{
  let ack
  const stream=componentStore({storage:storage(),key:'y',version:1,sync:()=>new Promise(resolve=>{ack=resolve})})
  stream.write({tick:1})
  const pending=stream.flush()
  stream.write({tick:2})
  ack(true)
  await pending
  const next=stream.flush()
  ack(false)
  assert.equal(await next,false)
})
test('weather, spatial attenuation, movement and impacts dispatch independent effects',()=>{
  const cues=[],particles=[],weather=[]
  const fx=createEffects({range:10,stride:1,
    materialReaction:(id,type,strength)=>({audio:{cue:id+'.'+type,gain:strength,pitch:1},vfx:{kind:'dust',colors:[],count:1}}),
    play:e=>cues.push(e),emit:e=>particles.push(e),ambience:e=>weather.push(e)
  })
  fx.listener({position:[1,0,1]})
  fx.event({type:'impact',material:'wood',position:[6,0,1]})
  assert.equal(cues[0].pan,1)
  assert.equal(cues[0].gain,.25)
  fx.event({type:'break',material:'glass',position:[-20,0,0]})
  for(const grounded of [false,true,true])fx.update({grounded,speed:5,dt:.1,material:'sand',weather:'rain'})
  assert.deepEqual(cues.map(c=>c.cue),['wood.impact','sand.step'])
  assert.equal(particles.length,3)
  assert.equal(weather.length,1)
  assert.throws(()=>fx.listener({position:[0,1,NaN]}),/position/)
})
test('lap history preserves existing frame format and validates track length',()=>{
  const disk=storage()
  const history=lapHistory(()=>null,'race-',()=>disk)
  const lap={type:'blue',length:40,time:2,frames:[Array(10).fill(0),[2000,...Array(9).fill(1)]]}
  history.saveGhost('test',false,lap)
  assert.deepEqual(history.loadGhost('test',false,40,2),lap)
  assert.equal(history.loadGhost('test',false,42,2),undefined)
})
test('late cloud status never mutates a closed game session',async()=>{
  let done
  const sdk={supports:()=>true,saveSlot:()=>({write(){}})}
  const game=modePlatform(sdk,{modes:['solo'],key:String,defaultMode:'solo',modeOf:s=>s.mode,
    sync:()=>new Promise(resolve=>{done??=resolve}),report(){}})
  game.save({mode:'solo'})
  game.close()
  done(true)
  await Promise.resolve()
  assert.equal(game.cloudSynced,false)
})
