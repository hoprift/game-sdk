import {test} from 'node:test'
import assert from 'node:assert/strict'
import {setTimeout as sleep} from 'node:timers/promises'
import {applyEvent,followParty,readEvents,retryDelay} from './live.js'

const party={id:'p',game:null,messages:[{id:1}]}
const state={party,invites:[],blocked:[]}
const frame=(id,event,data)=>`event: ${event}\nid: ${id}\ndata: ${JSON.stringify(data)}\n\n`
/** A response that stays open until the client aborts it, like fetch. */
function stream(signal){
    let controller
    signal.addEventListener('abort',()=>controller.error(signal.reason))
    const body=new ReadableStream({start(c){controller=c}})
    const encoder=new TextEncoder()
    return {response:new Response(body),send:text=>controller.enqueue(encoder.encode(text))}
}
async function until(check){
    for(let i=0;i<200&&!check();i++)await sleep(5)
    assert.ok(check())
}
/** Locks that hand over in order, like tabs of one browser. */
function lockManager(){
    let tail=Promise.resolve()
    return {request(_,{signal},run){
        const mine=tail.then(()=>{if(!signal.aborted)return run()})
        tail=mine.catch(()=>{})
        return mine
    }}
}

test('changes merge into the snapshot',()=>{
    assert.equal(applyEvent(undefined,{event:'snapshot',data:state}),state)
    const next=applyEvent(state,{event:'change',data:{party:{game:'apex',added:[{id:2}]}}})
    assert.deepEqual(next.party,{id:'p',game:'apex',messages:[{id:1},{id:2}]})
    assert.equal(state.party.game,null,'the old state is untouched')
    assert.equal(applyEvent(next,{event:'change',data:{party:null}}).party,null)
    const other={id:'q',game:null,messages:[]}
    assert.deepEqual(applyEvent(state,{event:'change',data:{party:other}}).party,other)
    assert.deepEqual(applyEvent(state,{event:'change',data:{invites:[1]}}),{...state,invites:[1]})
    assert.equal(applyEvent(undefined,{event:'change',data:{}}),undefined)
    const many=Array.from({length:50},(_,id)=>({id}))
    assert.equal(applyEvent({party:{id:'p',messages:many}},{event:'change',data:{party:{added:[{id:50}]}}}).party.messages.length,50)
})
test('events survive arbitrary chunk borders',async()=>{
    const bytes=new TextEncoder().encode(frame(1,'snapshot',{name:'Zoë'})+':\n\n'+frame(2,'change',{a:1}))
    const body=new ReadableStream({start(c){for(const byte of bytes)c.enqueue(Uint8Array.of(byte));c.close()}})
    const events=[]
    for await(const event of readEvents(body))events.push(event)
    assert.deepEqual(events,[{event:'snapshot',id:1,data:{name:'Zoë'}},{event:'alive'},{event:'change',id:2,data:{a:1}}])
})
test('retries grow, stay bounded and are spread',()=>{
    assert.deepEqual([1,2,3,9].map(n=>retryDelay(n,1)),[2000,4000,8000,30000])
    assert.equal(retryDelay(1,0),1000)
})
test('a missing number reconnects and starts from a new snapshot',async()=>{
    const streams=[]
    const seen=[]
    const stop=followParty({code:'gap',locks:null,open:async signal=>{streams.push(stream(signal));return streams.at(-1).response},update:s=>seen.push(s),live(){}})
    await until(()=>streams.length)
    streams[0].send(frame(1,'snapshot',state))
    await until(()=>seen.length===1)
    streams[0].send(frame(3,'change',{party:{game:'apex'}}))
    await until(()=>streams.length===2)
    assert.equal(seen.length,1,'an incomplete state is never shown')
    streams[1].send(frame(1,'snapshot',{...state,invites:[7]}))
    await until(()=>seen.length===2)
    assert.deepEqual(seen[1].invites,[7])
    stop()
})
test('one tab connects, the others follow and one takes over',async()=>{
    const locks=lockManager()
    const streams=[]
    const open=async signal=>{const s=stream(signal);streams.push(s);return s.response}
    const tabs=[0,1].map(()=>({states:[],live:[]}))
    const stops=[]
    for(const tab of tabs){
        stops.push(followParty({code:'tabs',locks,open,update:s=>tab.states.push(s),live:on=>tab.live.push(on)}))
        await sleep(10)
    }
    streams[0].send(frame(1,'snapshot',state))
    await until(()=>tabs.every(tab=>tab.states.length===1&&tab.live.at(-1)))
    assert.equal(streams.length,1)
    stops[0]()
    await until(()=>streams.length===2)
    streams[1].send(frame(1,'snapshot',{...state,invites:[1]}))
    await until(()=>tabs[1].states.length===2)
    assert.equal(tabs[0].states.length,1)
    stops[1]()
})
test('without a stream the caller keeps polling',async()=>{
    const live=[]
    let calls=0
    const stop=followParty({code:'old',locks:null,open:async()=>{calls++;return new Response(null,{status:404})},update(){},live:on=>live.push(on)})
    await until(()=>live.length)
    await sleep(50)
    assert.deepEqual([live,calls],[[false],1])
    stop()
})
