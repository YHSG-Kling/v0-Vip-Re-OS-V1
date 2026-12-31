# Recovered lane checklists (from the owner's paste, 2026-12-30)

Source: `OWNER-PASTE-HISTORY-2026-12-30.md` (verbatim) and two round-4 Pilot B contact sheets in `keep/artifacts/pb/history/`.
These are the items the LOST rounds had built and proven. For each item, a builder reports either **REBUILT** (file:line plus the guard case) or **MISSING**. Rebuild what is missing in the current round. Never redo what is already done.

## F7: the ORIGINAL scope (lost, not in LANE-BRIEF-F7.md)
1. Connection secrets are encrypted when saved, and every reader decrypts them first. List each reader.
   - The SendGrid, dotloop, GoHighLevel and Lob keys are encrypted, and older plaintext rows still read.
   - The partner key and the Google Ads developer token were left as plaintext, because one existing check runs without the encryption key. Name that check.
2. The showing-request alert reaches the assigned agent, and the bell and badge counts include it.
   - The alert's link opens a real page.
   - A check fails if a link points to a route that does not exist.
3. The listing agent's own suppressions apply to a showing request. The buyer's do-not-call and unsubscribe status do NOT block it.
4. Sender identity:
   - Brokerage mail uses an agent's sender only when the send explicitly asks for it, never by guessing from who triggered it.
   - An agent's email account never becomes the brokerage's sender.
5. **An unreadable brokerage sender record STOPS the send with a reason. It never falls back to the platform.**
   - This narrows item 1 of LANE-BRIEF-F7. The agent → team → brokerage → platform fallback applies only when a level was read successfully and has no verified sender. A read error is never "not configured".
6. Re-running the showing step books once and emails once.
   - Two runs at the same moment could still double-book. Close that with a unique key or compare-and-set.
7. The showing step reads the listing with the tenant predicate. The request names the requesting agent, gives a reply-to, and shows the time in the listing's time zone.
8. Open follow-ups:
   - An in-house listing with no agent email alerts nobody.
   - A lead with no agent yet alerts nobody.
   - Both must reach the brokerage lead desk.

## LVC: the lost "state-based team-name check"
- Round 1: team names follow Texas's and Florida's rules on showing the team name together with the brokerage's.
- Round 4: Florida's firm-name placement must not leak to a Texas brokerage that uses the same wording.
- It returns as jurisdiction-keyed rows in the law-rule registry (with citation, effective date and last-verified date), never as a state branch. A state with no row shows "no state rule on file", which is an advisory.

## LP2: billing and records
1. Confirmation, renewal-reminder and trial-ending emails.
   - Content: the plan, Stripe's own amount, the frequency (for example "every 3 months"), the next date, that it renews automatically, and how to cancel online.
   - Stripe's amount must include coupon, seats and tax. Proof values: $199.20 with a 20% coupon, $344.00 for 5 seats, $268.92 with tax.
   - The email is held and an operator alerted when tax is unfinished, the currency is unsupported, there is no recipient, or the amount is unreadable.
2. Usage-billed subscriptions:
   - The email says "Amount based on usage through <date>: $X", shows the fixed portion and the usage so far, and says the final total can change.
   - It is never held only because the subscription is usage-billed.
3. Recipients and cancelling:
   - The owner of record always gets the email.
   - A solo-agent owner and a team-lead owner can cancel online.
   - No recipient means hold and alert.
4. Dates and the cancel-by time are shown in the brokerage's time zone.
5. Stripe notices and Stripe calls:
   - A duplicate Stripe notice sends one email.
   - The daily check does not call Stripe for every subscription every day.
6. Cookies:
   - Functional cookies have their own switch.
   - A visitor who chose necessary-only is never switched on. Their choice carries forward as off, or they are asked again.
7. Legal receipts:
   - The user-id column only adds an empty column.
   - It does not touch the m1408 triggers.
   - It never backfills old receipts.
8. Appraiser block:
   - It covers the appraisal reconsideration door too.
   - Saved listing binders stop showing an AI-written appraiser section.
   - Lot size carries its unit.
9. Deletion procedure:
   - The day count is the owner's decision.
   - There is no deletion job.
   - Deleting contacts must not cascade-delete the consent records it is meant to keep.
