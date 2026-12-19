export function traceHeaders(request) {
    const traceparent = request.headers.get('traceparent')
    const valid = /^00-(?!0{32}-)[0-9a-f]{32}-(?!0{16}-)[0-9a-f]{16}-[0-9a-f]{2}$/.test(traceparent)
    return valid ? {traceparent} : {}
}

// Runs in the game's authenticated middleware. Never forward a platform key to the browser.
export async function progress(request, endpoint, key, session, frames) {
    const headers = { 'Cache-Control':'private, no-store', 'Content-Type':'application/json', 'X-Content-Type-Options':'nosniff' }
    const fail = status => new Response(null,{status,headers})
    const write = request.method === 'PUT'
    if (!write && request.method !== 'GET') return fail(405)
    if (!session || request.headers.get('x-hoprift-sdk') !== '1') return fail(403)
    if (write && (request.headers.get('origin') !== new URL(request.url).origin ||
        !request.headers.get('content-type')?.startsWith('application/json'))) return fail(403)
    if (Number(request.headers.get('content-length')) > 131072) return fail(413)
    const body = write ? await request.arrayBuffer() : undefined
    if (body && body.byteLength > 131072) return fail(413)
    const response = await fetch(endpoint + 'progress', {
        method:request.method, redirect:'error', cache:'no-store', signal:AbortSignal.timeout(15000),
        headers:{...traceHeaders(request),Authorization:'Bearer '+key,'X-Game-Session':session,'Content-Type':'application/json'}, body
    })
    if (!response.ok) return fail(response.status)
    if (frames && !write) headers['X-Hoprift-Frames'] = '1'
    return new Response(response.body,{headers})
}

export function frameTarget(endpoint, token, serverId) {
    if (!endpoint || !token || token.length < 32 || !serverId || !/^[A-Za-z0-9._~-]{1,160}$/.test(serverId)) return
    let url
    try { url = new URL(endpoint) } catch { return }
    if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash) return
    return {url:url.href, token, serverId}
}

// A short per-isolate cooldown limits duplicate samples. Authorization is always checked live.
const recent = new Map()
export async function forwardFrames(request, target, session, validate) {
    const reply = status => new Response(null, {status, headers:{'Cache-Control':'private, no-store'}})
    if (!target) return reply(404)
    if (request.method !== 'POST') return reply(405)
    if (!session || request.headers.get('origin') !== new URL(request.url).origin ||
        request.headers.get('x-hoprift-sdk') !== '1') return reply(403)
    if (request.headers.get('content-type')?.split(';')[0] !== 'application/json' || !request.body) return reply(400)
    if (Number(request.headers.get('content-length')) > 128) return reply(413)
    const reader = request.body.getReader()
    const bytes = new Uint8Array(128)
    let size = 0
    for (;;) {
        const {done, value} = await reader.read()
        if (done) break
        if (size + value.length > bytes.length) {
            void reader.cancel().catch(() => {})
            return reply(413)
        }
        bytes.set(value, size)
        size += value.length
    }
    let input
    try { input = JSON.parse(new TextDecoder().decode(bytes.subarray(0, size))) }
    catch { return reply(400) }
    const fps = input?.fps
    if (!Number.isFinite(fps) || fps < 0 || fps > 1000 || Object.keys(input).length !== 1) return reply(400)
    if (!await validate()) return reply(401)
    const at = Date.now()
    const fingerprint = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(session))).join('.')
    for (const [id, time] of recent) {
        if (at - time < 5000) break
        recent.delete(id)
    }
    if (recent.has(fingerprint) || recent.size >= 4096) return reply(429)
    recent.set(fingerprint, at)
    const response = await fetch(target.url, {
        method:'POST', redirect:'error', cache:'no-store', signal:AbortSignal.timeout(3000),
        headers:{Authorization:'Bearer '+target.token,'Content-Type':'application/json'},
        body:JSON.stringify({frames:[{serverId:target.serverId, fps, at}]})
    })
    await response.body?.cancel()
    return reply(response.status === 202 ? 204 : 503)
}
