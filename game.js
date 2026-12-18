import { cloudStorage } from './storage.js'

export async function initGame({game,origin,localOrigin,lobby='https://hoprift.ahsmus.com',localLobby='http://127.0.0.1:5189'}) {
    const local=location.origin===localOrigin
    if(!local && location.origin!==origin) return null
    if(local) lobby=localLobby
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
            headers:{'X-Hoprift-SDK':'1','Content-Type':'application/json'},
            body:JSON.stringify(data),signal:AbortSignal.timeout(15000)
        })
        if(res.status===401||res.status===403)location.replace(lobby)
        if(res.status===409&&data)return null
        if(!res.ok)throw Error('Cloud save unavailable. Retrying…')
        return res.json()
    }
    if(!local){
        let checking=false
        const check=async()=>{
            if(checking)return
            checking=true
            try{
                const r=await fetch('/hoprift/session',{cache:'no-store',redirect:'error',signal:AbortSignal.timeout(20000)})
                if(r.status!==204) location.replace(lobby)
            }catch{location.replace(lobby)}
            finally{checking=false}
        }
        setInterval(check,30000)
        addEventListener('pageshow',e=>{if(e.persisted)void check()})
        document.addEventListener('visibilitychange',()=>{if(!document.hidden)void check()})
        try {
            const initial=await progress()
            globalThis.hopriftStorage=cloudStorage(game,initial,progress,warning)
        }catch{
            warning('Cloud save unavailable. Using local settings until reload.')
        }
    }
    const sdk={
        game, lobby, storage:globalThis.hopriftStorage??localStorage,
        progress:()=>progress(),
        async returnToLobby(){
            if(await this.storage.flush?.()===false)return
            location.assign(lobby+'/#games')
        },
        mount(adapter){
            const script=document.createElement('script')
            script.src=lobby+'/hoprift-social.js'
            script.onload=()=>window.HopriftSocial.mount(game,adapter)
            script.onerror=()=>{script.remove();setTimeout(()=>this.mount(adapter),5000)}
            document.head.append(script)
        }
    }
    return globalThis.hopriftGame=sdk
}