10. The counsel packet states that m1408 was applied live on Dec 16. It stays a draft.
11. Support tickets for deletion (round 6):
    - A deletion that needs only the face model goes to platform staff.
    - A ticket counts as "already open" only if it is in the platform support queue, so a ticket planted in the brokerage queue cannot block it.
    - Two simultaneous requests settle on one ticket, with a random id as the last fallback.
12. Still open:
    - Prorated, one-off and mixed-interval subscriptions still hold their emails.
    - Counsel drafts 01–11 are missing.

## LP1: call compliance
1. The opening order: brokerage name, AI-voice disclosure, callback number, opt-out ("say stop calling or press 9"), then the recording notice. The recording notice never comes first.
2. No AI call goes out without a verified callback number. It is refused before dialling.
3. Opt-out:
   - Pressing 9 or saying "stop calling" records the opt-out on inbound and outbound calls.
   - It blocks automated calls AND texts for that brokerage. Email and mail are untouched unless the person names them.
4. Recording objections:
   - An objection stops the recording.
   - The detector catches "I'm not comfortable being recorded" and "I object to being recorded".
   - The AI never says recording stopped unless it did.
5. Voicemail:
   - Fixed wording only: who is calling, the callback number, and how to stop.
   - It never reads the internal purpose or notes (the "divorce" leak), and never says that the person is selling.
6. Calling hours:
   - Judged at the called party's location, with two-zone states decided by county.
   - Unverified location means the strictest window.
   - Florida (8 a.m.–8 p.m., and 3 calls in 24 hours) comes from the registry.
7. Each call is logged before it is placed. The brokerage name is resolved at dial time. One wording source.
8. On the faster voice line, "please stop sending me emails" never claims an email removal that was not saved.
9. Phrasings that must be caught: "I want to be removed from your list", "please don't call back" and "I revoke my consent". A stop sent by the AI with no spoken words is never dropped.
10. Records and wording:
    - The same call reported twice makes one record.
    - After a SPOKEN stop the record never says "Contact texted STOP".
    - Fax and unknown answers get no AI greeting.
11. Ringless drops and the platform line carry the same wording. Campaign drops stay held until the toll-free line is live and written consent is on file.
12. Hand dialling after a stop:
    - Only to parties in an active deal, after a warning showing the date of the request.
    - The AI's promise to the caller says so.

## ADS: rounds 3–6
1. Who pays:
   - The payer is decided first, then the account.
   - Inside a brokerage tenant, brokerage-made and automatic campaigns charge the brokerage. An agent MAY pay for a campaign the agent created, from the agent's own connected account (OI-W160-12, RULINGS.md).
   - Teams and solo agents pay from their own accounts.
   - A payer with no connected account is asked to connect one. It never falls through to someone else's card.
2. Approving spend:
   - Only the account's owner approves spend on that account.
   - Team-paid spend is approved by the team lead. The broker may only pause and review.
   - Test every payer and approver combination, including the wrong team's lead.
3. A solo-agent tenant with no ad account gets the "connect an account" prompt, instead of waiting on a broker who does not exist.
4. When the payer changes, the pending request moves to the new approver, and old requests expire.
5. Inside a brokerage, a team campaign defaults to the brokerage unless the team chose otherwise. A broker who also sits on a team is charged to the brokerage.
6. The "Presented by [brokerage]" line is locked and survives a very long brokerage name.
7. Ad claims:
   - Features come only from the listing.
   - "Lakeview Dr" must not let "lakefront" through.
   - A subdivision name cannot smuggle discriminatory words.
8. Launching:
   - A Google campaign type that can never launch is blocked at approval.
   - A listing ad with no landing page sends clicks to the listing's own page, keeping the tag.
9. The spend report is scoped to each viewer. Team leads can pause their team's campaigns.
10. The keyword screen (reviewer scored it 19, builder 22–23, target 24):
    - It leads with the listing's real photo and the brokerage logo, with a decision panel that stays on screen and a fixed approve button on phones.
    - The button names the money: "Approve and start · up to $25/day", which account is charged, and how to pause.
    - The waiting state names the person, with a daily reminder.
    - The preview looks like a real Google sponsored result.
    - Every compliance check is computed; none is hard-coded.
    - Bugs to fix: "Approves: You" shown after someone else approved; "House For Sale Destin" casing; "Account 123" instead of the real account name.
    - Estimates come only from the brokerage's own results or a cited Keyword Planner source, never invented.
    - A calm next step replaces any raw error.
11. The import-graph cap stays at or under 5,300 (it was 5,299).

