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
