// The party API carries only audio descriptions. Media stays in browser WebRTC.
type Api = <T>(path: string, method: string, body: unknown) => Promise<T>
type Signal = { kind: 'offer' | 'answer'; sdp: string }
type Member = { gain: number; nearby: boolean; code: string; session: string; signal?: Signal }
type Reply = { session: string; peers: Member[]; iceServers?: RTCIceServer[]; relayOnly?: boolean }
type Link = {
    send: MediaStreamTrack
    gain: number
    nearby: boolean
    pc: RTCPeerConnection
    audio: HTMLAudioElement
    session: string
    blocked: boolean
}
export type VoiceState = {
    phase: 'off' | 'asking' | 'live'
    muted: boolean
    nearby: boolean
    deaf: boolean
    error?: string
    peers: {
        gain: number
        nearby: boolean
        code: string
        connected: boolean
        muted: boolean
        blocked: boolean
        failed: boolean
    }[]
}
export const silent: VoiceState = { phase: 'off', nearby: false, deaf: false, muted: true, peers: [] }

export function partyVoice(api: Api, party: string, code: string, update: (s: VoiceState) => void) {
    let proximityEnabled = false
    let stream: MediaStream | undefined,
        session = '',
        ticket = 0,
        active = false
    let nearby = false,
        deaf = false,
        holding = false,
        revision = 0
    let position: { launch: string; xyz: number[] } | undefined
    let expiry: number, stale: number
    function apply(id: string, link: Link) {
        const audible = link.gain > 0 && link.nearby === nearby && (!nearby || !!position)
        link.audio.volume = audible ? link.gain : 0
        link.audio.muted = !audible || deaf || muted.has(id)
        link.send.enabled = audible && !!stream?.getAudioTracks()[0]?.enabled
    }
    function silence() {
        for (const [id, link] of peers) {
            link.gain = 0
            apply(id, link)
        }
    }
    function mic(on: boolean) {
        const track = stream?.getAudioTracks()[0]
        if (!track || !session) return
        track.enabled = on
        for (const [id, link] of peers) apply(id, link)
        publish()
    }
    function key(action: string) {
        if (!session) return
        if (action === 'press' && !stream?.getAudioTracks()[0].enabled) {
            holding = true
            mic(true)
        }
        if (action === 'release' && holding) {
            holding = false
            mic(false)
        }
        if (action === 'toggle') {
            holding = false
            mic(!stream?.getAudioTracks()[0].enabled)
        }
        if (action === 'output') {
            deaf = !deaf
            for (const [id, link] of peers) apply(id, link)
            publish()
        }
    }
    let timer: number, deadline: number
    let config: RTCConfiguration = {}
    const peers = new Map<string, Link>()
    const muted = new Set<string>()
    const outbox = new Map<string, Signal & { to: string; session: string }>()
    function publish() {
        if (!active) return
        update({
            nearby,
            deaf,
            phase: session ? 'live' : 'asking',
            muted: !stream?.getAudioTracks()[0]?.enabled,
            peers: [...peers].map(([code, { pc, blocked, gain, nearby }]) => ({
                gain,
                nearby,
                code,
                blocked,
                muted: muted.has(code),
                connected: pc.connectionState === 'connected',
                failed: pc.connectionState === 'failed',
            })),
        })
    }
    function remove(id: string) {
        const link = peers.get(id)
        if (!link) return
        peers.delete(id)
        outbox.delete(id)
        link.send.stop()
        link.pc.close()
        link.audio.pause()
        link.audio.srcObject = null
    }
    const request = (action: string, sid: string, signals: unknown[] = []) =>
        api<Reply>('/api/party/voice', 'POST', {
            party,
            code,
            action,
            session: sid,
            signals,
            nearby,
            position: nearby ? position : undefined,
        })
    function leave(error?: string) {
        ticket++
        active = false
        nearby = holding = deaf = false
        position = undefined
        revision++
        window.clearTimeout(expiry)
        window.clearTimeout(stale)
        window.clearTimeout(timer)
        window.clearTimeout(deadline)
        stream?.getTracks().forEach((t) => t.stop())
        stream = undefined
        for (const id of peers.keys()) remove(id)
        if (session) void request('leave', session).catch(() => {})
        session = ''
        update({ ...silent, error })
    }
    async function play(link: Link) {
        try {
            await link.audio.play()
            link.blocked = false
        } catch {
            link.blocked = true
        }
        publish()
    }
    async function exchange(member: Member) {
        const id = member.code
        let link = peers.get(id)
        // Both browsers agree on one offerer, even when they join at the same time.
        const offerer = code < id
        if (link && (link.session !== member.session || (member.signal?.kind === 'offer' && !offerer))) {
            remove(id)
            link = undefined
        }
        const fresh = !link
        if (!link) {
            const pc = new RTCPeerConnection(config)
            const audio = new Audio()
            const send = stream!.getAudioTracks()[0].clone()
            send.enabled = false
            const current = {
                pc,
                audio,
                send,
                gain: member.gain,
                nearby: member.nearby,
                session: member.session,
                blocked: false,
            }
            link = current
            peers.set(id, current)
            apply(id, current)
            pc.onconnectionstatechange = publish
            pc.ontrack = ({ track }) => {
                if (peers.get(id) !== current || track.kind !== 'audio') return
                audio.srcObject = new MediaStream([track])
                void play(current)
            }
            pc.addTrack(send, stream!)
            publish()
        }
        const { pc } = link
        const remote = member.signal
        if (remote) {
            if (remote.kind !== (offerer ? 'answer' : 'offer')) return
            await pc.setRemoteDescription({ type: remote.kind, sdp: remote.sdp })
            if (offerer) return
        } else if (!fresh || !offerer) return
        if (peers.get(id) !== link) return
        await pc.setLocalDescription()
        // Batch candidates into one description per peer instead of polling for each candidate.
        if (pc.iceGatheringState !== 'complete') {
            await new Promise<void>((resolve) => {
                const end = () => {
                    clearTimeout(timeout)
                    pc.removeEventListener('icegatheringstatechange', check)
                    resolve()
                }
                const check = () => {
                    if (pc.iceGatheringState === 'complete') end()
                }
                const timeout = setTimeout(end, 3500)
                pc.addEventListener('icegatheringstatechange', check)
                check()
            })
        }
        if (peers.get(id) === link && pc.localDescription)
            outbox.set(id, {
                to: id,
                session: member.session,
                kind: offerer ? 'offer' : 'answer',
                sdp: pc.localDescription.sdp,
            })
    }
    async function poll(key: number) {
        try {
            const pending = revision
            const joining = !session
            const batch = [...outbox.values()]
            outbox.clear()
            window.clearTimeout(deadline)
            deadline = window.setTimeout(() => leave('Voice timed out. Join again.'), 9000)
            const response = await request(joining ? 'join' : 'poll', session, batch)
            if (key !== ticket) {
                if (joining) void request('leave', response.session).catch(() => {})
                return
            }
            if (joining) {
                session = response.session
                config = {
                    iceServers: response.iceServers ?? [],
                    iceTransportPolicy: response.relayOnly ? 'relay' : 'all',
                }
                publish()
            }
            for (const id of peers.keys()) if (!response.peers.some((m) => m.code === id)) remove(id)
            window.clearTimeout(stale)
            stale = window.setTimeout(() => {
                silence()
                publish()
            }, 2000)
            for (const peer of response.peers) {
                peer.nearby = peer.nearby === true
                if (pending !== revision || peer.nearby !== nearby || (nearby && !position)) peer.gain = 0
                else if (!nearby) peer.gain = 1
                else if (!(peer.gain >= 0 && peer.gain <= 1)) peer.gain = 0
                const previous = peers.get(peer.code)
                if (previous) {
                    previous.gain = peer.gain
                    previous.nearby = peer.nearby
                    apply(peer.code, previous)
                }
                if (!peer.signal && previous?.session === peer.session) continue
                void exchange(peer).catch(() => {
                    if (key === ticket) {
                        remove(peer.code)
                        publish()
                    }
                })
            }
            publish()
            timer = window.setTimeout(() => void poll(key), nearby ? 300 : 750)
        } catch {
            if (key === ticket) leave('Voice unavailable. Check your party and join again.')
        }
    }
    async function join() {
        if (active) return
        if (!navigator.mediaDevices?.getUserMedia || typeof RTCPeerConnection === 'undefined')
            return leave('Voice needs a secure connection and microphone support.')
        active = true
        const key = ++ticket
        publish()
        try {
            const media = await navigator.mediaDevices.getUserMedia({
                video: false,
                audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
            })
            if (key !== ticket) {
                media.getTracks().forEach((t) => t.stop())
                return
            }
            stream = media
            const mic = media.getAudioTracks()[0]
            mic.enabled = false
            mic.onended = () => {
                if (key === ticket) leave('Microphone disconnected.')
            }
            await poll(key)
        } catch {
            if (key === ticket) leave('Microphone unavailable. Check site permissions and try again.')
        }
    }
    return {
        join,
        leave,
        key,
        mute() {
            holding = false
            mic(false)
        },
        toggleMic() {
            key('toggle')
        },
        configureProximity(enabled: boolean) {
            proximityEnabled = enabled === true
            if (!proximityEnabled && nearby) leave()
        },
        proximity(on: boolean) {
            if (!session || nearby === on || (on && !proximityEnabled)) return
            nearby = on
            position = undefined
            revision++
            silence()
            holding = false
            mic(false)
        },
        locate(launch: string, xyz: number[]) {
            if (!nearby) return
            const valid =
                typeof launch === 'string' &&
                launch.length > 0 &&
                Array.isArray(xyz) &&
                xyz.length === 3 &&
                xyz.every(Number.isFinite)
            window.clearTimeout(expiry)
            if (!valid || position?.launch !== launch) {
                revision++
                silence()
            }
            position = valid ? { launch, xyz } : undefined
            if (valid)
                expiry = window.setTimeout(() => {
                    position = undefined
                    revision++
                    silence()
                    publish()
                }, 1000)
        },
        togglePeer(id: string) {
            const link = peers.get(id)
            if (!link) return
            if (muted.has(id)) muted.delete(id)
            else muted.add(id)
            apply(id, link)
            publish()
        },
        play() {
            for (const link of peers.values()) if (link.blocked) void play(link)
        },
    }
}
