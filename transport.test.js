import test from 'node:test'
import assert from 'node:assert/strict'
import {snapshotCodec,snapshotSender,snapshotReceiver,replicaRoom,replicaView,sendPartyPacket,parsePartyMessage} from './transport.js'

const {encodeSnapshot,decodeSnapshot}=snapshotCodec(value=>{
  if(!Array.isArray(value.items)||!Array.isArray(value.events))throw Error('schema')
  return value
},['events'])
const initial={items:[{id:'fruit',quantity:1}],events:['sound']}
const next={items:[{id:'fruit',quantity:2},{id:'pear'}],events:['sound']}

test('sparse edits preserve repeated impulses, deletions and prior frames',()=>{
  const {packet,baseline}=encodeSnapshot(next,initial)
  assert.deepEqual(packet,[1,{items:[2,0,{quantity:2},1,[-1,{id:'pear'}]],events:[1,0,'sound']}])
  assert.deepEqual(decodeSnapshot(packet,initial),baseline)
  assert.equal(initial.items[0].quantity,1)
  assert.deepEqual(decodeSnapshot([1,{}],next).events,[])
  assert.deepEqual(decodeSnapshot([1,{items:[1,0,{quantity:[]}]}],next).items,[{id:'fruit'}])
  assert.throws(()=>decodeSnapshot([1,{items:[1000000]}],next))
  assert.throws(()=>decodeSnapshot([0,{items:[]}]))
  assert.throws(()=>decodeSnapshot([1,{}]))
  assert.throws(()=>decodeSnapshot([1,{items:[1,2,0]}],next))
})

test('reset and reconnect recover missed deltas without consuming events under load',()=>{
  const sender=snapshotSender(encodeSnapshot)
  let requests=0
  const receiver=snapshotReceiver(decodeSnapshot,()=>{requests++;sender.reset()})
  const frames=[]
  const socket={readyState:1,bufferedAmount:200000,send:text=>frames.push(JSON.parse(text))}
  sender.send(socket,()=>assert.fail('stalled'))
  socket.bufferedAmount=0
  for(const frame of [initial,next,initial,next])sender.send(socket,()=>frame)
  assert.deepEqual(receiver.read(frames[0]),initial)
  assert.equal(receiver.read(frames[2]),undefined)
  assert.equal(receiver.read(frames[3]),undefined)
  assert.equal(requests,1)
  assert.deepEqual(receiver.latest,initial)
  sender.send(socket,()=>next)
  assert.equal(frames[4].packet[0],0)
  assert.deepEqual(receiver.read(frames[4]),next)
  assert.equal(receiver.read(frames[0]),undefined)
  sender.send({...socket},()=>initial)
  assert.equal(frames[5].packet[0],0)
  receiver.reset()
  assert.deepEqual(receiver.read({packet:[0,initial]}),initial)
})

class Channel extends EventTarget {
  readyState=1
  bufferedAmount=0
  sent=[]
  send(text){this.sent.push(text)}
  close(code){this.code=code;this.readyState=3;this.dispatchEvent(new Event('close'))}
  push(data){this.dispatchEvent(new MessageEvent('message',{data}))}
}
test('room checks membership on admission, write and resync',()=>{
  const a=new Channel(), b=new Channel(), c=new Channel()
  const members=new Set([a,b])
  let tick=0
  const room=replicaRoom({snapshot:()=>({tick}),publish:t=>({tick:tick=t})},s=>members.has(s))
  assert.throws(()=>room.join(c))
  room.join(a);room.publish(10)
  room.join(b)
  assert.deepEqual(a.sent,b.sent)
  members.delete(b)
  b.push('snapshot')
  assert.equal(b.code,1008)
  a.push('write')
  assert.equal(a.code,1008)
  room.publish(11)
  assert.equal(a.sent.length,1)
  room.dispose()
})
test('view discards old interpolation state and disposes listeners',()=>{
  const view=replicaView(()=>({tick:-1,receive(n){this.tick=n;return 'applied'},sample(){return this.tick}}))
  const old=new Channel(),current=new Channel()
  view.connect(old)
  old.push('200')
  assert.equal(view.sample(),200)
  view.connect(current)
  old.push('201')
  assert.equal(view.tick,-1)
  current.push('4')
  assert.equal(view.tick,4)
  view.dispose()
  current.push('5')
  assert.equal(view.tick,-1)
})
test('wire helpers preserve encoder and bandwidth telemetry',()=>{
  const ws=new Channel()
  assert.ok(sendPartyPacket(ws,{input:2},JSON.stringify))
  ws.bufferedAmount=2049
  assert.equal(sendPartyPacket(ws,0,JSON.stringify,2048),false)
  let received
  assert.deepEqual(parsePartyMessage({receive:v=>received=v},{data:ws.sent[0]}),{input:2})
  assert.equal(received,ws.sent[0])
})
