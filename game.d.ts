import type { GameId, Progress } from './hoprift.js'

export interface Match {
    name: string
    host: boolean
    size: number
    room: string | null
    ready(room: string): void
    resumeToken?: string
    joined(token?: string): void
    failed(): void
    end(): void
}
export interface Adapter {
    enter(match: Match): void | Promise<void>
    leave(): void
    resize?(size: number): void
    socialReady?(open: () => void): void
}
type Events = Omit<Adapter, 'enter'> & {join: Adapter['enter']}
export interface Game {
    game: string
    lobby: string
    player?: Readonly<{name: string; avatar: string}>
    storage: Pick<Storage,'getItem'|'setItem'> & {flush?(): Promise<void | false>}
    progress(): Promise<Progress>
    returnToLobby(): Promise<void>
    mount(adapter: Adapter): void
    on<K extends keyof Events>(event: K, handler: NonNullable<Events[K]>): this
}
export function initGame(options: GameId | 'racing' | 'shooter' | {
    game: string
    origin?: string
    localOrigin?: string
    lobby?: string
    localLobby?: string
}): Promise<Game | null>
export const Hoprift: {init: typeof initGame}
