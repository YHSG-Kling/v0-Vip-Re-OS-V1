/** Hand adjudications for scripts/orphan-export-census.ts. Each `at` is [file, line, token] and is checked against the tree. */
export type Verdict = "WIRE" | "DUPLICATE" | "REGISTRY-REACHED" | "RULE-REIMPLEMENTED" | "PROOF-HELPER" | "UNRESOLVED"
export interface Adjudication { verdict: Verdict; say: string; at: Array<[string, number, string]>; manager?: string; outcome?: string }
export const ADJUDICATIONS: Record<string, Adjudication> = {}
export const TOP_20: string[] = []
