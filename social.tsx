import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import type { hopriftGame, GameId } from './hoprift.ts'
import { PlayerAvatar } from './player-avatar.tsx'
import './social.css'
import {bindVoiceKeys} from './voice-keys.js'
import {partyVoice,silent,type VoiceState} from './voice.ts'
import {roomCapacity,type PlayerMode} from './runtime.js'
import {pollDelay} from './poll.js'
import {followParty} from './live.js'

type Api = Parameters<typeof hopriftGame>[1]
type Person = { name: string; code: string; online?: boolean; playing?: GameId; joinFailed?: boolean }
type Friend = Person & { accepted: boolean; incoming: boolean }
type Party = {
    proximityVoice?: boolean
    launch: string | null; recent: boolean; lobby: boolean
    id: string; leader: string; members: Person[]; game: GameId | null; room: string | null
}
type Snapshot = { party: Party | null; invites: { id: string; name: string }[]; blocked?: Person[] }
const titles = { apex: 'Apex Rush', riptide: 'Riptide', castaway: 'Castaway', toypanic: 'Toy Panic' }
const castawayAvailable = ['http://127.0.0.1:5189','http://localhost:5189','https://hoprift.com'].includes(location.origin)
const toyAvailable = ['http://127.0.0.1:5189','http://localhost:5189'].includes(location.origin)
const available = (Object.keys(titles) as GameId[]).filter(id => id === 'toypanic' ? toyAvailable : id !== 'castaway' || castawayAvailable)
const invitation = new URLSearchParams(location.search).get('group')
export const group = invitation && /^[a-f0-9]{32}$/.test(invitation) ? invitation : null

export function FriendSearch({api, friends, invite}: {
    api: Api; friends: Friend[]; invite: (code: string) => Promise<void>
}) {
    const [results, setResults] = useState<Person[]>()
    const [error, setError] = useState('')
    const [busy, setBusy] = useState(false)
    return <section className="friend-search">
        <form onSubmit={async e => {
            e.preventDefault()
            const q = String(new FormData(e.currentTarget).get('q')).trim()
            setBusy(true)
            setError('')
            setResults(undefined)
            try { setResults(await api<Person[]>('/api/friends/search?q=' + encodeURIComponent(q))) }
            catch { setError('Search failed. Enter at least two characters and try again.') }
            finally { setBusy(false) }
        }}>
            <input name="q" aria-label="Player search" placeholder="Search by player name" required minLength={2} maxLength={48}/>
            <button disabled={busy}>Search</button>
        </form>
        {error && <p role="alert">{error}</p>}
        {results?.length === 0 && <p>No players found.</p>}
        {results?.map(p => {
            const known = friends.find(f => f.code === p.code)
            return <div className="social-row" key={p.code}>
                <PlayerAvatar code={p.code}/><span>{p.name}<small>#{p.code.slice(0,8)}</small></span>
                {known ? (known.accepted ? 'Friends' : 'Pending') :
                    <button disabled={busy} onClick={async () => {
                        setBusy(true)
                        try { await invite(p.code) } finally { setBusy(false) }
                    }}>Add friend</button>}
            </div>
        })}
    </section>
}

