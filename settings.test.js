import {test} from 'node:test'
import assert from 'node:assert/strict'
import {hotkeys,inputCode,createPreviewGame} from './game.js'
import {settingsFor} from './settings.js'
import {cloudStorage} from './storage.js'

test('custom categories, events, validation, reset and reload',()=>{
    const preview=createPreviewGame({projectId:'demo'})
    const create=()=>preview.settings.create({display:{graphics:true,cap:false},camera:{zoom:{default:2,min:1,max:4}}})
    const s=create(),events=[]
    s.onChange((_,keys)=>events.push(keys))
    s.set('graphics','high')
    s.set('zoom',3)
    assert.throws(()=>s.set('zoom',5))
    assert.deepEqual(create().values,{graphics:'high',zoom:3})
    s.reset('camera')
    assert.deepEqual(create().values,{graphics:'high',zoom:2})
    assert.deepEqual(events,[['graphics'],['zoom'],['zoom']])
})

test('old bindings reserve occupied keys, wheel cannot be swapped onto held action',()=>{
    const keys=hotkeys({KeyW:'KeyW',KeyG:'KeyG',next:'WheelUp'},{held:['KeyW'],fallback:['KeyH']})
    const map=keys.restore({KeyW:'KeyG'})
    assert.equal(map.KeyG,'KeyH')
    assert.equal(keys.bind(map,'next','KeyG'),false)
    assert.equal(keys.bind(map,'KeyW','WheelUp'),false)
    assert.equal(keys.bind(map,'KeyW',inputCode({type:'mousedown',button:2})),'assigned')
    assert.equal(keys.action(map,'Mouse2'),'KeyW')
    const multi=hotkeys({gas:['KeyW','ArrowUp'],brake:['KeyS','ArrowDown']})
    const alt=multi.restore()
    assert.equal(multi.bind(alt,'brake','KeyW',1),'swapped')
    assert.deepEqual(alt.gas,['ArrowDown','ArrowUp'])
    assert.equal(multi.action(alt,'KeyW'),'brake')
})

test('two game saves share edited fields, preserve existing differences and ignore unsupported caps',async()=>{
    const settings={},states={apex:{'apex-old':JSON.stringify({graphics:'high',sound:false,cap:45})},
        riptide:{'riptide.old':JSON.stringify({graphics:'low',cap:'60',custom:true})}}
    const connect=game=>{
        const storage=cloudStorage(game,{revision:0,state:states[game],settings},async data=>{
            Object.assign(settings,data.settings)
            states[game]=data.state
            return {revision:data.revision+1}
        },()=>{})
        return {storage,api:settingsFor(storage,game)}
    }
    const apex=connect('apex')
    const race=apex.api.create({display:{graphics:true,cap:true,sound:{shared:'muted',default:true,encode:v=>!v,decode:v=>!v}}},{key:'apex-old'})
    await apex.storage.flush()
    assert.deepEqual(settings,{graphics:'high',muted:true,cap:45})
    const load=()=>{
        const {storage,api}=connect('riptide')
        return {storage,profile:api.create({display:{graphics:true,muted:true,custom:{default:false},
            cap:{shared:'cap',options:['0','60'],default:'0',decode:String,encode:Number}}},{key:'riptide.old'})}
    }
    const {storage,profile}=load()
    assert.deepEqual(profile.values,{graphics:'low',muted:true,custom:true,cap:'60'})
    profile.set('custom',false)
    await storage.flush()
    assert.equal(settings.cap,45)
    race.set('sound',true)
    race.set('graphics','ultra')
    race.set('cap',0)
    await apex.storage.flush()
    const next=load().profile
    assert.equal(next.values.muted,false)
    assert.equal(next.values.cap,'0')
    assert.equal(next.values.graphics,'low')
    next.override('graphics',false)
    assert.equal(next.values.graphics,'ultra')
    assert.deepEqual(Object.keys(states.apex),['apex-old'])
})
