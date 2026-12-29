export interface FuzzyMatchResult {
  score: number
  details: {
    nameScore: number
    emailScore: number
    phoneScore: number
    nameWeight: number
    emailWeight: number
    phoneWeight: number
  }
}

/** The dedup auto-merge threshold (overall weighted score). */
export const DEDUP_MERGE_THRESHOLD = 0.75

/**
 * isConfidentMatch — PURE. Whether a fuzzy result is strong enough to AUTO-MERGE.
 *
 * The overall score is a weighted average over the fields PRESENT in both records, so
 * a NAME-only match normalizes to a perfect 1.0 (0.3 / 0.3) — which would auto-merge two
 * DIFFERENT people who happen to share a name (PII conflation). An auto-merge therefore
 * requires a STRONG IDENTIFIER match: an exact email OR an exact phone. Name similarity
 * alone is never sufficient (a name-only record proceeds to enrichment and is re-deduped
 * once it has a real identifier).
 */
export function isConfidentMatch(result: FuzzyMatchResult, threshold: number = DEDUP_MERGE_THRESHOLD): boolean {
  const hasStrongIdentifier = result.details.emailScore === 1.0 || result.details.phoneScore === 1.0
  return result.score >= threshold && hasStrongIdentifier
}

export function calculateFuzzyMatch(
  record1: { first_name?: string | null; last_name?: string | null; email?: string | null; phone?: string | null },
  record2: { first_name?: string | null; last_name?: string | null; email?: string | null; phone?: string | null }
): FuzzyMatchResult {
  
  let totalScore = 0
  let totalWeight = 0
  
  const details = {
    nameScore: 0,
    emailScore: 0,
    phoneScore: 0,
    nameWeight: 0,
    emailWeight: 0,
    phoneWeight: 0,
  }

  if (record1.first_name && record1.last_name && record2.first_name && record2.last_name) {
    // Wave 159 Dec 22 (lane RF, IR-B1): names are compared on their LETTERS — "José" and "Jose", "O'Neil" and "ONeil" are one
    // spelling. The score never reads where a name comes from; a diacritic or an apostrophe is formatting, not identity.
    const name1 = foldNameForMatch(`${record1.first_name} ${record1.last_name}`)
    const name2 = foldNameForMatch(`${record2.first_name} ${record2.last_name}`)
    
    const distance = levenshteinDistance(name1, name2)
    const maxLength = Math.max(name1.length, name2.length)
    const nameScore = maxLength > 0 ? 1 - (distance / maxLength) : 0

    details.nameScore = nameScore
    details.nameWeight = 0.3
    totalScore += nameScore * 0.3
    totalWeight += 0.3
  }

  if (record1.email && record2.email) {
    const email1 = record1.email.toLowerCase().trim()
    const email2 = record2.email.toLowerCase().trim()
    const emailScore = email1 === email2 ? 1.0 : 0.0

    details.emailScore = emailScore
    details.emailWeight = 0.35
    totalScore += emailScore * 0.35
    totalWeight += 0.35
  }

  if (record1.phone && record2.phone) {
    const phone1 = normalizePhone(record1.phone)
    const phone2 = normalizePhone(record2.phone)
    const phoneScore = phone1 === phone2 ? 1.0 : 0.0

    details.phoneScore = phoneScore
    details.phoneWeight = 0.35
    totalScore += phoneScore * 0.35
    totalWeight += 0.35
  }

  const finalScore = totalWeight > 0 ? totalScore / totalWeight : 0

  return {
    score: finalScore,
    details,
  }
}

function levenshteinDistance(str1: string, str2: string): number {
  const m = str1.length
  const n = str2.length
  const dp: number[][] = Array(m + 1).fill(null).map(() => Array(n + 1).fill(0))

  for (let i = 0; i <= m; i++) dp[i][0] = i
  for (let j = 0; j <= n; j++) dp[0][j] = j

  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      if (str1[i - 1] === str2[j - 1]) {
        dp[i][j] = dp[i - 1][j - 1]
      } else {
        dp[i][j] = Math.min(
          dp[i - 1][j] + 1,
          dp[i][j - 1] + 1,
          dp[i - 1][j - 1] + 1
        )
      }
    }
  }

  return dp[m][n]
}

function normalizePhone(phone: string): string {
  return phone.replace(/\D/g, '')
}

/**
 * PURE — a name reduced to its letters for comparison: Unicode-decomposed with the combining marks dropped (é → e, ñ → n),
 * lower-cased, every run of non-letters (hyphen, apostrophe, period, space) collapsed to one space. THE one name fold — the
 * identity verdict (lib/contact-pipeline/contact-capture.ts bestCaptureMatch) compares names with it too.
 */
export function foldNameForMatch(name: string | null | undefined): string {
  return String(name ?? '').normalize('NFKD').replace(/\p{M}+/gu, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
}

// ─────────────────────────────────────────────────────────────────────────────
// TOMBSTONE (wave 159 Dec 23, lane ID — orphan doctrine §1.1: a duplicate verdict merged onto the survivor, then deleted).
// `inboundSenderMatch` (with its `InboundSenderMatch` type) decided an inbound sender by ROW COUNT — one row from a
// case-sensitive `.or("email.eq.…,phone_digits.in.(…)")` read was "that record", two were ambiguous — and never compared a name,
// never read the second phone and never folded the e-mail's case. `senderPhoneDigitForms` built the router's digit forms for
// that read. Both are replaced by THE sender verdict: lib/contact-pipeline/contact-capture.ts:2279 resolveSenderIdentity
// (candidates through findCaptureCandidates :413 — whose captureIdentityKeys :391 already asks both North American digit forms
// on both phone fields — and findOpenLeadsForPerson, decided by bestCaptureMatch :2151 tier by tier in judgeIdentityTiers :2218).
// The only caller, app/api/providers/inbound/route.ts Steps 3–4, now calls the survivor; the held shape it returned is the
// survivor's `TieredIdentity` 'held' variant.
// ─────────────────────────────────────────────────────────────────────────────
