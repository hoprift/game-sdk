// A game supplies only its room adapter. Hoprift owns the UI, identity and API.
;(() => {
    const origin = new URL(document.currentScript.src).origin
    function mount(game, adapter, options = window.hopriftGame?.manifest) {
        const local=['http://127.0.0.1:5189','http://localhost:5189'].includes(origin)
        const limit=id=>id==='apex'?6:id==='riptide'?4:id==='castaway' && local?6:id==='toypanic' && local?9:0
        const capacity=limit(game)
        const multiplayer=capacity>0 && (options===undefined ||
            (options?.playerMode===undefined || options.playerMode==='multiplayer') && options?.maxPlayers===capacity)
        const validSize=(id,size)=>Number.isSafeInteger(size) && size>0 && size<=limit(id)
        if (document.getElementById('hoprift-social')) return
        const frame = document.createElement('iframe')
        frame.id = 'hoprift-social'
        frame.title = 'Hoprift Social'
        frame.allow = 'clipboard-write; microphone ' + origin + '; autoplay ' + origin
        frame.src = origin + '/social.html'
        frame.popover = 'manual'
        frame.style.cssText = 'position:fixed;inset:auto 12px 12px auto;margin:0;padding:0;border:0;background:transparent;z-index:2147483647;color-scheme:normal'
        function size(open, members = 0) {
            const width = 138 + 15 * Math.min(6, Math.max(0, members || 0))
            frame.style.width = open ? 'min(440px,100vw)' : `min(${width}px,100vw)`
            frame.style.height = open ? '100dvh' : '58px'
            frame.style.right = open ? '0' : 'max(4px, env(safe-area-inset-right))'
            frame.style.bottom = open ? '0' : 'max(4px, env(safe-area-inset-bottom))'
            frame.style.pointerEvents = 'auto'
            if (open) document.exitPointerLock?.()
            else if (document.activeElement === frame) frame.blur()
        }
        size(false)
        // A modal game lobby makes its siblings inert. Keep the live iframe inside it.
        let playing = false
        let stopKeys
        let positionTimer
        function voiceControls(joined,nearby){
            if(joined && !stopKeys)stopKeys=adapter.bindVoiceKeys?.(action=>post({type:'voiceKey',action}))
            if(!joined){stopKeys?.();stopKeys=undefined}
            if(joined && nearby && positionTimer===undefined){
                positionTimer=window.setInterval(()=>{
                    const p=active && last && adapter.voicePosition?.()
                    if(p)post({type:'position',launch:last,xyz:[p.x,p.y,p.z]})
                    else post({type:'position'})
                },200)
            }
            if(!joined || !nearby){window.clearInterval(positionTimer);positionTimer=undefined}
        }
        let liveMic = false
        let muteButton
        function showMic() {
            if (!playing || !liveMic) {
                muteButton?.remove()
                muteButton = undefined
                return
            }
            if (muteButton) return
            muteButton = document.createElement('button')
            muteButton.type = 'button'
            muteButton.textContent = 'Mic on · Mute'
            muteButton.style.cssText = 'position:fixed;top:max(8px,env(safe-area-inset-top));left:50%;transform:translateX(-50%);z-index:2147483647;border:2px solid #161519;border-radius:22px;padding:9px 14px;background:#8ff0dc;color:#161519;font:bold 14px system-ui;cursor:pointer'
            muteButton.onclick = () => post({type:'mute'})
            document.body.append(muteButton)
        }
        function dock(records=[]) {
            const parent = [...document.querySelectorAll('dialog:modal')].at(-1) || document.body
            // Online matches keep running behind the local pause dialog.
            const hide = document.body.dataset.gameState === 'playing' && parent === document.body
            if (hide !== playing) {
                playing = hide
                showMic()
                frame.style.visibility = playing ? 'hidden' : 'visible'
                frame.inert = playing
                if (playing) {
                    size(false)
                    if (frame.isConnected) post({type:'close'})
                }
            }
            // A retry can close and reopen the same modal within one task.
            // Restore the iframe above it even when its DOM parent did not change.
            if (frame.parentNode !== parent || records.some(r=>r.target===parent && r.attributeName==='open')) {
                if (frame.hidePopover && frame.matches(':popover-open')) frame.hidePopover()
                if (frame.parentNode !== parent) {
                    if (frame.isConnected && parent.moveBefore) parent.moveBefore(frame, null)
                    else parent.append(frame)
                }
            }
            if (frame.showPopover && !frame.matches(':popover-open')) frame.showPopover()
        }
        const post = data => frame.contentWindow.postMessage({channel:'hoprift', ...data}, origin)
        let active, last, published, seat, navigating=false, ready=false
        const seatKey='hoprift.seat.'+game
        window.addEventListener('pagehide',()=>{
            if(!active || !seat || navigating)return
            try {
                sessionStorage.setItem(seatKey,JSON.stringify({launch:last,seat,until:Date.now()+20000}))
            } catch { /* The published room is still available for a normal join. */ }
        })
        function takeSeat(launch){
            try {
                const saved=JSON.parse(sessionStorage.getItem(seatKey))
                sessionStorage.removeItem(seatKey)
                if(saved?.launch===launch && saved.until>Date.now())return saved.seat
            } catch { /* Storage disabled. */ }
        }
        async function navigate(url,launch) {
            if(navigating)return
            navigating=true
            if(await window.hopriftStorage?.flush?.()===false){
                navigating=false
                post({type:'blocked',launch})
                return
            }
            adapter.leave()
            location.assign(url)
        }
        frame.onload = () => post({type:'init',game,
            playerMode:multiplayer?'multiplayer':'singleplayer',maxPlayers:multiplayer?capacity:1})
        window.addEventListener('message', e => {
            if (e.source !== frame.contentWindow || e.origin !== origin || e.data?.channel !== 'hoprift') return
            const m = e.data
            if (m.type === 'mic') {
                voiceControls(m.joined===true,m.nearby===true)
                liveMic = m.live === true
                showMic()
                return
            }
            if (m.type === 'panel') {
                if (playing && m.open) post({type:'close'})
                size(!playing && m.open, m.members)
                if (!ready) {
                    ready = true
                    adapter.socialReady?.(() => { if (!playing) post({type:'open'}) })
                }
            }
            if (m.type === 'profile' && window.hopriftGame)
                window.hopriftGame.player=Object.freeze({name:m.name,avatar:m.avatar})
            if (m.type === 'lobby' && (multiplayer || m.manual===true)) void navigate(origin+'/#games')
            if (!multiplayer) return
            if (m.type === 'switch' && validSize(m.game,m.size) && m.launch)
                void navigate(origin + '/?play=' + m.game,m.launch)
            if (m.type === 'retry' && !active && last===m.launch) last=null
            if (m.type === 'leave') {
                last = null
                if (!active) return
                active = null
                adapter.leave()
            }
            if (m.type !== 'match' || m.game !== game || !m.launch || !validSize(game,m.size)) return
            if (last === m.launch) {
                if (active && active.size !== m.size) {
                    active.size = m.size
                    adapter.resize?.(m.size)
                }
                if (active && published && !m.room) post({type:'room',launch:last,room:published})
                return
            }
            if (!m.host && !m.room) return
            last = m.launch
            published = null
            seat=undefined
            let connected=false
            const match = {
                // Reloads must join the published room instead of creating a second one.
                name:m.name, host:m.host && !m.room, size:m.size, room:m.room,
                resumeToken:m.room ? takeSeat(m.launch) : undefined,
                joined(token) {
                    if(active!==match)return
                    if(token)seat=token
                    if(connected)return
                    connected=true
                    post({type:'joined',launch:m.launch})
                },
                failed() {
                    if(active!==match)return
                    active=null
                    post({type:'join_failed',launch:m.launch})
                },
                ready(room) {
                    if (active !== match || published || !m.host) return
                    published = room
                    match.joined()
                    post({type:'room',launch:m.launch,room})
                },
                end() {
                    if (active !== match) return
                    active = null
                    post({type:'ended',launch:m.launch})
                }
            }
            active = match
            try { Promise.resolve(adapter.enter(match)).catch(match.failed) }
            catch { match.failed() }
        })
        window.addEventListener('keydown', e => {
            if (playing || e.code !== 'F4' || e.altKey || e.ctrlKey || e.metaKey || e.repeat) return
            e.preventDefault()
            post({type:'toggle'})
        },true)
        new MutationObserver(dock).observe(document.body,{attributes:true,attributeFilter:['data-game-state']})
        dock()
        new MutationObserver(dock).observe(document.body,{subtree:true,attributes:true,attributeFilter:['open']})
    }
    window.HopriftSocial = {mount}
})()
