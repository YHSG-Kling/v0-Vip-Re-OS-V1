-- OWNER SQL PACKET — NOT APPLIED — Wave 159
-- Line 1 states this packet's status. The integrator applies this packet (project hrvaqgvukzxfskkcrwbt).
--
-- m1606 — PHRASE PATTERNS FOR THE 37 PATTERNLESS STATE FAIR-HOUSING ROWS (wave 160, lane NAT-1)
--
-- WHY. 37 active enforce rows of public.state_protected_classes (all from scripts/1065) had no pattern, so the evaluator
-- matched the bare class name and held ordinary listing copy ("the age of the roof", "a great source of income"). The code
-- now makes a violation from patterns only (lib/compliance-rules/state-fair-housing.ts); without this packet those rows
-- only advise. DATA ONLY: no table, column, constraint, policy or function. Apply after or with the code.
--
-- SOURCES. HUD's 1995 advertising memorandum, 42 U.S.C. 3604(c) and each state's agency, cited per row in
-- source_citations. HONEST LIMIT: the phrases are written in the manner of that guidance; they are not quotations, and the
-- agency pages were not reviewed line by line. The HUD memo does not itself reach marital, military or income classes;
-- those rest on the state statute in regulation_reference. A compliance officer or counsel should read the phrases.
--
-- STEP 0 / BEFORE (read-only; expect targets = 37, with_patterns = 0):
--   SELECT count(*) AS targets, count(*) FILTER (WHERE cardinality(patterns) > 0) AS with_patterns
--     FROM public.state_protected_classes
--    WHERE is_active AND enforcement_mode = 'enforce' AND rule_scope = 'advertising' AND provenance = 'seed'
--      AND cardinality(patterns) = 0;
-- AFTER (expect the same query's targets = 0, and stamped = 37):
--   SELECT count(*) AS stamped, min(cardinality(patterns)) AS fewest, min(jsonb_array_length(source_citations)) AS cites
--     FROM public.state_protected_classes WHERE evidence ? 'm1606_prior_citations';
--
-- ROLLBACK (restores exactly the rows this packet stamped):
--   BEGIN;
--   UPDATE public.state_protected_classes
--      SET patterns = ARRAY[]::text[], source_citations = evidence->'m1606_prior_citations',
--          evidence = evidence - 'm1606_prior_citations'
--    WHERE evidence ? 'm1606_prior_citations';
--   COMMIT;

BEGIN;

DO $m1606$
DECLARE n integer;
BEGIN
  WITH target(state_code, protected_class) AS (VALUES
    ('CA','ancestry'),
    ('CA','gender identity'),
    ('NY','sexual orientation'),
    ('NY','gender identity'),
    ('NY','age'),
    ('NY','marital status'),
    ('NY','military status'),
    ('MA','marital status'),
    ('MA','sexual orientation'),
    ('MA','gender identity'),
    ('MA','age'),
    ('MA','veteran or military'),
    ('MA','genetic information'),
    ('MD','sexual orientation'),
    ('MD','gender identity'),
    ('MD','marital status'),
    ('MD','military status'),
    ('CO','source of income'),
    ('CO','sexual orientation'),
    ('CO','gender identity'),
    ('CO','marital status'),
    ('CO','creed'),
    ('CO','military status'),
    ('WA','sexual orientation'),
    ('WA','gender identity'),
    ('WA','marital status'),
    ('WA','honorably discharged veteran or military'),
    ('IL','source of income'),
    ('IL','sexual orientation'),
    ('IL','marital status'),
    ('IL','military status'),
    ('IL','age (40+)'),
    ('NJ','source of income'),
    ('NJ','sexual orientation'),
    ('NJ','marital status'),
    ('NJ','civil union status'),
    ('NJ','military service')
  ), phrase(protected_class, patterns) AS (VALUES
    ('ancestry', ARRAY['\bno\s+(?:foreigners|immigrants)\b', '\b(?:americans|american[- ]born)\s+(?:(?:applicants|tenants|buyers)\s+)?only\b', '\benglish[- ]speak(?:ing|ers)\s+(?:(?:tenants|applicants|buyers)\s+)?only\b']::text[]),
    ('gender identity', ARRAY['\bno\s+transgender\b', '\bno\s+(?:trans|non[- ]?binary)\s+(?:people|persons?|tenants?|applicants?|buyers?)\b', '\bcisgender\s+(?:(?:tenants|applicants|buyers|roommates)\s+)?(?:only|preferred)\b']::text[]),
    ('sexual orientation', ARRAY['\b(?:straight|heterosexual)\s+(?:couples?|tenants?|applicants?|buyers?|people)\s+(?:only|preferred)\b', '\bno\s+(?:gays|lesbians|homosexuals)\b', '\bno\s+(?:gay|lesbian|lgbtq?\+?)\s+(?:couples?|tenants?|applicants?|buyers?|people)\b']::text[]),
    ('age', ARRAY['\badults?\s+only\b', '\bno\s+(?:seniors|elderly)\b(?!\s+discounts?)', '\b(?:young|younger)\s+(?:tenants|applicants|buyers|professionals|people|couples)\s+(?:only|preferred|wanted)\b', '\bunder\s+\d{2}\s+(?:(?:tenants|applicants|buyers)\s+)?(?:only|preferred)\b']::text[]),
    ('age (40+)', ARRAY['\bno\s+(?:seniors|elderly|retirees)\b(?!\s+discounts?)', '\b(?:young|younger)\s+(?:tenants|applicants|buyers|professionals|people|couples)\s+(?:only|preferred|wanted)\b', '\bunder\s+40\s+(?:(?:tenants|applicants|buyers)\s+)?(?:only|preferred)\b', '\bno\s+one\s+over\s+(?:40|45|50|55|60)\b']::text[]),
    ('marital status', ARRAY['\bmarried\s+(?:couples?|tenants?|applicants?|buyers?)\s+(?:only|preferred)\b', '\bno\s+(?:single|unmarried)\s+(?:people|persons?|tenants?|applicants?|buyers?|couples?|men|women|moms?|mothers?|dads?|fathers?|parents?)\b', '\bsingles\s+only\b']::text[]),
    ('civil union status', ARRAY['\bno\s+civil[- ]union(?:ed)?\s+(?:couples?|partners?)\b', '\blegally\s+married\s+couples?\s+only\b']::text[]),
    ('military status', ARRAY['\bno\s+(?:active[- ]duty\s+|retired\s+)?(?:military|veterans?)\b(?!\s+(?:base|bases|installations?|discounts?|housing|gates?|traffic|flights?|noise|administration|affairs|memorial|park|highway|hospital|jets?|aircraft|day))', '\bcivilians?\s+only\b', '\bnot\s+(?:renting\s+to|accepting)\s+(?:military|veterans|service\s*members)\b']::text[]),
    ('veteran or military', ARRAY['\bno\s+(?:active[- ]duty\s+|retired\s+)?(?:military|veterans?)\b(?!\s+(?:base|bases|installations?|discounts?|housing|gates?|traffic|flights?|noise|administration|affairs|memorial|park|highway|hospital|jets?|aircraft|day))', '\bcivilians?\s+only\b', '\bnot\s+(?:renting\s+to|accepting)\s+(?:military|veterans|service\s*members)\b']::text[]),
    ('military service', ARRAY['\bno\s+(?:active[- ]duty\s+|retired\s+)?(?:military|veterans?)\b(?!\s+(?:base|bases|installations?|discounts?|housing|gates?|traffic|flights?|noise|administration|affairs|memorial|park|highway|hospital|jets?|aircraft|day))', '\bcivilians?\s+only\b', '\bnot\s+(?:renting\s+to|accepting)\s+(?:military|veterans|service\s*members)\b']::text[]),
    ('honorably discharged veteran or military', ARRAY['\bno\s+(?:active[- ]duty\s+|retired\s+)?(?:military|veterans?)\b(?!\s+(?:base|bases|installations?|discounts?|housing|gates?|traffic|flights?|noise|administration|affairs|memorial|park|highway|hospital|jets?|aircraft|day))', '\bcivilians?\s+only\b', '\bnot\s+(?:renting\s+to|accepting)\s+(?:military|veterans|service\s*members)\b']::text[]),
    ('genetic information', ARRAY['\bno\s+(?:genetic|hereditary)\s+(?:conditions?|disorders?|diseases?)\b', '\bgenetic\s+(?:test(?:ing|\s+results?)?|screening)\s+required\b']::text[]),
    ('creed', ARRAY['\b(?:christians?|catholics?|jewish|jews|muslims?|hindus?)\s+(?:(?:tenants|applicants|buyers)\s+)?(?:only|preferred)\b', '\bno\s+(?:atheists|muslims|jews|christians)\b', '\bmust\s+share\s+our\s+(?:faith|religious\s+beliefs)\b']::text[]),
    ('source of income', ARRAY['\b(?:no|not\s+accepting|do\s+not\s+accept|don.?t\s+(?:accept|take))\s+(?:section\s*8|(?:housing\s+(?:choice\s+)?)?vouchers?|ssi|ssdi|public\s+assistance|government\s+assistance)\b', '\bsection\s*8\s+(?:not\s+accepted|need\s+not\s+apply)\b', '\b(?:employed|working)\s+(?:applicants|tenants|professionals)\s+only\b', '\bmust\s+be\s+(?:(?:gainfully|currently)\s+)?employed\s+to\s+(?:apply|rent|qualify)\b']::text[])
  ), cite(state_code, citations) AS (VALUES
    ('CA', '[{"title": "HUD memorandum (R. Achtenberg, 9 January 1995), Guidance Regarding Advertisements Under Section 804(c) of the Fair Housing Act"}, {"title": "42 U.S.C. 3604(c)", "url": "https://www.law.cornell.edu/uscode/text/42/3604"}, {"title": "California Civil Rights Department, housing discrimination guidance", "url": "https://calcivilrights.ca.gov/housing/"}]'::jsonb),
    ('NY', '[{"title": "HUD memorandum (R. Achtenberg, 9 January 1995), Guidance Regarding Advertisements Under Section 804(c) of the Fair Housing Act"}, {"title": "42 U.S.C. 3604(c)", "url": "https://www.law.cornell.edu/uscode/text/42/3604"}, {"title": "New York State Division of Human Rights, fair housing guidance"}]'::jsonb),
    ('MA', '[{"title": "HUD memorandum (R. Achtenberg, 9 January 1995), Guidance Regarding Advertisements Under Section 804(c) of the Fair Housing Act"}, {"title": "42 U.S.C. 3604(c)", "url": "https://www.law.cornell.edu/uscode/text/42/3604"}, {"title": "Massachusetts Commission Against Discrimination, fair housing guidance"}]'::jsonb),
    ('MD', '[{"title": "HUD memorandum (R. Achtenberg, 9 January 1995), Guidance Regarding Advertisements Under Section 804(c) of the Fair Housing Act"}, {"title": "42 U.S.C. 3604(c)", "url": "https://www.law.cornell.edu/uscode/text/42/3604"}, {"title": "Maryland Commission on Civil Rights, fair housing guidance", "url": "https://mccr.maryland.gov/"}]'::jsonb),
    ('CO', '[{"title": "HUD memorandum (R. Achtenberg, 9 January 1995), Guidance Regarding Advertisements Under Section 804(c) of the Fair Housing Act"}, {"title": "42 U.S.C. 3604(c)", "url": "https://www.law.cornell.edu/uscode/text/42/3604"}, {"title": "Colorado Civil Rights Division, fair housing guidance"}]'::jsonb),
    ('WA', '[{"title": "HUD memorandum (R. Achtenberg, 9 January 1995), Guidance Regarding Advertisements Under Section 804(c) of the Fair Housing Act"}, {"title": "42 U.S.C. 3604(c)", "url": "https://www.law.cornell.edu/uscode/text/42/3604"}, {"title": "Washington State Human Rights Commission, fair housing guidance", "url": "https://www.hum.wa.gov/fair-housing"}]'::jsonb),
    ('IL', '[{"title": "HUD memorandum (R. Achtenberg, 9 January 1995), Guidance Regarding Advertisements Under Section 804(c) of the Fair Housing Act"}, {"title": "42 U.S.C. 3604(c)", "url": "https://www.law.cornell.edu/uscode/text/42/3604"}, {"title": "Illinois Department of Human Rights, fair housing guidance", "url": "https://dhr.illinois.gov/"}]'::jsonb),
    ('NJ', '[{"title": "HUD memorandum (R. Achtenberg, 9 January 1995), Guidance Regarding Advertisements Under Section 804(c) of the Fair Housing Act"}, {"title": "42 U.S.C. 3604(c)", "url": "https://www.law.cornell.edu/uscode/text/42/3604"}, {"title": "New Jersey Division on Civil Rights, fair housing guidance"}]'::jsonb)
  )
  UPDATE public.state_protected_classes s
     SET patterns = p.patterns,
         evidence = s.evidence || jsonb_build_object('m1606_prior_citations', s.source_citations),
         source_citations = s.source_citations || c.citations
    FROM target t
    JOIN phrase p ON p.protected_class = t.protected_class
    JOIN cite c ON c.state_code = t.state_code
   WHERE s.state_code = t.state_code AND s.protected_class = t.protected_class
     AND s.is_active AND s.enforcement_mode = 'enforce' AND s.provenance = 'seed' AND cardinality(s.patterns) = 0;
  GET DIAGNOSTICS n = ROW_COUNT;
  -- All 37 or none: a different count means the live rows are not the ones this packet was written against.
  IF n <> 37 THEN RAISE EXCEPTION 'm1606: expected 37 patternless rows, matched %', n; END IF;
END
$m1606$;

COMMIT;
