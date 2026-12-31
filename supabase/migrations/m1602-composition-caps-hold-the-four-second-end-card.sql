-- PACKET (wave 160, pilot B). NOT APPLIED; the integrator applies and numbers it.
-- The one brand end card holds 4 s, so each registered cap grows by the added outro frames (m658 pattern).
-- Code: lib/remotion/composition-geometry.ts, remotion/Root.tsx, lib/video/duration-model.ts.
update public.remotion_compositions r
   set duration_frames = v.frames
  from (values
    ('MarketUpdateReel', 2430),
    ('TeammateExplainerReel', 2880),
    ('JustListedReel', 1530),
    ('JustListedReelSquare', 1530),
    ('JustListedReelHorizontal', 1560),
    ('JustSoldReelSquare', 1530),
    ('ComingSoonReel', 1560),
    ('OpenHouseAnnounceReel', 1560),
    ('PhotoWalkthroughReel', 2880),
    ('NeighborhoodSpotlightReel', 2010),
    ('TestimonialReel', 1980),
    ('NewsletterDigestVideo', 1980),
    ('PartnersMeetingReel', 3795),
    ('AffordabilitySnapshotReel', 480),
    ('CMAReel', 810)
  ) as v(composition_id, frames)
 where r.composition_id = v.composition_id
   and r.duration_frames is distinct from v.frames;
