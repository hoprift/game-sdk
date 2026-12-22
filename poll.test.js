import {test} from 'node:test'
import assert from 'node:assert/strict'
import {pollDelay} from './poll.js'

const idle={open:false,embedded:false,party:false,hidden:false,failures:0}
test('active parties stay responsive while idle and hidden clients back off',()=>{
    assert.equal(pollDelay({...idle,party:true}),2500)
    assert.equal(pollDelay({...idle,open:true}),2500)
    assert.equal(pollDelay({...idle,embedded:true}),8000)
    assert.equal(pollDelay(idle),15000)
    assert.equal(pollDelay({...idle,party:true,hidden:true}),5000)
    assert.equal(pollDelay({...idle,open:true,hidden:true}),30000)
})
test('a live stream leaves only the friend list of an open panel to polling',()=>{
    const live={...idle,live:true}
    assert.equal(pollDelay({...live,party:true}),120000)
    assert.equal(pollDelay({...live,open:true}),10000)
    assert.equal(pollDelay({...live,open:true,hidden:true}),120000)
    assert.ok(pollDelay({...live,failures:1},1)<=5000,'failures keep their own schedule')
})
test('failures back off with jitter and never exceed the presence window',()=>{
    const delays=[1,2,3,4,50].map(failures=>pollDelay({...idle,party:true,failures},1))
    assert.deepEqual(delays,[5000,10000,20000,30000,30000])
    assert.equal(pollDelay({...idle,failures:1},0),3750)
    for(const hidden of [true,false])for(const failures of [0,1,9])assert.ok(pollDelay({...idle,hidden,failures},1)<45000)
})
