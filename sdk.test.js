import test from 'node:test'
import assert from 'node:assert/strict'
import {cloudStorage} from './storage.js'
import {progress} from './server.js'

test('revision conflicts retain remote data and replay only edited keys', async()=>{
    const writes=[]
    const store=cloudStorage('apex',{revision:1,state:{'apex-car':'old'}},async data=>{
        if(!data)return {revision:2,state:{'apex-car':'remote'}}
        writes.push(data)
        return writes.length===1 ? null : {revision:3}
    },()=>{})
    store.setItem('riptide.name','foreign')
    store.setItem('apex-name','Pilot')
    assert.equal(await store.flush(),false)
    await store.flush()
    assert.deepEqual(writes.at(-1),{revision:2,state:{'apex-car':'remote','apex-name':'Pilot'}})
})
test('write in flight preserves newer settings', async()=>{
    const writes=[]
    const store=cloudStorage('riptide',{state:{},revision:0},async body=>{
        writes.push(body)
        return {revision:body.revision+1}
    },()=>{})
    store.setItem('riptide.name','A')
    store.setItem('riptide.name','B')
    await store.flush()
    assert.equal(writes.length,2)
    assert.equal(writes[1].state['riptide.name'],'B')
    assert.equal(writes[1].revision,1)
})
test('middleware accepts only same-origin writes and keeps game credentials on the server', async t=>{
    const mock=t.mock.method(globalThis,'fetch',async (url,options)=>{
        assert.equal(url,'https://api.example/test/progress')
        assert.equal(options.headers.Authorization,'Bearer key')
        assert.equal(options.headers['X-Game-Session'],'session')
        assert.equal(options.method,'PUT')
        return Response.json({revision:2})
    })
    const write=origin=>progress(new Request('https://game.example/hoprift/progress',{
        method:'PUT',body:'{}',headers:{origin,'Content-Type':'application/json','X-Hoprift-SDK':'1'}
    }),'https://api.example/test/','key','session')
    assert.equal((await write('https://other.example')).status,403)
    assert.equal(mock.mock.callCount(),0)
    const result=await write('https://game.example')
    assert.deepEqual(await result.json(),{revision:2})
    assert.equal(result.headers.get('X-Game-Session'),null)
    assert.equal(result.headers.get('Cache-Control'),'private, no-store')
})

function memoryDisk(){
    const items=new Map()
    return {
        get length(){return items.size},
        key:i=>[...items.keys()][i],
        getItem:key=>items.get(key)??null,
        setItem:(key,value)=>items.set(key,value),
        removeItem:key=>items.delete(key)
    }
}
test('offline start loads the server revision before replaying local edits',async()=>{
    let online=false, body
    const store=cloudStorage('apex',null,async data=>{
        if(!online)throw Error('offline')
        if(!data)return {state:{'apex-car':'remote'},revision:7,owner:'alice'}
        body=data
        return {revision:8}
    },()=>{},memoryDisk())
    store.setItem('apex-mode','action')
    assert.equal(await store.flush(),false)
    online=true
    await store.flush()
    assert.deepEqual(body,{state:{'apex-mode':'action','apex-car':'remote'},owner:'alice',revision:7})
})
test('queued changes survive reload and stay isolated by account and game',async t=>{
    t.mock.timers.enable({apis:['setTimeout']})
    const disk=memoryDisk()
    const initial={state:{},revision:1,owner:'alice'}
    const offline=async()=>{throw Error('offline')}
    const store=cloudStorage('riptide',initial,offline,()=>{},disk)
    store.setItem('riptide.name','Pilot')
    assert.equal(await store.flush(),false)
    assert.equal(disk.length,1)
    for(const [game,owner] of [['apex','alice'],['riptide','bob']]){
        const other=cloudStorage(game,{...initial,owner},offline,()=>{},disk)
        assert.equal(other.getItem('riptide.name'),null)
        assert.equal(disk.length,1)
    }
    const writes=[]
    const restored=cloudStorage('riptide',{...initial,revision:3},async data=>{
        writes.push(data)
        return {revision:4}
    },()=>{},disk)
    assert.equal(restored.getItem('riptide.name'),'Pilot')
    await restored.flush()
    assert.deepEqual(writes,[{owner:'alice',revision:3,state:{'riptide.name':'Pilot'}}])
    assert.equal(disk.length,0)
})
test('a conflict after switching accounts never sends edits to the new account',async t=>{
    t.mock.timers.enable({apis:['setTimeout']})
    const sent=[]
    const store=cloudStorage('apex',{state:{},owner:'a',revision:0},async body=>{
        if(!body)return {owner:'b',revision:1,state:{}}
        sent.push(body.owner)
        return null
    },()=>{},memoryDisk())
    store.setItem('apex-car','blue')
    assert.equal(await store.flush(),false)
    assert.equal(await store.flush(),false)
    assert.deepEqual(sent,['a','a'])
})

test('short IDs use the configured origin and mount once when both handlers exist',async t=>{
    const {Hoprift}=await import('./game.js')
    const scripts=[]
    for(const key of ['location','localStorage','document','hopriftGame','window']){
        const original=Object.getOwnPropertyDescriptor(globalThis,key)
        t.after(()=>{
            if(original)Object.defineProperty(globalThis,key,original)
            else delete globalThis[key]
        })
    }
    globalThis.location={origin:'https://example.invalid'}
    assert.equal(await Hoprift.init('racing'),null)
    globalThis.location.origin='http://127.0.0.1:5192'
    globalThis.localStorage=memoryDisk()
    globalThis.document={createElement:()=>({}),head:{append:script=>scripts.push(script)}}
    let adapter
    globalThis.window={HopriftSocial:{mount:(game,handlers)=>{assert.equal(game,'apex');adapter=handlers}}}
    const sdk=await Hoprift.init('racing')
    const join=()=>{}
    sdk.on('join',join)
    assert.equal(scripts.length,0)
    sdk.on('leave',()=>{}).on('resize',()=>{})
    assert.equal(scripts.length,1)
    assert.equal(scripts[0].src,'http://127.0.0.1:5189/hoprift-social.js')
    scripts[0].onload()
    assert.equal(adapter.enter,join)
})
