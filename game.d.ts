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
    readonly settings: SettingsFactory
    game: string
    lobby: string
    player?: Readonly<{name: string; avatar: string}>
    storage: Pick<Storage,'getItem'|'setItem'> & {flush?(): Promise<void | false>}
    progress(): Promise<Progress>
    returnToLobby(): Promise<void>
    mount(adapter: Adapter): void
    on<K extends keyof Events>(event: K, handler: NonNullable<Events[K]>): this
}
/** Local only. No lobby, social, session, cloud or result APIs. */
export interface PreviewGame {
    readonly settings: SettingsFactory
    readonly game: string
    readonly player: NonNullable<Game['player']>
    readonly storage: Pick<Storage,'getItem'|'setItem'>
    progress(): Promise<Progress>
    /** Reuse the instance across rounds. Disposal permanently invalidates storage and progress. */
    dispose(): void
}
export function createPreviewGame(options: {projectId: string}): PreviewGame
export function initGame(options: GameId | 'racing' | 'shooter' | {
    game: string
    origin?: string
    localOrigin?: string
    lobby?: string
    localLobby?: string
}): Promise<Game | null>
export const Hoprift: {init: typeof initGame}

type SharedName = 'graphics'|'cap'|'targetFps'|'showFps'|'hud'|'language'|'muted'|'music'|'master'|'world'|'effects'
export interface SettingRule {
    default?: unknown
    shared?: SharedName
    min?: number
    max?: number
    integer?: boolean
    options?: readonly unknown[]
    validate?(value: any): boolean
    encode?(value: any): unknown
    decode?(value: any): unknown
    label?: string
    type?: string
}
export const commonSettings: Record<SharedName, SettingRule>
export interface SettingsFactory {
    create(categories: Record<string, Record<string, boolean | SettingRule>>,
        options?: {key?: string; migrate?(saved: Record<string, any>): Record<string, any>}): {
        values: Record<string, any>
        rules: Map<string, SettingRule & {category: string}>
        set(name: string, value: unknown): boolean
        save(): boolean
        reset(category?: string): boolean
        override(name: string, enabled?: boolean): boolean
        onChange(listener: (values: Record<string, any>, changed: string[]) => void): () => boolean
    }
}
export function standaloneSettings(game: string): SettingsFactory
export function inputCode(event: KeyboardEvent | MouseEvent | WheelEvent): string
export function keyLabel(code: string, labels?: Record<string, string>): string
export function hotkeys<T extends Record<string, string | string[]>>(defaults: T,
    options?: {held?: string[]; fallback?: string[]}): {
    default: T
    validate(value: unknown): boolean
    restore(saved?: Partial<T>): T
    action(map: T, code: string): string | undefined
    bind(map: T, action: string, code: string, index?: number): false | 'assigned' | 'swapped'
}
