import {defineMultiplayer,createGameRoom,joinGameRoom} from './rooms.js'
import {WebSocketServer} from '../castaway/node_modules/ws/wrapper.mjs'
import * as Kern from '../Studio/node_modules/@kern/runtime/index.js'
import {randomUUID} from 'node:crypto'
import {once} from 'node:events'
import {setTimeout as delay} from 'node:timers/promises'
import assert from 'node:assert/strict'

// Trusted fixture, outside the generated worker. The game is a first-to-four race.
const rules=defineMultiplayer({id:'sprint',maxPlayers:2,mode:'versus',points:4,fields:{attributes:['speed']}})
const server=new WebSocketServer({host:'127.0.0.1',port:0,maxPayload:256})
await once(server,'listening')
const tickets=new Map(), seats=new Map(), positions={}
const room=createGameRoom(Kern,rules,{
  room:'track',
  authorize:socket=>seats.get(socket),
  simulate({inputs}){
    const entities={},awards={}
    for(const [id,pad] of Object.entries(inputs)){
      positions[id]=(positions[id]??0)+pad.y
      entities[id]={position:[0,0,positions[id]],attributes:{speed:pad.y,private:123}}
      if(pad.y>0)awards[id]=1
    }
    return {entities,awards}
  }
})
server.on('connection',socket=>{
  const id=tickets.get(socket.protocol)
  if(!id)return socket.close(1008)
  tickets.delete(socket.protocol)
  seats.set(socket,id)
  socket.once('close',()=>seats.delete(socket))
  try{room.attach(socket)}catch{socket.close(1008)}
})
const invites=[]
function player(id){
  return joinGameRoom(Kern,rules,{room:'track',invite:(room,game)=>invites.push([room,game]),
    async dial(){
      const ticket=randomUUID()
      tickets.set(ticket,id)
      const ws=new WebSocket('ws://127.0.0.1:'+server.address().port,ticket)
      await once(ws,'open')
      return ws
    }
  })
}
const a=player('a'),b=player('b'),c=player('c')
async function until(predicate){
  for(let i=0;i<200&&!predicate();i++)await delay(20)
  assert.ok(predicate())
}
try{
  await a.join()
  room.step()
  await until(()=>a.status==='waiting')
  a.invite()
  assert.deepEqual(invites,[['track','sprint']])
  await b.join()
  room.step()
  await until(()=>a.status==='playing'&&b.status==='playing')
  await c.join()
  await until(()=>c.status==='offline')
  assert.deepEqual(a.sample().a.attributes,{speed:0})
  room.step()
  await until(()=>b.state.tick===2)
  const first=[...seats.keys()].find(ws=>seats.get(ws)==='a')
  let read=once(first,'message')
  a.input({x:0,y:1})
  await read
  room.step()
  await until(()=>b.state.tick===3)
  assert.equal(b.sample(2.5).a.position[2],.5)
  first.terminate()
  await until(()=>a.status==='reconnecting')
  room.step()
  await until(()=>a.status==='playing')
  assert.equal(a.player,'a')
  const resumed=[...seats.keys()].find(ws=>seats.get(ws)==='a')
  read=once(resumed,'message')
  a.input({x:0,y:1})
  await read
  for(let i=0;i<3;i++)room.step()
  await until(()=>b.status==='ended')
  assert.equal(b.state.winner,'a')
  assert.equal(b.state.scores.a,4)
  assert.equal(b.state.scores.b,0)
  console.log('Passed authenticated seats, invite, capacity, interpolation, reconnect and server victory')
}finally{
  for(const client of [a,b,c])client.leave()
  room.dispose()
  for(const client of server.clients)client.terminate()
  server.close()
}
