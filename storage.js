// Keep a synchronous game-facing cache. Only replay locally edited keys on revision conflicts.
export function cloudStorage(game, initial, request, report, disk) {
    let state={}, revision, owner, journal
    const pending = new Map()
    let saving, retry, delay=1000
    const prefix = game==='apex' ? 'apex-' : game+'.'
    function persist(key,value){
        if(!journal)return
        try {
            const path=journal+key
            if(pending.has(key))disk.setItem(path,value)
            else if(disk.getItem(path)===value)disk.removeItem(path)
        } catch { report('Local storage unavailable. Keep this tab open until synced.') }
    }
    function load(fresh){
        if(owner && owner!==fresh.owner)throw Error('Account changed. Reopen the game.')
        if(!journal && disk && fresh.owner){
            journal='hoprift.pending.'+game+'.'+fresh.owner+'.'
            try {
                for(let i=0;i<disk.length;i++){
                    const path=disk.key(i)
                    if(!path?.startsWith(journal+prefix))continue
                    const key=path.slice(journal.length)
                    const value=disk.getItem(path)
                    if(value!==null && !pending.has(key))
                        pending.set(key,value)
                }
            } catch { report('Could not restore local changes.') }
            for(const [key,value] of pending)persist(key,value)
        }
        owner=fresh.owner
        revision=fresh.revision
        state={...fresh.state,...Object.fromEntries(pending)}
    }
    async function write() {
        if(revision===undefined)load(await request())
        while (pending.size) {
            const sent=new Map(pending)
            const result=await request({state:{...state},revision,...(owner && {owner})})
            if (result===null) {
                load(await request())
                throw Error('Save changed on another device. Retrying…')
            }
            revision=result.revision
            for(const [key,value] of sent) if(pending.get(key)===value){
                pending.delete(key)
                persist(key,value)
            }
        }
        delay=1000
        report('')
    }
    function flush(){
        if(saving) return saving
        clearTimeout(retry)
        retry=undefined
        saving=write().catch(error=>{
            report(error.message)
            retry=setTimeout(flush,delay)
            delay=Math.min(30000,delay*2)
            return false
        }).finally(()=>{
            saving=undefined
            if(!retry && pending.size)void flush()
        })
        return saving
    }
    if(initial)load(initial)
    if(!initial || pending.size)void flush()
    return {
        flush,
        getItem(key){return Object.hasOwn(state,key)&&typeof state[key]==='string'?state[key]:null},
        setItem(key,value){
            if(!key.startsWith(prefix)||state[key]===String(value))return
            state[key]=String(value)
            pending.set(key,state[key])
            persist(key,state[key])
            void flush()
        }
    }
}
