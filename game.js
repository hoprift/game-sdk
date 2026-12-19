import { cloudStorage } from './storage.js'
import { settingsFor } from './settings.js'
export { standaloneSettings, hotkeys, inputCode, keyLabel, commonSettings } from './settings.js'
import { gameOrigins, localOrigins } from './hosts.js'

export const Hoprift = {init:initGame}

export function createPreviewGame({projectId}) {
    if(typeof projectId!=='string' || !projectId.trim())throw new TypeError('Preview requires a projectId')
    let items=new Map(), revision=0
    function active(){
        if(!items)throw Error('Preview disposed')
        return items
    }
    return {
        game:projectId,
        get settings(){return settingsFor(this.storage,projectId)},
        player:Object.freeze({name:'Preview',avatar:''}),
        storage:{
            getItem(key){return active().get(String(key))??null},
            setItem(key,value){
                key=String(key)
                value=String(value)
                if(active().get(key)===value)return
                items.set(key,value)
                revision++
            }
        },
        async progress(){
            return {
                state:Object.fromEntries(active()),revision,
                inventory:[],achievements:[],stats:{played:0,wins:0,best:null}
            }
        },
        dispose(){items=null}
    }
}

export async function initGame(options) {
    if(typeof options==='string')options={game:options==='racing'?'apex':options==='shooter'?'riptide':options}
    let {game,origin=gameOrigins[game],localOrigin=localOrigins[game],lobby='https://hoprift.ahsmus.com',localLobby='http://127.0.0.1:5189'}=options
    const local=location.origin===localOrigin
    if(!local && location.origin!==origin) return null
    if(local) lobby=localLobby
    const boot=local ? globalThis.hopriftBoot : undefined
    function warning(message){
        const id='hoprift-save-status'
        if(!message) return document.getElementById(id)?.remove()
        const el=document.getElementById(id)??document.createElement('div')
        el.id=id
        el.setAttribute('role','status')
        el.style.cssText='position:fixed;bottom:12px;left:12px;z-index:2147483647;background:#171421;color:white;padding:10px;font:14px system-ui'
        el.textContent=message
        document.body.append(el)
    }
    async function progress(data){
        const res=await fetch('/hoprift/progress',{
            method:data?'PUT':'GET',cache:'no-store',redirect:'error',
            headers:{'X-Hoprift-SDK':'1','Content-Type':'application/json',...(boot && {'X-Hoprift-Tab':boot.nonce})},
            body:JSON.stringify(data),signal:AbortSignal.timeout(15000)
        })
        if(res.status===401||res.status===403)location.replace(lobby)
        if(res.status===409&&data)return null
        if(!res.ok)throw Error('Cloud save unavailable. Retrying…')
        return res.json()
    }
    if(!local || boot){
        let checking=false
        const check=async()=>{
            if(checking)return
            checking=true
            try{
                if(boot)return await progress()
                const r=await fetch('/hoprift/session',{cache:'no-store',redirect:'error',signal:AbortSignal.timeout(20000)})
                if(r.status===401||r.status===403) location.replace(lobby)
            }catch{ /* Temporary outage. The next check validates the session again. */ }
            finally{checking=false}
        }
        setInterval(check,30000)
        addEventListener('pageshow',e=>{if(e.persisted)void check()})
        document.addEventListener('visibilitychange',()=>{if(!document.hidden)void check()})
        let initial, disk
        try {disk=localStorage} catch { /* Storage may be disabled. */ }
        try {initial=boot?.progress ?? await progress()}
        catch {warning('Cloud unavailable. Keep this tab open until synced.')}
        const storage=cloudStorage(game,initial,progress,warning,disk)
        globalThis.hopriftStorage=storage
        addEventListener('online',storage.flush)
    }
    const adapter={}
    let mounted=false
    const sdk={
        game, lobby, storage:globalThis.hopriftStorage??localStorage,
        get settings(){return settingsFor(this.storage,game)},
        progress:()=>progress(),
        async returnToLobby(){
            if(await this.storage.flush?.()===false)return
            location.assign(lobby+'/#games')
        },
        on(event,handler){
            const key=event==='join'?'enter':event
            if(!['enter','leave','resize','socialReady'].includes(key))throw Error('Unknown game event')
            adapter[key]=handler
            if(adapter.enter && adapter.leave)this.mount(adapter)
            return this
        },
        mount(handlers){
            Object.assign(adapter,handlers)
            if(mounted)return
            mounted=true
            const script=document.createElement('script')
            script.src=lobby+'/hoprift-social.js'
            script.onload=()=>window.HopriftSocial.mount(game,adapter)
            script.onerror=()=>{script.remove();mounted=false;setTimeout(()=>this.mount(adapter),5000)}
            document.head.append(script)
        }
    }
    return globalThis.hopriftGame=sdk
}
