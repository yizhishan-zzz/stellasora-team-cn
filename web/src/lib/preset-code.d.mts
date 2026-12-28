export const DEFAULT_HARMONY_LEVELS: readonly number[]
export const HARMONY_SLOTS: readonly { mainIndex: number; hk: 'h1' | 'h2' }[]
export function normalizeHarmonyLevels(input: readonly unknown[] | null | undefined): number[]
export function plainPresetCode(code: string): string
export function noteItemId(key: string | number): number | null
export function evaluateHarmonyLevels(mainPatterns: readonly ({ harmony?: { levels?: Record<string, number>[] }[] } | undefined | null)[], notes: Record<number | string, number>): number[]
export type HarmonySolution = { ok: true; notes: Record<number, number>; target: number[]; actual: number[] } | { ok: false; reason: 'incomplete-patterns' | 'missing-harmony-table' | 'unknown-note' | 'conflict'; notes?: Record<number, number>; target?: number[]; actual?: number[]; mainIndex?: number; hk?: string; key?: string }
export function solveHarmonyNotes(mainIds: readonly (string | null | undefined)[], patterns: readonly { id: string; sid?: number | string | null; harmony?: { levels?: Record<string, number>[] }[] }[], harmonyLevels?: readonly number[] | null): HarmonySolution
export function packPatternPresetCode(plainCode: string, mainIds: readonly (string | null | undefined)[], subIds: readonly (string | null | undefined)[], patterns: readonly { id: string; sid?: number | string | null; harmony?: { levels?: Record<string, number>[] }[] }[], harmonyLevels?: readonly number[] | null): string
export function unpackPatternPresetCode(code: string): { plainCode: string; mainIds: number[]; subIds: number[]; notes: Record<number, number>; hasHeartSection: boolean; officialPatternSection: boolean } | null
