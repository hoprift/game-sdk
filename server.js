// Runs in the game's authenticated middleware. Never forward a platform key to the browser.
export async function progress(request, endpoint, key, session) {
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
        headers:{Authorization:'Bearer '+key,'X-Game-Session':session,'Content-Type':'application/json'}, body
    })
    if (!response.ok) return fail(response.status)
    return new Response(response.body,{headers})
}
