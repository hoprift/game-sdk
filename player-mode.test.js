import test from 'node:test'
import assert from 'node:assert/strict'
import {runInNewContext} from 'node:vm'
import {readFileSync} from 'node:fs'
import {createRegistry,createPreviewGame,createCreatorGame,initGame,roomCapacity} from './game.js'

test('project intent cannot grant online capabilities or additional seats',()=>{
    for(const playerMode of [undefined,'singleplayer','multiplayer']){
        const preview=createPreviewGame({projectId:'apex',playerMode})
        assert.equal(preview.playerMode,playerMode??'singleplayer')
        assert.equal(preview.manifest.playerMode,'singleplayer')
        assert.equal(preview.manifest.maxPlayers,1)
        assert.equal(preview.supports('multiplayer'),false)
        assert.equal(preview.supports('social'),false)
    }
    assert.throws(()=>createPreviewGame({projectId:'x',playerMode:null}))
    const entry={id:'apex',version:'1',playerMode:'multiplayer',maxPlayers:6}
    assert.throws(()=>createCreatorGame(entry))
    assert.throws(()=>createCreatorGame({...entry,maxPlayers:1}))
    assert.throws(()=>createCreatorGame({...entry,playerMode:'singleplayer'}))
})

test('registry preserves known legacy limits and rejects ambiguous registrations',()=>{
    const register=(id,maxPlayers,playerMode)=>createRegistry().register({id,maxPlayers,playerMode,version:'1'})
    assert.equal(register('project',1).playerMode,'singleplayer')
    for(const [id,count] of [['apex',6],['riptide',4],['castaway',6],['toypanic',9]]){
        assert.equal(register(id,count).playerMode,'multiplayer')
        assert.equal(roomCapacity(id,register(id,1)),0)
        assert.equal(roomCapacity(id,register(id,count+1,'multiplayer')),0)
    }
    assert.throws(()=>register('project',2))
    assert.throws(()=>register('project',1,'solo'))
    assert.equal(roomCapacity('project',register('project',2,'multiplayer')),0)
})

test('unknown origins and catalog entries cannot opt into rooms',async t=>{
    globalThis.location={origin:'https://example.invalid'}
    t.after(()=>delete globalThis.location)
    for(const game of ['other','apex']){
        const manifest={id:game,version:'1',playerMode:'multiplayer',maxPlayers:6,
            permissions:['player','social','storage','settings','cloud','progress']}
        await assert.rejects(initGame({game,origin:location.origin,manifest}),/Unsupported multiplayer/)
    }
    await assert.rejects(initGame({game:'other',origin:location.origin}),/Trusted/)
})

function bridge(options){
    const origin='https://hoprift.com'
    const events=[],listeners={}
    const frame={style:{},contentWindow:{postMessage:m=>events.push(m.type)}}
    const window={addEventListener:(key,handler)=>listeners[key]=handler,hopriftGame:{}}
    const document={currentScript:{src:origin+'/hoprift-social.js'},getElementById(){},createElement:()=>frame,
        querySelectorAll:()=>[],body:{dataset:{},append(){}}}
    runInNewContext(readFileSync('hoprift-social.js','utf8'),{window,document,URL,
        MutationObserver:class{observe(){}},location:{assign:()=>events.push('navigate')}})
    window.HopriftSocial.mount('riptide',{enter:()=>events.push('enter'),resize:()=>events.push('resize'),
        leave:()=>events.push('leave'),socialReady:()=>events.push('social')},options)
    frame.onload()
    const send=(type,size)=>listeners.message({origin,source:frame.contentWindow,
        data:{channel:'hoprift',type,game:'riptide',launch:'abc',host:true,size}})
    send('panel')
    return {events,send}
}

test('solo and conflicting bridge settings retain friends but suppress party traffic',async()=>{
    for(const options of [{playerMode:'singleplayer',maxPlayers:1},{playerMode:'multiplayer',maxPlayers:5}]){
        const {send,events}=bridge(options)
        for(const type of ['match','retry','switch','leave','lobby'])send(type,2)
        await Promise.resolve()
        assert.deepEqual(events,['init','social'])
    }
})

test('legacy and explicit multiplayer check size before entering and resizing',()=>{
    for(const options of [undefined,{maxPlayers:4},{playerMode:'multiplayer',maxPlayers:4}]){
        const {send,events}=bridge(options)
        for(const size of [undefined,0,1.5,'2',5,4,5,3])send('match',size)
        assert.deepEqual(events,['init','social','enter','resize'])
    }
})