const themeKey = 'hoprift.social.theme'
type Embed = {game:GameId; origin:string; playerMode?:PlayerMode; maxPlayers?:number}
export function Social({api, events, code, embedded, onLaunch}: {
    api: Api; code: string; embedded?: Embed; onLaunch?: (game:GameId) => void
    /** Opens the event stream. shown() applies the same restrictions as the API client. */
    events?: { open(signal:AbortSignal): Promise<Response>; shown<T>(state:T): T }
}) {
    const dialog = useRef<HTMLDialogElement>(null)
    const content = useRef<HTMLDivElement>(null)
    const [tab, setTab] = useState<'friends' | 'party'>('friends')
    const [link, setLink] = useState(group)
    const [dark, setDark] = useState(() => {
        try { return localStorage.getItem(themeKey) === 'dark' } catch { return false }
    })
    const theme = dark ? 'dark' : 'light'
    const themeLabel = dark ? 'Switch to light mode' : 'Switch to dark mode'
    function toggleTheme() {
        setDark(!dark)
        try { localStorage.setItem(themeKey, dark ? 'light' : 'dark') } catch { /* Storage may be blocked in games. */ }
    }
    useEffect(() => {
        const sync = (event:StorageEvent) => {
            if (event.key === themeKey) setDark(event.newValue === 'dark')
        }
        window.addEventListener('storage',sync)
        return () => window.removeEventListener('storage',sync)
    },[])
    const [panel, setPanel] = useState<'open'|'closing'|'closed'>(group ? 'open' : 'closed')
    const open = panel !== 'closed'
    const closePanel = () => setPanel(state => state === 'open' ? 'closing' : state)
    const togglePanel = () => setPanel(state => state === 'open' ? 'closing' : 'open')
    const [data, setData] = useState<Snapshot>()
    const [friends, setFriends] = useState<Friend[]>([])
    const [error, setError] = useState('')
    const [offline, setOffline] = useState(false)
    const [notice, setNotice] = useState('')
    const [busy, setBusy] = useState(false)
    const [control,setControl]=useState<{id:string;action:string;target:Person;label:string}>()
    const version = useRef(0)
    const allowParty = !embedded || (available.includes(embedded.game) && roomCapacity(embedded.game,embedded)>0)
    const party = allowParty ? data?.party : null
    const [voice,setVoice]=useState<VoiceState>(silent)
    const chat=useRef<ReturnType<typeof partyVoice>|null>(null)
    const proximityEnabled=!!(embedded && party?.proximityVoice===true && party.game===embedded.game && party.launch && party.room)
    const partyId=party?.id
    useEffect(()=>{
        if(!partyId)return
        const current=partyVoice(api,partyId,code,setVoice)
        chat.current=current
        const stop=()=>current.leave()
        window.addEventListener('pagehide',stop)
        return ()=>{
            window.removeEventListener('pagehide',stop)
            chat.current=null
            stop()
        }
    },[partyId,code,api])
    useEffect(()=>{
        chat.current?.configureProximity(proximityEnabled)
    },[partyId,code,api,proximityEnabled])
    const [profile, setProfile] = useState<Person>()
    useEffect(() => {
        if (!open || party || profile?.code === code) return
        let active = true
        api<Person>('/api/me').then(player => {
            if (active && player.code === code) setProfile(player)
        }).catch(() => { if (active) setError('Could not load your profile.') })
        return () => { active = false }
    }, [api, code, open, party, profile])
    const game = party?.game
    const leader = party?.leader === code
    const selectedGame = embedded?.game ?? game
    const limit = selectedGame ? roomCapacity(selectedGame) : 6
    const fits = (id:GameId) => !!party && available.includes(id) &&
        party.members.length>0 && party.members.length<=roomCapacity(id)
    const alternatives = available.filter(id => id !== embedded?.game)
    const partyOpen = !!party && tab === 'party'
    useEffect(() => {
        setTab(party?.id ? 'party' : 'friends')
        setControl(undefined)
    }, [party?.id])
    useEffect(() => {
        content.current?.scrollTo(0, 0)
        setNotice('')
    }, [partyOpen])
    const [ended,setEnded] = useState('')
    const [result,setResult] = useState<{launch:string;failed:boolean}>()
    const reporting = useRef(false)
    const retried = useRef('')
    const launchKey = 'hoprift.launch.' + code
    const posting = useRef(false)
    const navigation = useRef('')
    const seenLobby = useRef<boolean | undefined>(undefined)
    function post(data:object) {
        if (embedded) parent.postMessage({channel:'hoprift', ...data}, embedded.origin)
    }
    useEffect(()=>{
        post({type:'mic',joined:voice.phase==='live',nearby:proximityEnabled && voice.nearby,live:voice.phase==='live' && !voice.muted})
    },[embedded,voice.phase,voice.muted,voice.nearby,proximityEnabled])
    useEffect(()=>{
        if(voice.phase==='live')return bindVoiceKeys(action=>chat.current?.key(action))
    },[voice.phase])
    // Reconcile on the existing party poll, including after a failed POST.
    useEffect(()=>{
        if(!embedded || !party || !result || result.launch!==party.launch || reporting.current)return
        const me=party.members.find(m=>m.code===code)
        if(!me || Boolean(me.joinFailed)===result.failed)return
        reporting.current=true
        api('/api/party','POST',{party:party.id,launch:party.launch,action:result.failed?'join_failed':'joined'})
            .catch(()=>setError('Could not update party status. Retrying…'))
            .finally(()=>{reporting.current=false})
    },[party,result,embedded,code])
    function rejoin(launch:string){
        post({type:'retry',launch})
        setEnded('')
    }
    useEffect(()=>{
        if(!embedded || !party?.room || party.game!==embedded.game || !fits(embedded.game) ||
            !result?.failed || result.launch!==party.launch ||
            ended!==result.launch || retried.current===ended)return
        const retry=()=>{
            if(!navigator.onLine || retried.current===ended)return
            retried.current=ended
            rejoin(ended)
        }
        const timer=window.setTimeout(retry,3000)
        window.addEventListener('online',retry)
        return ()=>{clearTimeout(timer);window.removeEventListener('online',retry)}
    },[ended,result,party?.launch,party?.room,party?.game,party?.members.length,embedded])
    useEffect(() => {
        if (!embedded) return
        post({type:'panel',open, members:party?.members.length ?? 0})
        const key = (e:KeyboardEvent) => {
            if (e.code !== 'F4' || e.altKey || e.ctrlKey || e.metaKey || e.repeat) return
            e.preventDefault()
            togglePanel()
        }
        window.addEventListener('keydown',key)
        return () => window.removeEventListener('keydown',key)
    },[open,embedded,party?.members.length])
    useEffect(() => {
        if (!embedded) return
        const receive = async (e:MessageEvent) => {
            if (e.source !== parent || e.origin !== embedded.origin || e.data?.channel !== 'hoprift') return
            if(e.data.type==='voiceKey')chat.current?.key(e.data.action)
            if(e.data.type==='position')chat.current?.locate(e.data.launch,e.data.xyz)
            if (e.data.type === 'mute') chat.current?.mute()
            if (e.data.type === 'close') closePanel()
            if (e.data.type === 'open') setPanel('open')
            if (e.data.type === 'blocked') {
                if(!e.data.launch)seenLobby.current=false
                else if(navigation.current===e.data.launch){
                    navigation.current=''
                    if(localStorage.getItem(launchKey)===e.data.launch)localStorage.removeItem(launchKey)
                }
                return
            }
            if (e.data.type === 'toggle') togglePanel()
            if (!party?.launch || e.data.launch !== party.launch || game !== embedded.game) return
            if (e.data.type === 'ended') setEnded(party.launch)
            if (e.data.type === 'joined' || e.data.type === 'join_failed') {
                const failed=e.data.type==='join_failed'
                if(!failed && embedded.game==='toypanic')closePanel()
                setResult({launch:party.launch,failed})
                if(failed)setEnded(party.launch)
            }
            if (e.data.type !== 'room' || !leader || posting.current || party.room) return
            posting.current = true
            try {
                await api('/api/party','POST',{action:'room',party:party.id,value:e.data.room,launch:party.launch})
                setError('')
                await refresh(false)
            } catch { setError('Could not share the room. Retrying…') }
            finally { posting.current = false }
        }
        window.addEventListener('message',receive)
        return () => window.removeEventListener('message',receive)
    },[embedded,party,open])
    useEffect(() => {
        if (!data) return
        // A newly opened game should not follow an earlier return command.
        const returnNow = seenLobby.current === false && party?.lobby
        seenLobby.current = Boolean(party?.lobby)
        if (embedded && returnNow) {
            post({type:'lobby'})
            return
        }
        if (!party || !game || !party.launch || !fits(game)) {
            if (!party) post({type:'leave'})
            return
        }
        const key = launchKey
        if (embedded?.game === game) {
            localStorage.setItem(key,party.launch)
            const me = party.members.find(m => m.code === code)
            if (!me || ended === party.launch) return
            post({type:'match',game,launch:party.launch,room:party.room,host:leader,size:party.members.length,
                name:me.name.slice(0,16).replace(/[\uD800-\uDBFF]$/,'').trim() || 'Player'})
        } else if (party.recent && navigation.current !== party.launch && localStorage.getItem(key) !== party.launch) {
            // Navigate the existing tab. No popup permission or shared login token is needed.
            navigation.current = party.launch
            localStorage.setItem(key,party.launch)
            if (embedded) post({type:'switch',game,launch:party.launch,size:party.members.length})
            else if (onLaunch) onLaunch(game)
            else location.assign('/?play=' + game)
        }
    },[data,ended,embedded,allowParty])
    useEffect(() => {
        const element = dialog.current
        if (!element) return
        if (panel === 'open' && !element.open) element.showModal()
        if (panel !== 'closing') return
        // Keep the game iframe expanded until the slide finishes, including reduced motion.
        let cancelled = false
        Promise.allSettled(element.getAnimations().map(animation => animation.finished)).then(() => {
            if (!cancelled) {
                element.close()
                setPanel('closed')
            }
        })
        return () => { cancelled = true }
    }, [panel])
    const failures = useRef(0)
    const live = useRef(false)
    const reschedule = useRef(() => {})
    async function refresh(withFriends: boolean) {
        const request = ++version.current
        const streaming = live.current
        try {
            const [snapshot, list] = await Promise.all([
                streaming ? undefined : api<Snapshot>('/api/party'),
                withFriends ? api<Friend[]>('/api/friends') : undefined,
            ])
            if (request !== version.current) return
            failures.current = 0
            // An event that arrived meanwhile is newer.
            if (snapshot && !live.current) setData(snapshot)
            if (list) setFriends(list)
            setOffline(false)
        } catch {
            if (request !== version.current) return
            failures.current++
            setOffline(true)
        }
    }
    useEffect(() => {
        let active = true
        let timer: number
        let tick = 0
        async function poll() {
            await refresh(open && (live.current || tick++ % 4 === 0))
            schedule()
        }
        function schedule() {
            clearTimeout(timer)
            if (active) timer = window.setTimeout(poll, pollDelay({open, embedded:!!embedded, party:!!party?.id,
                hidden:document.hidden, failures:failures.current, live:live.current}))
        }
        reschedule.current = schedule
        void poll()
        // Returning to the page refreshes at once and restores the faster schedule.
        const focus = () => void refresh(open).then(schedule)
        const visible = () => document.hidden ? schedule() : focus()
        window.addEventListener('focus', focus)
        window.addEventListener('online', focus)
        document.addEventListener('visibilitychange', visible)
        return () => {
            active = false
            version.current++
            clearTimeout(timer)
            window.removeEventListener('focus', focus)
            window.removeEventListener('online', focus)
            document.removeEventListener('visibilitychange', visible)
        }
    }, [open,party?.id])
    useEffect(() => {
        if (!events) return
        const stop = followParty<Snapshot>({code, open:events.open,
            update(state) {
                setData(events.shown(state))
                setOffline(false)
            },
            live(active) {
                if (live.current === active) return
                live.current = active
                // Polling continues at once when the stream ends.
                if (active) reschedule.current()
                else void refresh(false).then(() => reschedule.current())
            },
        })
        return () => { live.current = false; stop() }
    }, [events, code])
    async function run(task: () => Promise<unknown>, message = '') {
        if (busy) return
        setBusy(true)
        setError('')
        setNotice('')
        try {
            await task()
            setNotice(message)
            await refresh(true)
        } catch (e) { setError(e instanceof Error ? e.message : 'Please try again.') }
        finally { setBusy(false) }
    }
    const command = (action: string, value?: string, id = party?.id) =>
        api('/api/party', 'POST', {action, party: id, value})
    function dismissLink() {
        setLink(null)
        const url = new URL(location.href)
        url.searchParams.delete('group')
        history.replaceState(history.state, '', url)
    }
    const invites = allowParty ? [...(data?.invites ?? [])] : []
    if (allowParty && link && link !== party?.id && !invites.some(i => i.id === link))
        invites.push({id: link, name: 'Shared link'})
    const friendAction = (action: string, other: string) => async () => {
        await api('/api/friends','POST',{action, code:other})
        window.dispatchEvent(new Event('friends-changed'))
    }
    return <>
        {createPortal(<button data-theme={theme} className={embedded ? 'social-trigger' : 'social-trigger social-floating'} aria-haspopup="dialog" aria-label={(party ? 'Social, party of ' + party.members.length : 'Social')+(voice.phase==='live'?(voice.muted?', mic muted':', mic live'):'')} onClick={() => setPanel('open')}>
            {party ? <span className="party-stack" aria-hidden="true">
                {party.members.map(m => <PlayerAvatar key={m.code} code={m.code}/>)}
                <strong>{party.members.length}</strong>
                {voice.phase==='live' && <i className="voice-dot" data-muted={voice.muted} title={voice.muted?'Mic muted':'Mic on'}/>}
            </span> : <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                <circle cx="9" cy="8" r="4"/><path d="M2 21v-2a7 5 0 0 1 14 0v2M16 4a4 4 0 0 1 0 8m2 3q4 1 4 6"/>
            </svg>}<span className="social-label">Social</span>
            {!!invites.length && <b role="status" title="Party invitations">{invites.length}</b>}
        </button>,embedded ? document.getElementById('account')! : document.body)}
        {createPortal(<dialog className="social-panel" data-embedded={!!embedded} data-theme={theme} data-state={panel} aria-label="Social" ref={dialog}
            onCancel={event => { event.preventDefault(); closePanel() }}>
            <div className="social-row">
                <h2>Social</h2>
                <button className="social-theme" aria-label={themeLabel} title={themeLabel} onClick={toggleTheme}>
                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                        {dark ? <><circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5"/></>
                            : <path d="M20.8 13.8A9 9 0 1 1 10.2 3.2a8 8 0 0 0 10.6 10.6Z"/>}
                    </svg>
                </button>
                <button aria-label="Close social" onClick={closePanel}>×</button>
            </div>
            <div className="social-tabs" role="tablist" aria-label="Social" onKeyDown={e => {
                if (!party || !['ArrowLeft','ArrowRight','Home','End'].includes(e.key)) return
                e.preventDefault()
                const next = e.key === 'Home' ? 'friends' : e.key === 'End' || !partyOpen ? 'party' : 'friends'
                setTab(next)
                document.getElementById('tab-' + next)?.focus()
            }}>
                <button role="tab" id="tab-friends" aria-selected={!partyOpen} tabIndex={partyOpen ? -1 : 0}
                    aria-controls="panel-friends" onClick={() => setTab('friends')}>Friends</button>
                {party && <button role="tab" id="tab-party" aria-selected={partyOpen} tabIndex={partyOpen ? 0 : -1}
                    aria-controls="panel-party" onClick={() => setTab('party')}>Party</button>}
            </div>
            <div className="social-content" ref={content}>
                {offline && <p role="alert">Connection lost. Retrying…</p>}
                {error && <p role="alert">{error}</p>}
                {notice && <p role="status">{notice}</p>}
                <fieldset disabled={busy}>
                    <section role="tabpanel" id="panel-friends" aria-labelledby="tab-friends" hidden={partyOpen}>
                        <div className="social-row social-self">
                            <PlayerAvatar code={code}/><span>{party?.members.find(m => m.code === code)?.name ?? profile?.name ?? 'You'}</span>
                            {allowParty && !party && <button disabled={!data} onClick={() => run(() => command('create'))}>Create party</button>}
                        </div>
                        {invites.map(i => <div className="social-row" key={i.id}>
                            <span>{i.name}<small>{party ? 'Leave your party to join' : 'Party invitation'}</small></span>
                            <button disabled={!!party} onClick={() => run(async () => {
                                await command('join', undefined, i.id)
                                if (link === i.id) dismissLink()
                            })}>Join</button>
                            <button onClick={() => run(async () => {
                                if (data?.invites.some(item => item.id === i.id)) await command('decline', undefined, i.id)
                                if (link === i.id) dismissLink()
                            })}>Dismiss</button>
                        </div>)}
                        <FriendSearch api={api} friends={friends} invite={other => run(friendAction('invite',other), 'Friend request sent.')}/>
                        {friends.filter(f => !f.accepted || f.online).map(f =>
                            <div className="social-row" key={f.code}>
                                <PlayerAvatar code={f.code}/><span>{f.name}<small>{f.accepted ? 'Online' : f.incoming ? 'Friend request' : 'Request sent'}</small></span>
                                {!f.accepted ? <>
                                    {f.incoming && <button onClick={() => run(friendAction('accept',f.code))}>Accept</button>}
                                    <button onClick={() => run(friendAction('remove',f.code))}>{f.incoming ? 'Decline' : 'Cancel'}</button>
                                </> :
                                    party && !party.members.some(m => m.code === f.code) && <button disabled={party.members.length >= limit} onClick={() => run(() => command('invite',f.code), 'Invitation sent.')}>Invite</button>}
                            </div>)}
                        {!friends.some(f => f.accepted && f.online) && <p>No friends online.</p>}
                        {!!data?.blocked?.length && <h3>Blocked players</h3>}
                        {data?.blocked?.map(p=><div key={p.code} className="social-row">
                            <span>{p.name}</span><button onClick={()=>run(friendAction('unblock',p.code))}>Unblock</button>
                        </div>)}
                    </section>
                    {party && <section className="group-card" role="tabpanel" id="panel-party" aria-labelledby="tab-party" hidden={!partyOpen}>
                        <div className="social-row"><h3>Your party {party.members.length}/{limit}</h3>
                            <button onClick={() => run(() => command('leave'))}>Leave</button>
                        </div>
                        <div className="party-voice">
                            <div className="social-row">
                                <span role="status"><b>Party voice</b><small>{voice.phase==='off'?'Off':voice.phase==='asking'?'Connecting…':voice.muted?'Mic muted':'Mic on'}</small></span>
                                {voice.phase==='off' ? <button onClick={()=>void chat.current?.join()}>Join voice</button> : <>
                                    {voice.phase==='live' && <button onClick={()=>chat.current?.toggleMic()}>{voice.muted?'Unmute mic':'Mute mic'}</button>}
                                    <button onClick={()=>chat.current?.leave()}>{voice.phase==='asking'?'Cancel':'Leave voice'}</button>
                                </>}
                            </div>
                            <small>Hold F7 to talk · F8 mic · F9 voice sound</small>
                            {voice.phase==='live' && <>
                                <div className="social-row">
                                    <button aria-pressed={voice.deaf} onClick={()=>chat.current?.key('output')}>{voice.deaf?'Enable voices':'Silence voices'}</button>
                                    {proximityEnabled && <button aria-pressed={voice.nearby} onClick={()=>chat.current?.proximity(!voice.nearby)}>{voice.nearby?'Use party voice':'Use proximity'}</button>}
                                </div>
                                {proximityEnabled && <small>{voice.nearby?'Nearby only · Match position shared with Hoprift. Full volume to 5 m, silent at 30 m.':'Party-wide. Proximity shares your position with Hoprift. Both players must select it.'}</small>}
                            </>}
                            {voice.phase==='off' && <small>Join muted. In trusted games, F7 and F8 can activate the mic. Direct audio connections can reveal your IP address to party members.</small>}
                            {voice.phase==='live' && !voice.peers.length && <small>Waiting for others to join voice.</small>}
                            {voice.error && <small role="alert">{voice.error}</small>}
                            {voice.peers.some(p=>p.blocked) && <button onClick={()=>chat.current?.play()}>Enable sound</button>}
                            {voice.peers.map(p=>{
                                const name=party.members.find(m=>m.code===p.code)?.name??p.code
                                return <div key={p.code} className="social-row">
                                    <span>{name}<small>{p.failed?'Connection failed. Rejoin voice.':p.connected?(voice.nearby!==p.nearby?'Different channel':voice.nearby&&p.gain===0?'Out of range':'Connected'):'Connecting…'}</small></span>
                                    <button aria-label={(p.muted?'Unmute ':'Mute ')+name} onClick={()=>chat.current?.togglePeer(p.code)}>{p.muted?'Unmute':'Mute'}</button>
                                </div>
                            })}
                        </div>
                        {party.members.map(m => <div className="social-row" key={m.code}>
                            <PlayerAvatar code={m.code}/><span>{m.name}{m.code === code && ' (you)'}</span>
                            <span>{m.joinFailed ? 'Join failed' : m.code === party.leader ? 'Leader' : m.online ? 'Online' : 'Offline'}</span>
                            {leader && m.code !== code && <select className="hoprift-select" aria-label={'Manage '+m.name} value="" onChange={e=>{
                                const action=e.target.value
                                if(action)setControl({id:party.id,action,target:m,label:e.target.selectedOptions[0].text})
                            }}>
                                <option value="">Manage</option>
                                <option value="transfer">Make leader</option>
                                <option value="kick">Remove from party</option>
                                <option value="block">Remove and block</option>
                            </select>}
                        </div>)}
                        {leader && control?.id===party.id && <div className="social-row">
                            <span>{control.label} · {control.target.name}?</span>
                            <button onClick={()=>run(async()=>{
                                await command(control.action,control.target.code)
                                setControl(undefined)
                            })}>Confirm</button>
                            <button onClick={()=>setControl(undefined)}>Cancel</button>
                        </div>}
                        <button disabled={party.members.length>=limit} onClick={() => run(() => navigator.clipboard.writeText(location.origin + '/?group=' + party.id), 'Party link copied.')}>Copy party link</button>
                        {leader && !embedded && <label>Game<select className="hoprift-select" aria-label="Game" value={game ?? ''} onChange={e => run(() => command('game', e.target.value))}>
                            <option disabled value="">Choose a game</option>
                            <option value="apex">Apex Rush · 6 players</option><option value="riptide">Riptide · 2–4 players</option>
                            {toyAvailable && <option value="toypanic">Toy Panic · 4–9 players</option>}
                            {castawayAvailable && <option value="castaway">Castaway · 6 players</option>}
                        </select></label>}
                        {selectedGame && available.includes(selectedGame) && <>
                            {leader && <button className="launch-party" disabled={!fits(selectedGame)}
                                onClick={() => run(async () => {
                                    if (selectedGame !== game) await command('game', selectedGame)
                                    await command('start', selectedGame)
                                })}>
                                {party.launch && game === selectedGame ? 'Start a new room' : 'Play together'}
                            </button>}
                            {selectedGame === 'riptide' && party.members.length > 4 && <p>This room supports up to four players.</p>}
                            {party.launch && embedded?.game === game ?
                                <p>{ended === party.launch ? (result?.launch===ended && result.failed ? 'Could not connect to the room.' : 'Room closed. The leader can start a new room.') : party.room ? 'Party connected' : 'Connecting your party…'}</p> :
                                !embedded && game && fits(game) && <a href={'/?play=' + game}>Launch {titles[game]} ↗</a>}
                            {!embedded && game === 'riptide' && party.members.length > 2 && <p>Duels take two players. Team and free-for-all rooms take up to four.</p>}
                            {!leader && !party.launch && <p>Your game opens automatically when the leader starts.</p>}
                        </>}
                        {embedded && embedded.game === game && fits(embedded.game) && party.launch && ended===party.launch && party.room &&
                            <button onClick={()=>rejoin(ended)}>Rejoin room</button>}
                        {leader && embedded && alternatives.map(id =>
                            <button key={id} disabled={!fits(id)}
                                onClick={()=>run(()=>command('switch',id))}>Switch party to {titles[id]}</button>)}
                        {leader && (embedded || party.launch) && <button onClick={()=>run(()=>command('lobby'))}>Return party to lobby</button>}
                    </section>}
                </fieldset>
            </div>
            {embedded && <div className="social-footer">
                <button className="social-exit" onClick={() => post({type:'lobby',manual:true})}>
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                        <path d="M10 3H4v18h6m-1-9h12m-5-5 5 5-5 5"/>
                    </svg>
                    Back to Hoprift
                </button>
            </div>}
        </dialog>,document.body)}
    </>
}
