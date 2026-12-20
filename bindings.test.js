import test from 'node:test'
import assert from 'node:assert/strict'
import {bindingsPanel} from './bindings.js'
import {hotkeys} from './settings.js'

test('keyboard panel swaps alternate keys, honours resets and releases listeners',()=>{
    const ownerDocument={createElement(){
        return {ownerDocument,children:[],classList:{add(){},remove(){}},
            append(child){this.children.push(child)},replaceChildren(){this.children=[]}}
    }}
    const root=ownerDocument.createElement(),dialog=new EventTarget()
    const keys=hotkeys({move:['KeyW','ArrowUp'],jump:'Space'})
    let map=structuredClone(keys.default),writes=0
    const panel=bindingsPanel({root,dialog,keys,bindings:()=>map,save(){writes++}})
    const key=(code,fields={})=>dialog.dispatchEvent(Object.assign(new Event('keydown'),{code,...fields}))
    panel.draw()
    const primary=root.children[0].children[1]
    primary.onclick()
    root.children[0].children[2].onclick()
    assert.equal(primary.textContent,'W')
    key('KeyS',{ctrlKey:true})
    key('Space',{repeat:true})
    assert.equal(writes,0)
    key('Space')
    assert.deepEqual(map,{move:['KeyW','Space'],jump:'ArrowUp'})
    assert.equal(writes,1)
    map=structuredClone(keys.default)
    panel.draw()
    const jump=root.children[1].children[1]
    jump.onclick()
    key('Escape')
    key('KeyZ')
    jump.onclick()
    dialog.dispatchEvent(new Event('close'))
    key('KeyZ')
    assert.equal(writes,1)
    jump.onclick()
    key('KeyZ')
    assert.equal(map.jump,'KeyZ')
    root.children[1].children[1].onclick()
    panel.dispose()
    key('KeyA')
    assert.equal(writes,2)
    assert.equal(root.children.length,0)
})
