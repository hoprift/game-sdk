import test from 'node:test'
import assert from 'node:assert/strict'
import {gameSession,partyConnection,loadGame,settingsMenu,standaloneSettings,captureBinding} from './game.js'
import {cloudStorage} from './storage.js'

test('headless menu derives fields, binds numeric selects and resets only aliases',()=>{
    const preferences=standaloneSettings('apex').create({
        display:{cap:true},general:{showFps:true},looks:{color:{default:'red'}}
    })
    const menu=settingsMenu({preferences,aliases:{display:'graphics',general:'graphics'},extra:{looks:[{key:'preview'}]}})
    assert.deepEqual(menu.fields.map(f=>f.type),['select','checkbox'])
    const field={id:'cap',type:'select-one'}
    menu.bind(field)
    field.value='60'
    field.oninput()
    assert.equal(preferences.values.cap,60)
    menu.select('looks')
    assert.equal(menu.fields.at(-1).key,'preview')
    preferences.values.color='green'
    menu.reset('graphics')
    assert.equal(preferences.values.cap,0)
    assert.equal(preferences.values.color,'green')
    assert.throws(()=>menu.select('unknown'))
})
test('capture ignores repeats, cancels and maps mouse buttons',()=>{
    const result=[]
    const event={preventDefault(){},stopImmediatePropagation(){}}
    for(const input of [{repeat:true,code:'KeyW'},{code:'Escape'},{type:'mousedown',button:2}])
        captureBinding({...event,...input},()=>result.push('cancel'),code=>result.push(code))
    assert.deepEqual(result,['cancel','Mouse2'])
})
test('connection ignores obsolete callbacks, expires handshakes and cancels retries',t=>{
    t.mock.timers.enable({apis:['setTimeout','setInterval']})
    const original=globalThis.WebSocket
    class Socket {static OPEN=1;readyState=1;close(){this.onclose?.({code:1000})}}
    globalThis.WebSocket=Socket
    t.after(()=>{globalThis.WebSocket=original})
    const link=partyConnection({attempts:1,delay:()=>10})
    let lost=0,messages=0,pings=0,resumes=0,expired=0
    const dial=()=>link.connect('ws://localhost',{timeout:100,interval:25,open(){},ping(){pings++},
        message(){messages++},disconnect(){lost++}})
    const old=dial(),ws=dial()
    old.onmessage({})
    ws.onopen()
    ws.onmessage({})
    link.accepted()
    t.mock.timers.tick(100)
    assert.equal(lost,0)
    assert.ok(pings>1)
    assert.equal(messages,1)
    dial()
    t.mock.timers.tick(100)
    assert.equal(lost,1)
    const retry=()=>link.reconnect(()=>resumes++,()=>expired++)
    retry()
    t.mock.timers.tick(10)
    retry()
    assert.equal(resumes,1)
    assert.equal(expired,1)
    link.close()
    retry()
    link.close()
    t.mock.timers.tick(100)
    assert.equal(resumes,1)
})
test('session caches its promise, exposes local status and reports startup failures',async()=>{
    const session=gameSession('castaway')
    assert.equal(session(),session())
    assert.equal((await session()).cloud.status,'local')
    const events=[]
    await assert.rejects(loadGame(async()=>{throw Error('offline')},{onStatus:s=>events.push(s)}))
    assert.deepEqual(events,['loading','error'])
})
test('cloud observers follow writes through a failed flush and recovery',async()=>{
    const states=[]
    let online=false
    const storage=cloudStorage('apex',{state:{},revision:1},async()=>{
        if(!online)throw Error('offline')
        return {revision:2}
    },()=>{})
    const stop=storage.subscribe(s=>states.push(s))
    storage.setItem('apex-save','1')
    assert.equal(await storage.flush(),false)
    online=true
    await storage.flush()
    stop()
    assert.deepEqual(states,['saving','retrying','saving','synced'])
})
