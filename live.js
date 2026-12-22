// Party state from the event stream of the API. One tab per account holds the connection and shares it.
// Without a stream, for example with an older API, the caller keeps polling.
const quiet=40000

/** Applies one numbered event. Returns undefined if the state is unknown and has to be loaded again. */
export function applyEvent(state,{event,data}){
    if(event==='snapshot')return data
    if(event!=='change'||!state)return
    const next={...state,...data}
    if(!data.party)return next
    const {added,...party}=data.party
    // A complete party starts with its ID. Everything else changes the current one.
    if(party.id)return {...next,party}
    if(!state.party)return
    // The server keeps 50 messages.
    const messages=[...(state.party.messages??[]),...(added??[])].slice(-50)
    return {...next,party:{...state.party,...party,messages}}
}

/** Splits a text/event-stream body into events. */
export async function* readEvents(body){
    const reader=body.pipeThrough(new TextDecoderStream()).getReader()
    let text=''
    try{
        for(;;){
            const {value,done}=await reader.read()
            if(done)return
            text+=value
            let end
            while((end=text.indexOf('\n\n'))>=0){
                const block=text.slice(0,end)
                text=text.slice(end+2)
                const event={}
                for(const line of block.split('\n')){
                    const at=line.indexOf(':')
                    if(at>0)event[line.slice(0,at)]=line.slice(at+1).trimStart()
                }
                yield event.data?{event:event.event,id:Number(event.id),data:JSON.parse(event.data)}:{event:'alive'}
            }
        }
    }finally{void reader.cancel().catch(()=>{})}
}

export const retryDelay=(failures,random=Math.random())=>Math.round(Math.min(30000,1000*2**Math.min(failures,5))*(.5+random/2))

/**
 * open(signal) returns the response of the stream. update(state) receives every new state,
 * live(boolean) tells whether polling can rest.
 */
export function followParty({code,open,update,live,locks=globalThis.navigator?.locks,channel=name=>new BroadcastChannel(name)}){
    const controller=new AbortController()
    const {signal}=controller
    const name='hoprift.party.'+code
    const tabs=typeof BroadcastChannel==='undefined'?null:channel(name)
    let leading=false,state,watchdog
    const report=(next)=>{
        // Another tab may close at any time. Silence means that polling has to take over.
        clearTimeout(watchdog)
        if(next)watchdog=setTimeout(()=>live(false),quiet)
        live(next)
    }
    if(tabs)tabs.onmessage=({data})=>{
        if(leading){
            if(data.type==='hello'&&state)tabs.postMessage({type:'state',state})
            return
        }
        if(data.type==='state')update(data.state)
        if(data.type==='state'||data.type==='alive')report(true)
        if(data.type==='down')report(false)
    }
    async function connect(){
        const attempt=new AbortController()
        const stop=()=>attempt.abort()
        signal.addEventListener('abort',stop)
        let silence=setTimeout(stop,quiet)
        try{
            const response=await open(attempt.signal)
            // An API without this route answers 404. Asking again soon would not change that.
            if(response.status===404)return 'missing'
            if(!response.ok||!response.body)return 'failed'
            let expected=1
            for await(const event of readEvents(response.body)){
                clearTimeout(silence)
                silence=setTimeout(stop,quiet)
                if(event.event!=='alive'){
                    if(event.id!==expected++)return 'lost'
                    state=applyEvent(state,event)
                    if(!state)return 'lost'
                    update(state)
                    tabs?.postMessage({type:'state',state})
                }else tabs?.postMessage({type:'alive'})
                report(true)
            }
            return 'lost'
        }catch{return 'failed'}
        finally{
            clearTimeout(silence)
            signal.removeEventListener('abort',stop)
            attempt.abort()
        }
    }
    const pause=ms=>new Promise(done=>{
        const finish=()=>{clearTimeout(timer);globalThis.removeEventListener?.('online',finish);signal.removeEventListener('abort',finish);done()}
        const timer=setTimeout(finish,ms)
        globalThis.addEventListener?.('online',finish)
        signal.addEventListener('abort',finish)
    })
    async function lead(){
        leading=true
        let failures=0
        while(!signal.aborted){
            const result=await connect()
            if(signal.aborted)break
            state=undefined
            report(false)
            tabs?.postMessage({type:'down'})
            failures=result==='lost'?0:failures+1
            await pause(result==='missing'?300000:retryDelay(failures))
        }
        leading=false
    }
    if(locks&&tabs){
        tabs.postMessage({type:'hello'})
        locks.request(name,{signal},lead).catch(()=>{})
    }else void lead()
    return()=>{
        controller.abort()
        clearTimeout(watchdog)
        tabs?.close()
    }
}
