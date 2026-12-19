import test from 'node:test'
import assert from 'node:assert/strict'
import {cloudStorage} from './storage.js'
import {progress} from './server.js'
import {createPreviewGame} from './game.js'

function isolatePreview(t){
    const accesses=[]
    for(const key of ['fetch','XMLHttpRequest','WebSocket','navigator','localStorage','sessionStorage',
        'indexedDB','caches','document','location','hopriftStorage','hopriftBoot','hopriftGame','HopriftSocial']){
        const original=Object.getOwnPropertyDescriptor(globalThis,key)
        function forbidden(){
            accesses.push(key)
            assert.fail('Unexpected preview access to '+key)
        }
        Object.defineProperty(globalThis,key,{configurable:true,get:forbidden,set:forbidden})
        t.after(()=>{
            if(original)Object.defineProperty(globalThis,key,original)
            else delete globalThis[key]
        })
    }
    // Also catch accesses swallowed by a fallback.
    t.after(()=>assert.deepEqual(accesses,[]))
}

test('parallel previews of the same project have private profiles, saves and snapshots',async t=>{
    isolatePreview(t)
    const a=createPreviewGame({projectId:'apex'})
    const b=createPreviewGame({projectId:'apex'})
    assert.notEqual(a.player,b.player)
    assert.ok(Object.isFrozen(a.player))
    for(const key of ['mount','on','returnToLobby','launch','submitResult'])assert.equal(key in a,false)
    a.storage.setItem('score','12')
    a.storage.setItem('score','12')
    assert.equal(b.storage.getItem('score'),null)
    b.storage.setItem('score','4')
    const [first,second]=await Promise.all([a.progress(),b.progress()])
    assert.equal(first.revision,1)
    assert.deepEqual(second.state,{score:'4'})
    first.state.score='0'
    first.inventory.push('item')
    first.stats.played++
    assert.deepEqual(await a.progress(),{
        state:{score:'12'},revision:1,inventory:[],achievements:[],stats:{played:0,wins:0,best:null}
    })
    a.dispose()
    assert.equal(b.storage.getItem('score'),'4')
    b.dispose()
})

test('rounds reuse storage, switching projects retires even retained handles',async t=>{
    isolatePreview(t)
    for(const projectId of ['', ' ', undefined, 1])assert.throws(()=>createPreviewGame({projectId}),TypeError)
    const preview=createPreviewGame({projectId:'legacy-42'})
    const {storage,progress}=preview
    function startRound(){
        storage.setItem('round',String(Number(storage.getItem('round'))+1))
    }
    startRound()
    startRound()
    assert.deepEqual(await progress().then(p=>p.state),{round:'2'})
    preview.dispose()
    preview.dispose()
    const next=createPreviewGame({projectId:'other'})
    assert.equal(next.game,'other')
    assert.throws(()=>storage.getItem('round'),/disposed/)
    assert.throws(()=>storage.setItem('round','3'),/disposed/)
    await assert.rejects(progress(),/disposed/)
    assert.equal(next.storage.getItem('round'),null)
    assert.equal((await next.progress()).revision,0)
    next.dispose()
})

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
    let joined=0
    const join=()=>joined++
    sdk.on('join',join)
    assert.equal(scripts.length,0)
    sdk.on('leave',()=>{}).on('resize',()=>{})
    assert.equal(scripts.length,1)
    assert.equal(scripts[0].src,'http://127.0.0.1:5189/hoprift-social.js')
    scripts[0].onload()
    adapter.enter({size:7})
    adapter.enter({size:2})
    assert.equal(joined,1)
})
