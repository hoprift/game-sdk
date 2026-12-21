import test from 'node:test'
import assert from 'node:assert/strict'
import { partyVoice } from './voice.ts'

test('voice permission denial, cancellation and late microphone access are safe', async (t) => {
    const mock = (name, value) => {
        const original = Object.getOwnPropertyDescriptor(globalThis, name)
        Object.defineProperty(globalThis, name, { value, configurable: true })
        t.after(() => {
            if (original) Object.defineProperty(globalThis, name, original)
            else delete globalThis[name]
        })
    }
    let grant,
        requests = 0,
        stopped = 0,
        state
    const mediaDevices = {
        getUserMedia: async () => {
            throw Error('denied')
        },
    }
    mock('navigator', { mediaDevices })
    mock('RTCPeerConnection', class {})
    mock('window', { clearTimeout, setTimeout })
    const chat = partyVoice(
        async () => {
            requests++
            return {}
        },
        'room',
        'me',
        (s) => (state = s)
    )
    await chat.join()
    assert.equal(state.phase, 'off')
    assert.match(state.error, /permissions/)
    mediaDevices.getUserMedia = () =>
        new Promise((resolve) => {
            grant = resolve
        })
    const joining = chat.join()
    assert.equal(state.phase, 'asking')
    chat.leave()
    grant({
        getTracks: () => [
            {
                stop() {
                    stopped++
                },
            },
        ],
    })
    await joining
    assert.equal(stopped, 1)
    assert.equal(requests, 0)
    assert.equal(state.phase, 'off')
})

test('a late successful join is relinquished without reviving capture', async (t) => {
    const old = Object.getOwnPropertyDescriptors(globalThis)
    const track = {
        enabled: true,
        stop() {
            this.stopped = true
        },
    }
    const stream = { getTracks: () => [track], getAudioTracks: () => [track] }
    const fixtures = {
        navigator: { mediaDevices: { getUserMedia: async () => stream } },
        RTCPeerConnection: class {},
        window: { clearTimeout, setTimeout },
    }
    for (const [name, value] of Object.entries(fixtures)) {
        Object.defineProperty(globalThis, name, { value, configurable: true })
        t.after(() => {
            if (old[name]) Object.defineProperty(globalThis, name, old[name])
            else delete globalThis[name]
        })
    }
    let reply, state
    const events = []
    const chat = partyVoice(
        async (path, method, data) => {
            events.push(data.action)
            if (data.action === 'join')
                return new Promise((resolve) => {
                    reply = resolve
                })
        },
        'room',
        'me',
        (s) => (state = s)
    )
    const joining = chat.join()
    await Promise.resolve()
    assert.equal(track.enabled, false)
    chat.leave()
    reply({ session: 'late', peers: [] })
    await joining
    assert.equal(track.stopped, true)
    assert.deepEqual(events, ['join', 'leave'])
    assert.equal(state.phase, 'off')
})
