const colors = ['gold', 'pink', 'mint', 'violet']

export function PlayerAvatar({ code }: { code: string }) {
    // The friend code is shared across devices and survives a player rename.
    let hash = 0
    for (const char of code) hash = (Math.imul(hash, 31) + char.charCodeAt(0)) >>> 0
    return (
        <i className="player-avatar" data-color={colors[hash % colors.length]} aria-hidden="true">
            <svg viewBox="0 0 52 50"><path fill="currentColor" stroke="none" d="M10 19C3-1 16-6 21 9l2 7h5l4-10c6-12 17-5 10 13C59 32 49 49 26 49S-7 32 10 19"/>
                <path stroke="var(--yellow)" strokeWidth="4.6" d="M18 30v5m16-5v5"/></svg>
        </i>
    )
}