## LVL: rounds 2–3
1. Team-paid leads use the team's own routing first. A brokerage-wide rule that names no agents never stretches into the team.
2. What counts as paid:
   - Only a real paid ad click counts: a live campaign of this brokerage, for the right listing or lead magnet.
   - There is one tag name. It survives the listing page, the lead magnet, the home-value page and the chat widget.
   - The tag field is actually written, or that step is marked unresolved.
3. Meta:
   - Lead permissions, the Page subscription, and "needs reconnect" when a permission is missing.
   - A long-lived token.
   - A lead counts as paid only if submitted while the campaign ran, or within 24 hours after it paused or ended. An unpaid post of the same form never counts.
   - A temporary error never permanently rejects a lead. A duplicate notification makes one contact.
4. Cost per lead:
   - Split by payer. The brokerage's total leaves out team and agent spend.
   - An agent's ad carries none of the brokerage's budget.
   - The per-payer cost figure is shown in the payer's own view, or removed.
5. An inactive paying agent's lead goes to the brokerage with the reason recorded. A covering agent is named in the reason.
6. Manual routing:
   - A paid lead parked for the brokerage shows on the brokerage lead desk.
   - Held leads become unassigned contacts.
7. A failed lookup holds the lead and never falls back to brokerage routing. The 20-row limit is gone, the widget keeps its tags, and lead metadata is read.

## PA: Pilot A
1. The 10 must-passes:
   - the right signers;
   - "fully signed" only when everyone has signed;
   - the stored copy's SHA matches the provider's copy;
   - DocuSign's HMAC is verified;
   - a duplicate notice is handled once;
   - the deal completes only after the signing is confirmed;
   - the seller-counteroffer signer is recorded;
   - the form's price equals the deal record;
   - the status shows Active Under Contract;
   - signature-field placement (needs the DocuSign sandbox).
2. The live database proof (rolled back):
   - One accepted offer creates exactly one transaction, and the database refuses a second for the same offer.
   - The brokerage admin sees it, and another brokerage's agent sees nothing.
   - Zero test rows are left.
3. The countered chain:
   - The contract is the buyer-signed original, plus each signed counter, plus the other side's acceptance of the final counter.
   - It becomes a transaction only when the final counter carries every signature (co-buyer, co-seller, spouse) and acceptance is delivered.
   - Price and terms come from the final counter.
   - The screen names any missing signer.
   - A counter that arrived by email can become a deal.
   - No signing after the deadline, enforced at signing, not only by the hourly check.
4. Backup offers:
   - An accepted backup is held second in line, never a second live deal.
   - Invitations go out only while the listing is Active Under Contract AND the seller has opted in, which is off by default. Never for Pending, sold or withdrawn listings.
   - Owner: Active Under Contract means contingencies remain to be cleared, not that the property is still being shown.
5. A counter timeline (who offered what price, who signed, and when) with screenshots.
6. Earlier check totals: pilot 85, signed-packet 35, form wizard 51, outside-offer 120, older offer flow 68.

## PB: Pilot B
1. Round 2:
   - The agent is named on the end cards. One font.
   - Captions follow the script's beats.
   - Zero blank frames; the dip detector stays.
   - 9:16 safe zones checked against the published guidance.
   - With AI off, the headline comes from the brief's title.
   - Market figures carry their source and date, and the video refuses when there are none.
   - The market QR opens the home-value page.
   - 30 fps, colour tagging, and the set lengths.
2. Round 3:
   - The first frame is a finished cover, because it is the thumbnail. The last frame is finished too.
   - The booking link exists.
   - The brokerage's brand font is loaded.
3. Round 4: the owner's contact sheets are the BASELINE to beat (`keep/artifacts/pb/history/`). These defects must be absent from every new 9:16 frame:
   - the photo fills only the top 40% of the opening frames;
   - the market video's bottom half is empty green;
   - a caption appears twice ("Step inside 48 Lantern", top and bottom);
   - an old caption shows faintly behind the next one;
   - captions split mid-phrase ("Three bedrooms and two" / "baths in Port Ellery.");
   - the price card's "SQ FT" label is clipped;
   - the same bedroom photo appears twice;
   - the brokerage name is too small to read on a phone, which the licence rules forbid;
   - the dot grids decorate instead of inform.
4. Round 5 fixes (partly recovered):
   - full-frame photos framed on a focus point saved with each photo;
   - word-by-word captions;
   - the agent's photo on the end card;
   - honest charts;
   - re-renders in all three shapes.
