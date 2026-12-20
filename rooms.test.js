import {test} from 'node:test'
import assert from 'node:assert/strict'
import {defineMultiplayer,createGameRoom,joinGameRoom} from './rooms.js'
import {roomCapacity} from './runtime.js'

const rules={id:'sprint',maxPlayers:2}
class Peer extends EventTarget {
  readyState=1
  bufferedAmount=0
  send(data){this.frame=JSON.parse(data)}
  close(code){this.code=code;this.readyState=3;this.dispatchEvent(new Event('close'))}
  push(data){this.dispatchEvent(new MessageEvent('message',{data:JSON.stringify(data)}))}
}
const kern={createReplicaHost(){
  let packet
  return {publish(tick){return packet={tick}},snapshot(){return packet}}
}}
const auth=new WeakMap()
function peer(id){const ws=new Peer();auth.set(ws,id);return ws}
function channel(overrides,simulate=()=>({entities:{}})){
  return createGameRoom(kern,{...rules,...overrides},{room:'track',authorize:s=>auth.get(s),simulate})
}
test('local definition cannot grant production capacity or client authority',()=>{
  const plan=defineMultiplayer({...rules,fields:{inventory:['key']}})
  assert.equal(roomCapacity(plan.id,plan),0)
  assert.ok(Object.isFrozen(plan.fields.inventory))
  for(const options of [{authority:'client'},{maxPlayers:17},{fields:{custom:['key']}},{minPlayers:3}]){
    assert.throws(()=>defineMultiplayer({...rules,...options}))
  }
})
test('unverified, revoked and over-capacity seats cannot observe later states',()=>{
  const room=channel({})
  const a=peer('a'),b=peer('b')
  assert.throws(()=>room.attach(new Peer()))
  room.attach(a);room.attach(b)
  assert.throws(()=>room.attach(peer('c')))
  assert.equal(room.step().phase,'playing')
  auth.delete(b)
  room.step()
  assert.equal(b.code,1008)
  assert.equal(b.frame.state.tick,1)
  room.dispose()
})
test('server strips claims and computes shared victory from trusted simulation',()=>{
  const room=channel({points:2},({inputs})=>{
    assert.deepEqual(inputs.a,{x:0,y:1,actions:0})
    return {entities:{},awards:{a:1,b:1}}
  })
  const a=peer('a')
  room.attach(a);room.attach(peer('b'))
  a.push({x:0,y:1,winner:'a',score:999,id:'b'})
  assert.equal(room.step().winner,'team')
  assert.deepEqual(room.state().scores,{a:1,b:1})
  room.dispose()
})
test('expired seat frees a waiting room, replacement cancels old connection',()=>{
  const room=channel({reconnectSeconds:1,joinInProgress:false})
  const a=peer('a')
  room.attach(a);a.close()
  for(let i=0;i<61;i++)room.step()
  const b=peer('b')
  room.attach(b);room.attach(peer('c'));room.step()
  room.attach(peer('b'))
  assert.equal(b.code,4001)
  assert.throws(()=>room.attach(peer('a')))
  room.dispose()
})
test('leave invalidates an in-flight dial',async()=>{
  const ws=peer('a')
  const view=joinGameRoom(kern,rules,{room:'x',dial:async()=>ws,invite(){}})
  const promise=view.join()
  view.leave()
  await promise
  assert.equal(ws.readyState,3)
  assert.equal(view.status,'idle')
})
