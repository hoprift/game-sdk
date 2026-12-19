import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {createRegistry,createCreatorGame,createPreviewGame,openGame,sdkVersion,standaloneGame} from './game.js'

const project={id:'apex',version:'42',maxPlayers:1,permissions:['storage']}
function replaceGlobal(t,key,value){
    const old=Object.getOwnPropertyDescriptor(globalThis,key)
    Object.defineProperty(globalThis,key,{configurable:true,value})
    t.after(()=>old?Object.defineProperty(globalThis,key,old):delete globalThis[key])
}

test('one screen update drives lifecycle and social visibility',async t=>{
    const dataset={}
    replaceGlobal(t,'document',{body:{dataset}})
    const game=await openGame('apex')
    const events=[]
    game.lifecycle.subscribe(({event})=>events.push(event))
    for(const event of ['menu','load','start','pause','start','restart','end','menu']){
        game.screen(event)
        const visible=['start','restart'].includes(event)?'playing':event==='pause'?'paused':'menu'
        assert.equal(dataset.gameState,visible)
    }
    assert.deepEqual(events,['ready','load','start','pause','resume','restart','end'])
})

test('party replacement closes the old match and reports failures once',async t=>{
    let adapter
    replaceGlobal(t,'hopriftGame',{mount(value){adapter=value}})
    const {party}=await openGame('riptide')
    const log=[]
    party.mount({
        busy:()=>false,
        enter(match){assert.equal(party.match,match);log.push(match.name)},
        leave(){party.close()}
    })
    adapter.leave()
    adapter.enter({name:'one',end:()=>log.push('left')})
    adapter.enter({name:'two',failed:()=>log.push('failed')})
    party.close(true)
    party.close(true)
    adapter.leave()
    assert.equal(party.match,null)
    assert.deepEqual(log,['one','left','two','failed'])
})

test('unavailable storage never reports a successful preference write',async t=>{
    const denied=()=>{throw Error('disabled')}
    replaceGlobal(t,'localStorage',{getItem:denied,setItem:denied})
    const {values}=await openGame('apex')
    assert.equal(values.get('apex-laps'),null)
    assert.equal(values.set('apex-laps',2),false)
})
test('registry snapshots host grants, checks version and isolates duplicate ids',()=>{
    assert.equal(sdkVersion,JSON.parse(readFileSync('package.json')).version)
    const registry=createRegistry()
    const entry=registry.register({...project,minSdk:sdkVersion})
    assert.equal(registry.get(project.id),entry)
    assert.deepEqual(registry.list(),[entry])
    assert.throws(()=>entry.permissions.push('cloud'))
    assert.throws(()=>registry.register(project),/Duplicate/)
    for(const minSdk of ['0.1.0','1.4.1','2.0.0','1.4'])
        assert.throws(()=>createCreatorGame({...project,minSdk}),/version/)
    for(const maxPlayers of [0,-1,1.5,2])
        assert.throws(()=>createCreatorGame({...project,maxPlayers}))
})

test('creator permissions restrict actual methods even for a built-in id',()=>{
    for(const permission of ['cloud','social','settings','submitResult'])
        assert.throws(()=>createCreatorGame({...project,permissions:[permission]}))
    const game=createCreatorGame({...project,permissions:[]})
    for(const key of ['storage','settings','saveSlot','progress','player','mount']){
        assert.equal(key in game,false)
        assert.equal(game.supports(key),false)
    }
    assert.equal(game.supports('saves'),false)
    assert.equal(game.supports('lifecycle'),true)
    assert.equal(standaloneGame('apex').manifest.maxPlayers,6)
    assert.equal(standaloneGame('riptide').manifest.maxPlayers,4)
})

test('lifecycle deduplicates state changes and detaches observers',()=>{
    const game=createCreatorGame(project)
    const {report,subscribe}=game.lifecycle
    const events=[]
    const off=subscribe(({event})=>events.push(event))
    for(const name of ['ready','start','start','pause','start','end','start','restart'])report(name)
    off()
    report('end')
    subscribe(()=>events.push('disposed'))
    game.dispose()
    report('load')
    assert.deepEqual(events,['ready','start','pause','resume','end','restart','restart'])
})

test('legacy saves migrate once, reset in place and preserve old and future data',()=>{
    const game=createPreviewGame({projectId:'test'})
    const {storage}=game
    storage.setItem('lap','1')
    storage.setItem('lap.v3','50')
    const slot=game.saveSlot({key:'lap',version:2,defaults:0,validate:Number.isInteger,
        migrate:(value,from)=>value+from+1})
    assert.equal(slot.read(),4)
    assert.equal(slot.read(),4)
    assert.equal(storage.getItem('lap.v2'),'4')
    assert.throws(()=>slot.write(null))
    slot.reset()
    assert.equal(slot.read(),0)
    assert.equal(storage.getItem('lap'),'1')
    assert.equal(storage.getItem('lap.v3'),'50')
    game.dispose()
    assert.throws(()=>slot.read(),/disposed/)
})

test('failed migrations leave source and destination untouched',()=>{
    const game=createCreatorGame(project)
    game.storage.setItem('car','{}')
    const slot=game.saveSlot({key:'car',version:1,defaults:{},migrate:()=>null,validate:Boolean})
    assert.throws(()=>slot.read())
    assert.equal(game.storage.getItem('car'),'{}')
    assert.equal(game.storage.getItem('car.v1'),null)
})
