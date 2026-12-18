// Keep a synchronous game-facing cache. Only replay locally edited keys on revision conflicts.
export function cloudStorage(game, initial, request, report) {
    let {state,revision} = initial
    let pending = new Map(), saving, retry, delay=1000
    const prefix = game==='apex' ? 'apex-' : game+'.'
    async function write() {
        while (pending.size) {
            const sent=new Map(pending)
            const result=await request({state:{...state},revision})
            if (result===null) {
                const fresh=await request()
                revision=fresh.revision
                state=fresh.state
                for(const [key,value] of pending) state[key]=value
                throw Error('Save changed on another device. Retrying…')
            }
            revision=result.revision
            for(const [key,value] of sent) if(pending.get(key)===value) pending.delete(key)
        }
        delay=1000
        report('')
    }
    function flush(){
        if(saving) return saving
        clearTimeout(retry)
        saving=write().catch(error=>{
            report(error.message)
            retry=setTimeout(flush,delay)
            delay=Math.min(30000,delay*2)
            return false
        }).finally(()=>{saving=undefined})
        return saving
    }
    return {
        flush,
        getItem(key){return Object.hasOwn(state,key)&&typeof state[key]==='string'?state[key]:null},
        setItem(key,value){
            if(!key.startsWith(prefix)||state[key]===String(value))return
            state[key]=String(value)
            pending.set(key,state[key])
            void flush()
        }
    }
}
