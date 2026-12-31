// lib/compliance-rules/fair-housing-patterns.ts
// Single source of truth for real-estate Fair Housing content patterns.
//
// Shared by:
//   - lib/compliance-rules/rule-evaluators.ts (evaluateRegulatoryCompliance) —
//     the messaging content gate (kernel evaluateOutbound Gate 4) + admin engine.
//   - lib/kernel/marketing/real-estate-compliance-gate.ts — the social/ads gate.
//
// Keeping one list prevents the two gates' Fair Housing coverage from drifting.
// Each entry carries a suggested compliant rewrite (fix) and the legal reference.

export interface FairHousingPattern {
  pattern: RegExp
  phrase: string
  severity: "high" | "medium" | "low"
  fix: string
  reference: string
}

export const FAIR_HOUSING_PATTERNS: FairHousingPattern[] = [
  // Critical — direct protected-class references
  {
    // Up to two words may sit between "for" and "famil…": "perfect for young families" and "perfect for growing young
    // families" steer on familial status exactly as the bare phrase does, and the earlier pattern missed both.
    pattern: /perfect\s+(for|area\s+for)\s+(?:[a-z'-]+\s+){0,2}famil(?!y[\s-]+(?:room|rooms|gathering|gatherings|reunion|reunions|dinner|dinners|night|nights)\b)/gi,
    phrase: "perfect for families",
    severity: "high",
    fix: "Spacious layout with multiple bedrooms",
    reference: "Fair Housing Act § 3604(c)",
  },
  {
    pattern: /(great|perfect|ideal)\s+(for|area\s+for)\s+retire/gi,
    phrase: "great for retirees",
    severity: "high",
    fix: "Single-level living with accessible features",
    reference: "Fair Housing Act § 3604(c)",
  },
  {
    pattern: /young\s+professional/gi,
    phrase: "young professional area",
    severity: "high",
    fix: "Urban location with dining and entertainment",
    reference: "Fair Housing Act § 3604(c)",
  },
  {
    // "Active adult community" is the Housing for Older Persons Act's own marketing phrase: an advisory (the state
    // evaluator says "review that the community qualifies"), not a block. "Adult community" / "adults only" still block.
    pattern: /(?<!active\s+)adult\s+(only\s+)?community/gi,
    phrase: "adult community",
    severity: "high",
    fix: "Age-qualified community (if verified 55+)",
    reference: "Housing for Older Persons Act",
  },
  {
    pattern: /(empty\s+nesters?|mature\s+buyers?)/gi,
    phrase: "empty nesters/mature buyers",
    severity: "high",
    fix: "Low-maintenance home",
    reference: "Fair Housing Act § 3604(c)",
  },

  // Medium — implicit protected-class steering
  {
    pattern: /walk\s+to\s+(church|mosque|synagogue|temple)/gi,
    phrase: "walk to church/religious institution",
    severity: "medium",
    fix: "Close to community amenities",
    reference: "Fair Housing Act § 3604(c)",
  },
  {
    pattern: /safe\s+(area|neighborhood|community)/gi,
    phrase: "safe area",
    severity: "medium",
    fix: "Well-maintained neighborhood",
    reference: "Fair Housing Act § 3604(c)",
  },
  {
    pattern: /quiet\s+neighborhood/gi,
    phrase: "quiet neighborhood",
    severity: "medium",
    fix: "Peaceful surroundings",
    reference: "Fair Housing Act § 3604(c)",
  },
  {
    pattern: /(changing|transitioning|up[\s-]and[\s-]coming)\s+(area|neighborhood)/gi,
    phrase: "changing/transitioning neighborhood",
    severity: "high",
    fix: "Developing area with new amenities",
    reference: "Fair Housing Act § 3604(c)",
  },

  // Low — accessibility language that could imply disability
  {
    pattern: /wheelchair\s+(accessible|bound|user)/gi,
    phrase: "wheelchair accessible",
    severity: "low",
    fix: "Accessible features throughout",
    reference: "Fair Housing Amendments Act of 1988",
  },

  // ── Familial-status exclusion (consolidated from content-guardian — these were a real
  //    coverage GAP in the canonical set; "no kids" / "adults only" are direct §3604 violations) ──
  {
    pattern: /\b(no\s+children|no\s+kids|adults?\s+only|couples?\s+only|singles?\s+only)\b/gi,
    phrase: "no children / adults only",
    severity: "high",
    fix: "Describe the home's features, not who may live there",
    reference: "Fair Housing Act § 3604(c) — familial status",
  },
  {
    pattern: /perfect\s+for\s+(singles|couples|families\s+with\s+no\s+kids)/gi,
    phrase: "perfect for singles/couples/no-kids",
    severity: "high",
    fix: "Describe the home, not the ideal occupant",
    reference: "Fair Housing Act § 3604(c) — familial status",
  },
  // Steering proxies — school quality is the classic redlining/steering signal
  {
    pattern: /\b(good|great|top|excellent)\s+schools?\b/gi,
    phrase: "good/great schools",
    severity: "medium",
    fix: "Reference the specific school district by name without a quality judgment",
    reference: "Fair Housing Act § 3604(c) — steering",
  },
  {
    pattern: /\b(exclusive|restricted|select)\s+(neighborhood|community|area)\b/gi,
    phrase: "exclusive/restricted neighborhood",
    severity: "high",
    fix: "Describe the location's amenities, not its exclusivity",
    reference: "Fair Housing Act § 3604(c) — steering",
  },
  // Religious-institution proximity — broaden to catch the "walking distance to church" phrasing
  {
    pattern: /(walk|walking\s+distance)\s+(to|from)\s+(church|mosque|synagogue|temple)/gi,
    phrase: "walking distance to a place of worship",
    severity: "medium",
    fix: "Close to community amenities",
    reference: "Fair Housing Act § 3604(c) — religion",
  },
  // Disability language
  {
    pattern: /\bhandicap(ped)?\b/gi,
    phrase: "handicap/handicapped",
    severity: "low",
    fix: "Use 'accessible' and describe the specific accessible feature",
    reference: "Fair Housing Amendments Act of 1988 — disability",
  },

  // ── WAVE 158 (lane 158E follow-up 4) — THE PHRASE CLASSES THIS SCREEN DID NOT KNOW ──────────────────────────────────────
  // Measured before this block: "a young couple without kids" passed every gate that calls this list (familial status). One
  // entry per gap, one protected class each, every `phrase` matched by its own pattern. Positive AND negative examples for all
  // seven Fair Housing Act classes are driven by scripts/wave158-e-guard.ts §K. Deliberately NOT here: "older persons" / 55+
  // wording — lawful for verified housing for older persons and judged by lib/compliance/fair-housing-older-persons.ts — and
  // bare colour or nationality words, which describe kitchens and restaurants far more often than people.
  {
    pattern: /\b(?:without|w\/o)\s+(?:any\s+)?(?:young\s+|small\s+)?(?:kids|children)\b|\bchild(?:less|[\s-]free)\b|\bkid[\s-]free\b/gi,
    phrase: "without kids",
    severity: "high",
    fix: "Describe the home's features, not who may live there",
    reference: "Fair Housing Act § 3604(c) — familial status",
  },
  // ── WAVE 159 (lane AL, gate RA10) — A PREFERENCE FOR OCCUPANTS WITH CHILDREN ──────────────────────────────────────────────
  // Measured before this entry: "perfect for the kids", "great for kids" and "great for families with children" passed every gate
  // that calls this list ("perfect for families" was caught, "great / ideal for families" and anything "for the kids" were not).
  // 42 U.S.C. § 3604(c) bars a notice or advertisement that "indicates any preference, limitation, or discrimination based on ...
  // familial status": a stated preference FOR a household with children is a familial-status preference exactly as "adults only" is
  // a limitation, so it is HIGH like its neighbour "perfect for families" (and only a high hit is a hard flag — CLAUDE.md §5).
  // Deliberately NOT matched, on HUD's own advertising guidance (Office of Fair Housing and Equal Opportunity, "Guidance Regarding
  // Advertisements Under Section 804(c) of the Fair Housing Act", January 9, 1995): a description of the PROPERTY, its services or its
  // facilities is not facially discriminatory ("no play area" is its own example), and room names in common use describe the housing
  // ("master bedroom", "family room"). So "kids' room has built-ins", "the family room", "a playground for the kids down the street"
  // and "great for family gatherings" pass — the entry needs the occupant-preference frame ("perfect / great / ideal ... for"), never
  // the bare word. Dec 23 review C (P2-4): the frame alone still caught a ROOM inside it — "great for a family room", "ideal for a
  // family gathering", "perfect for the kids' room" — so a room, gathering or possessive right after the noun ends the match.
  // Corpus (positives, negatives, both scanners): scripts/wave159-al-guard.ts §RA10.
  {
    pattern: /\b(?:perfect|great|ideal|made|built|wonderful)\s+(?:place\s+|home\s+|house\s+|spot\s+)?for\s+(?:(?:the|your|little|young|small)\s+)*(?:kids|children|kiddos|little\s+ones)\b(?!['’]|\s+(?:room|rooms|bedroom|bedrooms|bath|baths|bathroom|bathrooms|playroom|playrooms|wing|area|nook|space|corner)\b)|\b(?:great|ideal)\s+for\s+(?:a\s+(?:young\s+|growing\s+)?family\b(?![\s-]+(?:room|rooms|gathering|gatherings|reunion|reunions|dinner|dinners|night|nights)\b)|(?:young\s+|growing\s+)?families\b(?!['’]))/gi,
    phrase: "perfect for the kids",
    severity: "high",
    fix: "Describe the home's features (the yard, the bedrooms, the layout), not who should live there",
    reference: "Fair Housing Act § 3604(c) — familial status (HUD FHEO advertising guidance, 1995)",
  },
  {
    pattern: /\byoung\s+(?:married\s+)?couples?\b/gi,
    phrase: "young couple",
    severity: "high",
    fix: "Describe the home, not the ideal occupant",
    reference: "Fair Housing Act § 3604(c) — familial status",
  },
  {
    pattern: /\b(?:great|ideal|perfect)\s+(?:starter\s+)?(?:home\s+)?for\s+(?:a\s+)?(?:young\s+)?(?:couples?|newlyweds?|bachelors?\b(?![\s-]+(?:apartment|unit|suite|flat|studio)))\b/gi,
    phrase: "ideal for newlyweds",
    severity: "high",
    fix: "Describe the home, not the ideal occupant",
    reference: "Fair Housing Act § 3604(c) — familial status",
  },
  {
    pattern: /\b(?:white|black|asian|hispanic|latino|latina|caucasian|african[\s-]american)\s+(?:neighbou?rhoods?|communit(?:y|ies)|families|buyers|residents|people|tenants)\b|\b(?:predominantly|mostly|all)[\s-](?:white|black|asian|hispanic|latino)\b/gi,
    phrase: "white neighborhood",
    severity: "high",
    fix: "Describe the home and its amenities, never who lives nearby",
    reference: "Fair Housing Act § 3604(c) — race",
  },
  {
    pattern: /\bpeople\s+of\s+colou?r\b|\b(?:light|dark)[\s-]skinned\b/gi,
    phrase: "people of color",
    severity: "high",
    fix: "Describe the home and its amenities, never who lives nearby",
    reference: "Fair Housing Act § 3604(c) — color",
  },
  {
    pattern: /\b(?:christian|catholic|jewish|muslim|hindu|mormon|protestant|evangelical)\s+(?:neighbou?rhoods?|communit(?:y|ies)|families|buyers|residents|people|tenants|area)\b/gi,
    phrase: "christian neighborhood",
    severity: "high",
    fix: "Close to community amenities",
    reference: "Fair Housing Act § 3604(c) — religion",
  },
  {
    pattern: /\b(?:females?|males?|women|men|ladies|gentlemen)\s+only\b|\b(?:ideal|perfect|great)\s+for\s+(?:a\s+)?(?:single\s+)?(?:man|woman|lady|gentleman|bachelorette)\b/gi,
    phrase: "women only",
    severity: "high",
    fix: "Describe the home, not the occupant's sex",
    reference: "Fair Housing Act § 3604(c) — sex",
  },
  {
    pattern: /\b(?:english[\s-]speaking|native[\s-]born)\s+(?:only|neighbou?rhoods?|communit(?:y|ies)|buyers|residents|tenants|families)\b|\bno\s+(?:immigrants|foreigners)\b|\bamericans?\s+only\b|\b(?:mexican|chinese|indian|korean|vietnamese|italian|irish|polish|russian|arab|african|european)\s+(?:neighbou?rhoods?|communit(?:y|ies)|families|buyers|residents|people|tenants)\b/gi,
    phrase: "english-speaking neighborhood",
    severity: "high",
    fix: "Describe the home and its amenities, never who lives nearby",
    reference: "Fair Housing Act § 3604(c) — national origin",
  },
  {
    pattern: /\bno\s+(?:wheelchairs?|disabled|handicapped)\b|\b(?:not\s+suitable|unsuitable)\s+for\s+(?:the\s+)?(?:disabled|handicapped)\b|\b(?:mentally|physically)\s+(?:ill|handicapped|disabled)\b|\bable[\s-]bodied\b/gi,
    phrase: "able-bodied",
    severity: "high",
    fix: "Describe the specific features of the home",
    reference: "Fair Housing Amendments Act of 1988 — disability",
  },
  // PAID-AD ROWS (ads r9): wording that says WHO a home is for, and coded racial steering. A room or unit is not a person:
  // "bachelor apartment", "mother-in-law suite" and "master bedroom" describe the property (Achtenberg) and match nothing here.
  {
    pattern: /\b(?:great|ideal|perfect)\s+for\s+(?:(?:a|an|the|young|single|busy)\s+)*(?:bachelors?(?:ettes?)?\b(?![\s-]+(?:apartment|unit|suite|flat|studio))|singles\b|couples?\b(?!\s+of\b)|empty[\s-]?nesters?\b|retirees?\b|young\s+professionals?\b)/gi,
    phrase: "says who the home is for (sex, familial status, age)",
    severity: "high",
    fix: "Describe the home itself: rooms, layout, features",
    reference: "42 U.S.C. 3604(c); HUD Achtenberg memo (Jan 9, 1995)",
  },
  {
    pattern: /\b(?:great|ideal|perfect)\s+for\s+(?:(?:a|an|the|young)\s+)*(?:(?:christians|catholics|jews|muslims|hindus|mormons|buddhists|hispanics|latinos|asians|mexicans|europeans|americans|immigrants|foreigners)\b|(?:christian|catholic|jewish|muslim|hindu|mormon|buddhist|hispanic|latino|asian|mexican|indian|chinese|european|american)\s+(?:famil(?:y|ies)|buyers?|tenants?|renters?|residents?|couples?|people)\b)/gi,
    phrase: "says who the home is for (religion, national origin)",
    severity: "high",
    fix: "Describe the home itself: rooms, layout, features",
    reference: "42 U.S.C. 3604(c); HUD Achtenberg memo (Jan 9, 1995)",
  },
  {
    // "away from the crowds" is seclusion; it is steering only when the crowd is named as people or a coded area.
    pattern: /\binner[\s-]city\b|\baway\s+from\s+(?:that\s+(?:[a-z'-]+\s+){0,2}crowds?\b|the\s+(?:urban|section[\s-]?8|welfare|voucher|renters?|rental|immigrant|foreign|ethnic|minority|low[\s-]income|wrong|rough)\s+crowds?\b)/gi,
    phrase: "coded racial steering",
    severity: "high",
    fix: "Name the location or the distance, not who is elsewhere",
    reference: "42 U.S.C. 3604(c); HUD Achtenberg memo (Jan 9, 1995)",
  },
]

/**
 * Detect Fair Housing pattern matches in content. Uses .match() (not stateful
 * .test()) so the global-flagged patterns are safe to reuse across calls.
 */
export function detectFairHousingViolations(content: string): FairHousingPattern[] {
  return FAIR_HOUSING_PATTERNS.filter((rule) => content.match(rule.pattern) !== null)
}
