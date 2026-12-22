export function applyEvent<T>(state:T|undefined,event:{event?:string,data?:unknown}):T|undefined
export function readEvents(body:ReadableStream<Uint8Array>):AsyncGenerator<{event:string,id?:number,data?:unknown}>
export function retryDelay(failures:number,random?:number):number
export function followParty<T>(options:{
    code:string
    open(signal:AbortSignal):Promise<Response>
    update(state:T):void
    live(active:boolean):void
    locks?:LockManager
    channel?:(name:string)=>BroadcastChannel
}):()=>void
