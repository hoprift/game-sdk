import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import type { hopriftGame, GameId } from './hoprift.ts'
import { PlayerAvatar } from './player-avatar.tsx'
import './social.css'

type Api = Parameters<typeof hopriftGame>[1]
type Person = { name: string; code: string; online?: boolean; playing?: GameId }
type Friend = Person & { accepted: boolean; incoming: boolean }
type Party = {
    launch: string | null; recent: boolean; lobby: boolean
    id: string; leader: string; members: Person[]; game: GameId | null; room: string | null
    messages: { id: number; code: string; name: string; body: string }[]
}
type Snapshot = { party: Party | null; invites: { id: string; name: string }[]; blocked?: Person[] }
const titles = { apex: 'Apex Rush', riptide: 'Riptide' }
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

type Embed = {game:GameId; origin:string}
export function Social({api, code, embedded, onLaunch}: {onLaunch?:(game:GameId)=>void; api: Api; code: string; embedded?:Embed}) {
    const dialog = useRef<HTMLDialogElement>(null)
    const log = useRef<HTMLDivElement>(null)
    const [link, setLink] = useState(group)
    const [open, setOpen] = useState(!!group)
    const [data, setData] = useState<Snapshot>()
    const [friends, setFriends] = useState<Friend[]>([])
    const [error, setError] = useState('')
    const [offline, setOffline] = useState(false)
    const [notice, setNotice] = useState('')
    const [busy, setBusy] = useState(false)
    const [control,setControl]=useState<{id:string;action:string;target:Person;label:string}>()
    const version = useRef(0)
    const party = data?.party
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
    const latest = party?.messages.at(-1)?.id
    const readKey = 'hoprift.read.' + code
    const [read,setRead] = useState(() => Number(localStorage.getItem(readKey)) || 0)
    const unread = party?.messages.filter(m => m.id > read && m.code !== code).length ?? 0
    useEffect(() => {
        if (open && latest && latest > read && !document.hidden) {
            localStorage.setItem(readKey,String(latest))
            setRead(latest)
        }
    },[open,latest,read,party])
    useEffect(() => {
        const sync = (e:StorageEvent) => {if(e.key===readKey)setRead(Number(e.newValue)||0)}
        window.addEventListener('storage',sync)
        return () => window.removeEventListener('storage',sync)
    },[readKey])
    const [ended,setEnded] = useState('')
    const posting = useRef(false)
    const navigation = useRef('')
    const seenLobby = useRef<boolean | undefined>(undefined)
    function post(data:object) {
        if (embedded) parent.postMessage({channel:'hoprift', ...data}, embedded.origin)
    }
    useEffect(() => {
        if (!embedded) return
        post({type:'panel',open, members:party?.members.length ?? 0})
        const key = (e:KeyboardEvent) => {
            if (e.code !== 'F4' || e.altKey || e.ctrlKey || e.metaKey || e.repeat) return
            e.preventDefault()
            if (open) dialog.current?.close()
            else setOpen(true)
        }
        window.addEventListener('keydown',key)
        return () => window.removeEventListener('keydown',key)
    },[open,embedded,party?.members.length])
    useEffect(() => {
        if (!embedded) return
        const receive = async (e:MessageEvent) => {
            if (e.source !== parent || e.origin !== embedded.origin || e.data?.channel !== 'hoprift') return
            if (e.data.type === 'close') { dialog.current?.close(); setOpen(false) }
            if (e.data.type === 'open') setOpen(true)
            if (e.data.type === 'toggle') {
                if (open) dialog.current?.close()
                else setOpen(true)
            }
            if (!party?.launch || e.data.launch !== party.launch || game !== embedded.game) return
            if (e.data.type === 'ended') setEnded(party.launch)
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
        if (!party || !game || !party.launch) {
            if (!party) post({type:'leave'})
            return
        }
        const key = 'hoprift.launch.' + code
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
            if (embedded) post({type:'switch',game})
            else if (onLaunch) onLaunch(game)
            else location.assign('/?play=' + game)
        }
    },[data,ended])
    useEffect(() => {
        if (open && !dialog.current?.open) dialog.current?.showModal()
        if (open && log.current) log.current.scrollTop = log.current.scrollHeight
    }, [open, latest])
    async function refresh(withFriends: boolean) {
        const request = ++version.current
        try {
            const snapshot = await api<Snapshot>('/api/party')
            if (request !== version.current) return
            setData(snapshot)
            setOffline(false)
            if (withFriends) {
                const list = await api<Friend[]>('/api/friends')
                if (request === version.current) setFriends(list)
            }
        } catch { if (request === version.current) setOffline(true) }
    }
    useEffect(() => {
        let active = true
        let timer: number
        let tick = 0
        async function poll() {
            await refresh(open && tick++ % 4 === 0)
            if (active) timer = window.setTimeout(poll, open || embedded || party?.id ? 2500 : 15000)
        }
        void poll()
        const focus = () => void refresh(open)
        window.addEventListener('focus', focus)
        window.addEventListener('online', focus)
        return () => {
            active = false
            version.current++
            clearTimeout(timer)
            window.removeEventListener('focus', focus)
            window.removeEventListener('online', focus)
        }
    }, [open,party?.id])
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
    const invites = [...(data?.invites ?? [])]
    if (link && link !== party?.id && !invites.some(i => i.id === link))
        invites.push({id: link, name: 'Shared link'})
    const alerts = invites.length + (open ? 0 : unread)
    const friendAction = (action: string, other: string) => async () => {
        await api('/api/friends','POST',{action, code:other})
        window.dispatchEvent(new Event('friends-changed'))
    }
    return <>
        {createPortal(<button className={embedded ? 'social-trigger' : 'social-trigger social-floating'} aria-haspopup="dialog" aria-label={party ? 'Social, party of ' + party.members.length : 'Social'} onClick={() => setOpen(true)}>
            {party ? <span className="party-stack" aria-hidden="true">
                {party.members.map(m => <PlayerAvatar key={m.code} code={m.code}/>)}
                <strong>{party.members.length}</strong>
            </span> : <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                <circle cx="9" cy="8" r="4"/><path d="M2 21v-2a7 5 0 0 1 14 0v2M16 4a4 4 0 0 1 0 8m2 3q4 1 4 6"/>
            </svg>}<span className="social-label">Social</span>
            {!!alerts && <b role="status" title={invites.length+' invitations, '+unread+' unread messages'}>{alerts}</b>}
        </button>,embedded ? document.getElementById('account')! : document.body)}
        {createPortal(<dialog className="social-panel" aria-label="Social" ref={dialog} onClose={() => setOpen(false)}>
            <div className="social-row"><h2>Social</h2><button aria-label="Close social" onClick={() => dialog.current?.close()}>×</button></div>
            <div className="social-content">
                {offline && <p role="alert">Connection lost. Retrying…</p>}
                {error && <p role="alert">{error}</p>}
                {notice && <p role="status">{notice}</p>}
                <fieldset disabled={busy}>
                    {!party && <div className="social-row social-self">
                        <PlayerAvatar code={code}/><span>{profile?.name ?? 'You'}</span>
                        <button disabled={!data} onClick={() => run(() => command('create'))}>Create party</button>
                    </div>}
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
                    {party && <section className="group-card">
                        <div className="social-row"><h3>Your party {party.members.length}/6</h3>
                            <button onClick={() => run(() => command('leave'))}>Leave</button>
                        </div>
                        {party.members.map(m => <div className="social-row" key={m.code}>
                            <PlayerAvatar code={m.code}/><span>{m.name}{m.code === code && ' (you)'}</span>
                            {m.code === party.leader ? 'Leader' : m.online ? 'Online' : 'Offline'}
                            {leader && m.code !== code && <select aria-label={'Manage '+m.name} value="" onChange={e=>{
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
                        <button onClick={() => run(() => navigator.clipboard.writeText(location.origin + '/?group=' + party.id), 'Party link copied.')}>Copy party link</button>
                        {leader && <details open={!embedded}>
                            <summary>{embedded ? 'Change game' : 'Game'}</summary>
                            <label><select aria-label="Game" value={game ?? ''} onChange={e => run(() => command('game', e.target.value))}>
                                <option disabled value="">Choose a game</option>
                                <option value="apex">Apex Rush · 6 players</option><option value="riptide">Riptide · 2–4 players</option>
                            </select></label>
                        </details>}
                        {game && <>
                            {leader && <button className="launch-party" disabled={game === 'riptide' && party.members.length > 4}
                                onClick={() => run(() => command('start',game))}>
                                {party.launch ? 'Start a new room' : 'Play together'}
                            </button>}
                            {game === 'riptide' && party.members.length > 4 && <p>This room supports up to four players. Reduce your party or change games.</p>}
                            {party.launch && embedded?.game === game ?
                                <p>{ended === party.launch ? 'Room closed. The leader can start a new room.' : party.room ? 'Party connected' : 'Connecting your party…'}</p> :
                                embedded?.game !== game && <a href={'/?play=' + game} target={embedded ? '_top' : '_self'}>Launch {titles[game]} ↗</a>}
                            {game === 'riptide' && party.members.length > 2 && <p>Duels take two players. Team and free-for-all rooms take up to four.</p>}
                            {!leader && !party.launch && <p>Your game opens automatically when the leader starts.</p>}
                        </>}
                        {embedded && party.launch && ended===party.launch && !leader && <button onClick={()=>{
                            post({type:'retry',launch:party.launch})
                            setEnded('')
                        }}>Rejoin room</button>}
                        {leader && (embedded || party.launch) && <button onClick={()=>run(()=>command('lobby'))}>Return party to lobby</button>}
                        <h3>Party chat</h3>
                        <div role="log" ref={log}>
                            {!latest && <p>Only your party can see this chat.</p>}
                            {party.messages.map(m => <p key={m.id}><strong>{m.code === code ? 'You' : m.name}</strong> {m.body}</p>)}
                        </div>
                        <form key={party.id} onSubmit={e => {
                            e.preventDefault()
                            const form = e.currentTarget
                            void run(async () => {
                                await command('chat', String(new FormData(form).get('message')))
                                form.reset()
                            })
                        }}>
                            <input name="message" aria-label="Party message" placeholder="Message your party" maxLength={300} required pattern=".*\S.*"/>
                            <button>Send</button>
                        </form>
                    </section>}
                    <h3>Friends</h3>
                    <FriendSearch api={api} friends={friends} invite={other => run(friendAction('invite',other), 'Friend request sent.')}/>
                    {[...friends].sort((a,b) => Number(!!b.online)-Number(!!a.online)).map(f =>
                        <div className="social-row" key={f.code}>
                            <PlayerAvatar code={f.code}/><span>{f.name}<small>{!f.accepted ? (f.incoming ? 'Friend request' : 'Request sent') : f.online ? 'Online' : 'Offline'}</small></span>
                            {!f.accepted ? <>
                                {f.incoming && <button onClick={() => run(friendAction('accept',f.code))}>Accept</button>}
                                <button onClick={() => run(friendAction('remove',f.code))}>{f.incoming ? 'Decline' : 'Cancel'}</button>
                            </> :
                                party && !party.members.some(m => m.code === f.code) && <button disabled={party.members.length >= 6} onClick={() => run(() => command('invite',f.code), 'Invitation sent.')}>Invite</button>}
                        </div>)}
                    {!!data?.blocked?.length && <h3>Blocked players</h3>}
                    {data?.blocked?.map(p=><div key={p.code} className="social-row">
                        <span>{p.name}</span><button onClick={()=>run(friendAction('unblock',p.code))}>Unblock</button>
                    </div>)}
                </fieldset>
            </div>
            {embedded && <div className="social-footer">
                <button className="social-exit" onClick={() => post({type:'lobby'})}>
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                        <path d="M10 3H4v18h6m-1-9h12m-5-5 5 5-5 5"/>
                    </svg>
                    Back to Hoprift
                </button>
            </div>}
        </dialog>,document.body)}
    </>
}
