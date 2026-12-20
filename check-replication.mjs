import {WebSocketServer} from '../castaway/node_modules/ws/wrapper.mjs'
import {createReplicaHost,createReplicaClient} from '../Studio/node_modules/@kern/runtime/index.js'
import {replicaRoom,replicaView} from './transport.js'
import {once} from 'node:events'
import {setTimeout as wait} from 'node:timers/promises'
import assert from 'node:assert/strict'

// Optional integration check with installed sibling dependencies. A loopback
// fixture simulates an already verified seat. No production service is contacted.
const server=new WebSocketServer({host:'127.0.0.1',port:0})
await once(server,'listening')
const host=createReplicaHost('room')
const seats=new Set()
const room=replicaRoom({
  publish:tick=>host.publish(tick,{car:{position:[tick,0,0]}}),
  snapshot:host.snapshot
},socket=>seats.has(socket))
server.on('connection',socket=>{
  seats.add(socket)
  socket.once('close',()=>seats.delete(socket))
  const send=socket.send.bind(socket)
  socket.send=text=>{if(JSON.parse(text).tick!==2)send(text)}
  room.join(socket)
})
const view=replicaView(()=>createReplicaClient('room'))
async function connect(){
  const socket=new WebSocket('ws://127.0.0.1:'+server.address().port)
  await once(socket,'open')
  view.connect(socket)
  return socket
}
async function at(tick){
  for(let i=0;i<200&&view.tick!==tick;i++)await wait(20)
  assert.equal(view.tick,tick)
}
try{
  const client=await connect()
  room.publish(0);await at(0)
  room.publish(1);await at(1)
  assert.equal(view.sample(.5).car.position[0],.5)
  room.publish(2);room.publish(3);await at(3)
  assert.equal(view.sample().car.position[0],3)
  client.close()
  await once(client,'close')
  room.publish(4)
  const resumed=await connect()
  await at(4)
  seats.clear()
  const closed=once(resumed,'close')
  room.publish(5)
  assert.equal((await closed)[0].code,1008)
  assert.equal(view.tick,4)
  console.log('Passed WebSocket interpolation, missing delta, rejoin and seat revocation')
}finally{
  view.dispose()
  room.dispose()
  for(const client of server.clients)client.terminate()
  server.close()
}
