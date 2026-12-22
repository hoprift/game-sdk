// Trusted Hoprift UI only. Never hand a platform bearer token to user games.
export type GameId = 'apex' | 'riptide' | 'castaway' | 'toypanic'
export type Stats = { played: number; wins: number; best: number | null }
export type Progress = {
    settings?: Record<string, string | boolean | number>
    state: Record<string, unknown>
    revision: number
    inventory: string[]
    achievements: string[]
    stats: Stats
}

// hoprift-infra/tests/contracts.mjs compiles real API responses against these types.
export type Person = { name: string; code: string; online?: boolean | null; playing?: GameId | null; joinFailed?: boolean }
export type Friend = Person & { accepted: boolean; incoming: boolean }
export type Party = {
    proximityVoice?: boolean
    launch: string | null; recent: boolean | null; lobby: boolean | null
    id: string; leader: string; members: Person[]; game: GameId | null; room: string | null
}
export type PartySnapshot = { party: Party | null; invites: { id: string; name: string }[]; blocked?: Person[] }

export function hopriftGame(
    game: GameId,
    request: <T>(path: string, method?: string, data?: unknown) => Promise<T>
) {
    const path = '/api/games/' + game
    return {
        load: () => request<Progress>(path),
        save: (state: Progress['state'], revision: number) =>
            request<{ revision: number }>(path, 'PUT', { state, revision }),
        leaderboard: () => request<{ name: string; score: number }[]>(path + '/leaderboard'),
        launch: () => request<{ url: string; ticket: string }>(path + '/launch', 'POST'),
    }
}
