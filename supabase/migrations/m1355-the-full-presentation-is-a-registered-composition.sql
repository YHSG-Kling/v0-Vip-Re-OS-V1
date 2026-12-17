-- OWNER APPROVED AND APPLIED 2026-12-16 via Supabase MCP (project hrvaqgvukzxfskkcrwbt) by the integrator under the owner's written authorization of 2026-12-15 — ledger 20261216041048 m1355_the_full_presentation_is_a_registered_composition; BEFORE/AFTER readback and rolled-back probes are kept outside git (round QZ evidence 02-applies.md §41). — Wave 159
-- m1355 — Wave 159 (lane 159V, gate G159-08): register the FullListingPresentation composition.
--
-- The whole pre-listing presentation: the approved chapter clips (ListingSectionReel renders) in deck order, an
-- optional front and back brand card from the tenant's brand kit, and a final call to action
-- (remotion/FullListingPresentation.tsx; planned by lib/video/full-presentation-composition.ts).
--
-- FAIL-CLOSED UNTIL APPLIED: the render door (app/api/internal/remotion/render-composition/route.ts) refuses a
-- composition with no registry row ("composition_not_registered"), and the queueing door
-- (lib/video/playable-video.ts queueFullPresentation) checks the row FIRST and answers "owner-held" without
-- queueing anything. Nothing is rendered, charged or sent before this row exists.
--
-- duration_frames is the CAP (16530 = 551 s: the listing_presentation_full body max of 540 s in
-- lib/video/duration-model.ts plus 11 s of brand cards and call to action), mirrored in lib/remotion/composition-geometry.ts and remotion/Root.tsx; the real
-- length is the planned timeline. tier_access matches ListingSectionReel (m181), whose renders it assembles.
-- Every CHECK value used here is in scripts/check-vocabularies.ts (category 'presentation', orientation 'horizontal').
-- supports_bookends false and thumbnail_composition_id 'VideoCoverThumb' match lib/video/finish-spec.ts
-- (FullListingPresentation: bookends:false, thumbnail:true): no stock bookends over the chapters, one share card
-- (staged by queueFullPresentation through companionCard) so the whole can travel in an e-mail as a clickable poster.
insert into public.remotion_compositions (
  composition_id, display_name, category, orientation, width, height,
  duration_frames, fps, requires_did_avatar, requires_voiceover, tier_access,
  is_active, seo_title, seo_description, thumbnail_composition_id,
  supports_bookends, stock_intro_category, stock_outro_category, asset_manager_notes
) values (
  'FullListingPresentation', 'Full Listing Presentation',
  'presentation', 'horizontal', 1920, 1080, 16530, 30, false, false, array['solo_agent'],
  true,
  'The full pre-listing presentation',
  'Every approved chapter of the seller''s pre-listing presentation in order, with the brokerage''s brand cards and a call to action.',
  'VideoCoverThumb', false, null, null,
  'Assembled only from chapter renders whose stored files probed playable, rendered from the approved deck version, in deck order (planFullPresentation). Each chapter stays separately playable.'
)
on conflict (composition_id) do update set
  display_name = excluded.display_name, duration_frames = excluded.duration_frames, is_active = true;
