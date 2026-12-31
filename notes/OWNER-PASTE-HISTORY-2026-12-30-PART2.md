@"/root/.claude/uploads/143341a3-3158-546e-a637-0e8308751cbe/0706abc0-MANAGER-DOMAIN-LOOP-CENSUS.md" @"/root/.claude/uploads/143341a3-3158-546e-a637-0e8308751cbe/f6281d15-presell-policy.ts" @"/root/.claude/uploads/143341a3-3158-546e-a637-0e8308751cbe/325f4566-video.ts" @"/root/.claude/uploads/143341a3-3158-546e-a637-0e8308751cbe/fd1b6987-wave159-tb-guard.ts" @"/root/.claude/uploads/143341a3-3158-546e-a637-0e8308751cbe/976a8869-WAVE160-SUCCESSOR-PLAN.md" I just want to be sure that you didn't miss any of these files, chat sessions........Files are in `/tmp/claude-0/-home-user-v0-Vip-Re-OS-V1/143341a3-3158-546e-a637-0e8308751cbe/scratchpad/wave159/successor/provider/`:

* `VERDICT-TABLE.md`: every capability with its provider and both verdicts
* `FIX-BATCHES.md`: the confirmed defects and fix batches
* `S*-EVIDENCE.md` and `R*-REVIEW.md`: the evidence and the independent reviews

scripts/wave159-tb-guard.ts

I'll build this so the AI writes the keyword list from the listing and the approved ad, and the agent only reviews and approves it. First I'm checking what F5 requires and what already exists in the ads code.
The ads code already has the drafting, search-demand and fair-housing pieces, so I'll reuse them for the keyword feature. Next I'm loading the keyword skill for the domain standards.
The skill supplied the structure, and I'm supplying the real-estate and fair-housing details myself. Next I'm building a builder lane on top of F5, the change that made keywords required.
I've started a builder on this; it isn't built yet. The agent won't have to work out keywords. The Ads Manager writes the full search setup from the listing, and the agent reviews it and presses one button.
What the AI writes for each Google campaign:

* Keywords for this home: the street address, set to match only that exact search.
* Area and home type: for example "homes for sale in Pace" or "Pace 4 bedroom house for sale."
* Features: only ones the listing actually has, such as a pool or waterfront.
* Brand: for an agent or brokerage ad only, the agent's or brokerage's name.
* Searches we'll skip: jobs, licensing, rentals for a for-sale home, "free", and portal names like Zillow and Redfin, so we never pay for clicks meant for a competitor.
* The ad copy Google requires: at least 3 short headlines and 2 descriptions, so the agent doesn't hit that requirement either.

Each keyword gets a one-line plain reason, and the ranking puts searches for this exact home first.
The screen sits on the Google campaign card under the heading "Search keywords — written for you". There is one main button, "Use these keywords". The agent can remove a keyword or add one, but never has to choose a match type. The screen shows the choice in plain words: "this exact search" or "searches containing this."
Rules built in:

* Fair housing: the AI is told the rules up front, and the existing check also screens every keyword. Something like "family friendly" or "safe neighborhood" is refused and the reason shown, even if the agent types it.
* Approval: nothing goes to Google until the agent approves it. An AI seat, another brokerage's seat, or a screen showing an out-of-date list can't approve.
* AI off: a complete keyword set still comes from the listing details alone, and the screen says so.
* Search volumes: once a brokerage connects its own Google Ads account, the plan can use Google's real monthly search counts to rank keywords. Until then it says "not measured yet" and never makes up numbers.

What happens next: when the builder reports, an independent reviewer will test it with a second listing and adverse cases. Then I'll capture the screen at phone and desktop width and merge it with F5. F5's own review, F6, F7, both pilots and the legal-wording lane are still running.
Agreed: the same pattern should cover every ad channel. Before the KW builder gets deep into a Google-only design, I'm checking what Meta, ChatGPT and TV ads ask of the agent today.
Copy for Meta, Google and ChatGPT already comes from one shared builder, and TV has a one-version approval step, so I'm building a single "AI proposes, agent approves" path across all four and telling the KW builder now.
I've told the KW builder to make the plan shape and the screen panel work for any channel. Next I'm writing the follow-up lane's brief for Meta, ChatGPT and TV, so it can start as soon as KW lands.
Yes: Meta, ChatGPT and TV ads will work the same way as Google. The AI proposes the targeting and the copy, the agent approves it all with one button, and nothing reaches the channel without that approval. None of it is built yet.
How it's being built: one shared approval path for all four channels, not a separate system per channel. I told the Google keyword builder, which is already working, to build that shared path and the screen panel so the other channels plug in. Once Google lands, a second lane adds Meta, ChatGPT and TV. Its brief is written.
What the AI will write for each channel:

* Meta ("Who sees this ad"):
   * Audience: the listing's area at a radius the housing rules allow, never narrowed by age, gender or ZIP code. It defaults to a broad audience with the reason shown, because a single-listing budget does better broad and the housing rules limit detailed targeting anyway.
   * Ad: three versions of the main text and three headlines in Meta's size limits, a button that fits the goal, and the listing's best photo or video in each shape.
* ChatGPT ("Topics this ad appears beside"): it already builds these and its copy from fixed templates. The AI will improve and rank them, with mortgage wording still refused under ChatGPT's restricted categories.
* TV ("Where it airs"):
   * Market: the listing's TV market, run through the existing compliance check, with a compliant alternative proposed if it fails.
   * Spot: the widescreen video with a compliance-first script, plus a proposed schedule and how often it airs. It uses the TV approval step that already exists.

On every channel:

* Budgets: the AI never changes a budget the agent set. If none is set, it proposes the channel minimum and shows the dollar amount on the approval.
* Fair housing: unsafe wording or targeting is refused, even when the AI suggests it.
* AI off: a complete plan still comes from the listing details alone, labelled as such.
* Before it merges: each channel gets an independent review against a second listing and adverse cases, plus a screen capture at phone and desktop width.

Separately, F5's review, F6, F7, both pilots and the legal-wording lane are still running.
The F5 review is in. It found no false successes left, but it has two must-fix items:

* M1: Google launches are blocked because nothing writes keywords. The keyword lane (KW) now covers that.
* M2: a launch the platform refuses stays stuck at "Launching", with no error shown and no way to retry.

The reviewer is read-only, so I'm saving its report myself, then sending M2 back to the F5 builder.
I'm checking the live database (read-only) for campaigns that could already be stuck.
The live database holds only 2 draft Facebook campaigns, so nothing is stuck today. I'm sending the must-fix items back to the F5 builder, which still has its full context.
F5's independent review is done. Its verdict is "accept with notes": the publishing and ads code no longer reports success the platform didn't confirm. It also found two problems that must be fixed before merge.
1. Google ads can't launch at all. Nothing in the product writes the keywords Google now requires, and the copy generator writes 40-character headlines where Google allows 30. The keyword lane already covers this: the AI writes the keywords and Google-sized copy, and the agent approves.
2. A refused launch gets stuck. If Meta refuses an ad, for example because a video was attached where only an image works, the campaign stays at "Launching" forever. The agent sees no error and has no way to retry.
The reviewer also found something that goes against your "not a burden" rule. A launch that succeeds ends up paused, so the agent has to switch it on in Meta or Google, and the screen doesn't say so.
I've sent the F5 builder back to fix:

* Video media: Meta ads with video are refused up front, with the reason, before anything is sent.
* Errors: the campaign card shows the error in plain words and offers "Try again".
* Activation: once everything is created and confirmed, the system switches on the campaign the agent approved. It shows "live" only when the platform confirms the ad is running.
* Podcasts: an episode was marked published before the podcast host confirmed it. That's the same kind of false success.
* Smaller fixes: a TikTok post ID that was being stored wrong, a multi-platform post where one channel's result overwrote another's failure, and daily carousel posts that could never publish. Those are no longer queued; a native carousel would be a separate decision for you.

The live database has only 2 draft Facebook campaigns, so nothing is stuck today and nothing needs cleaning up.
Still running: the F5 fixes, the Google keyword lane, F6, F7, Pilot A, Pilot B and the legal-wording lane. The Meta, ChatGPT and TV lane starts when the Google keyword lane lands.
The legal-wording lane is done: 74 issues, 2 of them Critical, and every document is still a DRAFT. Several findings describe things the product does, not just wording. I'm pulling the product-side items out of the packet.
The legal packet points to product gaps: subscription confirmations and renewal reminders, stop-word handling, AI call opt-outs and recording notices, and Florida calling-hour and frequency limits. An independent reviewer needs to check the packet, especially its citations, before anything is acted on.
The legal-wording lane has finished its counsel review packet. Nothing is approved: every document is still a draft and stays that way until licensed counsel signs. The packet lists 74 issues: 2 Critical, 19 High, 36 Medium and 17 Low.
The two Critical issues are places where the text promises something the product doesn't do:

* Cookie notice: it says visitors stay anonymous. The product does recognize people who arrive through a personal link or a QR code.
* Subscription terms: they promise a confirmation email and an annual renewal reminder. Neither is ever sent; the cited law is California Business & Professions Code § 17602.

Many High items are also product gaps:

* Stopping texts and calls: every stop word has to be honored, along with any other reasonable way a person asks to stop.
* AI voice calls: they give no callback number, no key-press or spoken way to opt out, and no notice that the call is recorded or handled by AI.
* Quiet hours: the text leaves them blank. Florida's window is 8 a.m. to 8 p.m., with at most three calls on the same subject in 24 hours.
* Voice-clone consent: it's one sentence today and should be four separate permissions.
* Cookie banner: its category names don't match the notice.
* Deletion after cancellation: promised, but no deletion step exists.

Before anything gets built from this, the packet is being checked. An independent reviewer is verifying every Critical and High legal citation against official sources and opening the code files behind each product claim. I'm treating the citations as unverified until then. One I especially want confirmed is an October 2026 federal rule the packet cites.
The reviewer is also sorting the findings into three groups:

* product gaps we can build now (for example the renewal emails, the stop words and the AI-call opt-out);
* decisions for counsel or you, such as whether visit linking may be on by default, how many days before deletion, and the fair-housing wording on sexual orientation and gender identity;
* wording only.

The buildable gaps then get their own lane.
Still running: the F5 review fixes, the Google keyword lane, F6, F7, Pilot A and Pilot B. The Meta, ChatGPT and TV lane starts when the Google keyword lane lands.
F7 is done. It fixed three items; the fourth, the Stripe invoice shape, turned out not to be a defect. It also found three more problems in passing. I'm sending those back to the same builder first, so a single independent review covers everything.
F7, the cleanup items left over from earlier reviews, is built and passes its check: 31 of 31, against 11 of 31 on the old code. Every result so far is from simulated runs, with no real provider or live data.
Fixed:

* Phone carrier token: it was stored unencrypted. It's now sealed the same way as the other credentials.
* Team lead numbers: a team lead's lead numbers were brokerage-wide totals. They now cover only that lead's teams. A team lead with no team resolved sees no numbers rather than the brokerage's.
* "noreply@platform.com" sender: seven emails went out from this placeholder address. The cause was that the shared email sender never looked up the brokerage's own sender address, which also affected the F4 offer-document email. Placeholder addresses are now refused, and a showing request that can't be sent alerts a person instead of failing silently.
* Stripe invoices: the newer invoice format was already handled correctly, so there was nothing to fix.

The builder also found three more problems, and I've sent it back to fix them:

* Display names: an email sender written as "Name <address>" is passed whole as the address, so those emails likely fail.
* Showing requests: a showing request to a listing agent is agent-to-agent business, but the system treats it as marketing. It refuses to send unless the brokerage's postal address and license number are attached. A real marketing email with no postal address will still be refused.
* Old tokens: carrier tokens stored before this fix are never encrypted afterward. The existing upgrade step will now seal them, and running it a second time changes nothing.

It will also rerun two longer checks that timed out while waiting their turn. After that, one independent review covers all of F7.
Still running: the F5 review fixes, the Google keyword lane, F6, Pilot A, Pilot B, and the review of the legal packet.
F6 is built: 53 checks pass, against 5 on the old code. It leaves two things for me. First, a column it relies on may not accept an empty value. Second, one public action now reads agents' calendars, and that needs a decision about who owns it. The column is checked on the live database first (read-only).
The container restarted while six background jobs were finishing. I'm checking what survived before reading their results.
The restart didn't lose anything: all six lanes finished and committed their work. The disk is 98% full, so I'm clearing finished scratch copies before the next step.
Six reviews are running in parallel, and I'm merging F5's latest fixes into the keyword lane so the Meta, ChatGPT and TV lane can start from one combined copy of the ads code.
Both sides pin the import line, which sits at line 331 in the merged file.
F5's fixes and the Google keyword lane are now merged on one branch, with one regenerated document after a conflict. I'm running both lanes' checks on the combined code next.
The container restarted mid-run, but nothing was lost. All six lanes had finished and committed their work before it went down. Nothing is merged into the main branch or pushed yet; every result below is from simulated runs.
What finished

* F5 fixes:
   * A launch the ad platform refuses now goes back to "approved", with the reason on the card and a Try again button.
   * Meta ads with video are refused before anything is sent.
   * The system switches on a campaign once the agent has approved it, and shows "live" only when the platform confirms the ad is running.
   * It won't switch on a campaign with an end date the platform never received, because spending would continue past it; the card says so.
   * A podcast episode counts as published only once the host confirms it.
* Google keywords: the system writes the keywords, negative keywords and search ad copy, and the agent approves them in one step. Screens were rendered and opened at phone and desktop width. I combined it with the F5 fixes on one branch, and both lanes' checks pass there (66 of 66 and 95 of 95).
* F6 (home values, showing feedback, contingency dates, appointment slots): built, but one coverage check still fails. Also, the public appointment-slot booking now reads agents' calendars anonymously, so it needs a safety decision.
* F7: emails with a sender name in them now send correctly, and showing requests are no longer blocked as marketing. Old phone tokens get encrypted, and running that step again changes nothing. One problem remains: a showing request to the listing agent is checked against the buyer's email settings.
* Pilot A (signed transaction packet): a counter-offer now goes out for signature, and a signed copy whose fingerprint doesn't match is refused. Several permission gaps are fixed, such as a portal contact being able to answer a counter. It hasn't been tried with DocuSign, which needs a developer account.
* Pilot B (brand videos): six videos rendered across the three shapes, and several on-screen mistakes are fixed. They're silent, because the avatar and voice need provider keys.
* Legal packet review: every legal citation the reviewer could reach checks out, including the October 2026 federal rule. Two couldn't be reached here: California's auto-renewal statute and the AI call-center wiretap case. Four of the packet's statements about what the product does were wrong:
   * Renewal reminder: one is already sent, but without the price.
   * AI-call disclosure: the wording the packet reviewed is never used. What callers actually hear gives no callback number and no way to opt out.
   * Voicemail: it says "no need to call back" and gives no number, which fails the federal rule for artificial-voice messages.
   * Calling hours: the system allows calls until 9 p.m., but Florida's limit of 8 p.m. and three calls a day applies to real estate licensees too.

Running now

* Independent reviews of the F5 fixes, F6, F7, the keyword lane, Pilot A's must-pass checks for signed documents, and Pilot B's creative grade on the 22 out of 25 scale.
* Two new lanes building the legal-review product gaps:
   * Calls: the callback number, a press-a-key opt-out, the voicemail fix, telling callers the call is handled by AI, and the Florida limits.
   * Billing and records: a subscription confirmation email, the exact amount in the renewal reminder, a real switch for functional cookies, a test that visit tracking never crosses brokerages, a written data-deletion procedure (the number of days is your call), and a block on AI-written material reaching appraisers. This lane also corrects the packet.

The Meta, ChatGPT and TV lane starts once the keyword review is back. The disk was 98% full, so I removed finished scratch copies and now have 4 GB free.
Two of the six independent reviews are back: the F5 fixes and F7. Both turned up real problems, so each is going through another fix round. Nothing is merged.
The F5 fixes failed review. The problem is switching ads on, because that starts paid spend:

* Lifetime budget ignored: a campaign with a lifetime cap ($200, say) gets switched on with only its daily budget, so it keeps spending past the cap.
* Old budget used: if the agent lowers the budget after the campaign is created, the ad platform still switches it on at the original amount.
* Pause doesn't stop spending: pausing a campaign in the system only changes our record. The ad keeps running and spending on Meta or Google, and the spend stops being recorded.
* Old approval reused: anyone signed in at the brokerage can put a refused launch back in the queue, and it goes out under the person who approved it earlier.
* Two different bars for launching: the campaign card lets any agent launch, which spends from the brokerage's ad account. The approval queue allows only a broker or admin. The system already defines who may release ad spend, so I'm applying that one rule to both doors rather than asking you to decide it.

The agent will click Launch once, see "waiting for your broker to approve the spend", and the broker approves it with one click. Pausing will actually stop the ad on the platform, and a scheduled start can be cancelled.
F7 had three real problems:

* Phone tokens: onboarding still saves the phone carrier token without encrypting it. The connection test also reads the raw value, so encrypting the old tokens would make that test fail.
* Failed showing requests: the alert meant to tell a person about them was saved without a recipient, so nobody ever saw it.
* Showing request email to the listing agent: it was still judged by the buyer's settings, so a buyer on do-not-contact could block it. It will be judged by the listing agent's own address instead.

Still under review: F6, the Google keyword lane, Pilot A and Pilot B. The two lanes building the gaps from the legal review are still running.
Pilot A, the signed transaction packet, failed review. Of its 10 pass-or-fail checks for signed documents, 5 failed, 4 couldn't be proven and only 1 passed: the provider's callback is properly authenticated. It's back with the builder for a second round, together with the reviewer's corrections.
What failed:

* Counter offer: the seller signs a counter, then the agent retypes the terms onto a blank form that only the buyer signs. The system still marked it accepted and fully signed with the seller's signature line blank. A signature line with no signer attached was also dropped silently.
* Amounts: the price and earnest money on the forms are typed by hand and never compared with the record. A buyer could sign $425,000 while the transaction is created at $424,000.
* Seller-signed counter: an agent who isn't on the deal could record one at any price on a colleague's offer.
* Agent signature on a listing agreement: it could be recorded even when the agent never signed.
* Duplicate delivery from DocuSign: if the provider sends a slightly different copy of the same signed file, the system errors and keeps retrying. The data stays safe, but the alert it raises can never close. Two deliveries arriving at once could also send a second notification.

One decision to confirm: you ruled that a listing goes to Active Under Contract after a compliance-cleared deal, but the code sets it to Pending. In most MLS systems those are different states. Active Under Contract means the home is still shown and backup offers are taken while contingencies are open; Pending means contingencies have cleared. The system has no Active Under Contract status yet, so the builder will add one rather than reuse Pending, and report exactly what changed.
Test on the live demo database: I haven't run it. The reviewer found it would have failed on a wrong offer-type value before proving anything, so it's being corrected first.
Still running: reviews of F6, the Google keyword lane and Pilot B, the F5 and F7 fix rounds, and the two lanes building the legal-review gaps.
Two more reviews are back, Google keywords and Pilot B. Neither passed, so both are back with their builders. Only F6's review is still out. Nothing is merged, and every result so far comes from simulated runs or opened files, not real providers.
Google keywords: the basic flow works. The system writes the plan, a person approves it, and it still produces a full plan with AI switched off. The review found five things to fix before it merges:

* Approval can be bypassed: someone signed in at the brokerage could slip their own keywords in through a different save, and they would show "Approved by" a broker who never approved them.
* Real places get refused: the fair-housing check treats words like "White", "Temple" and "Church" as stand-ins for race or religion. It rejects plans in White Plains, Temple TX and Falls Church, on any Church Street, and for agents named White or Young. The fix lets names that come from the listing's own record through, while "homes near church" stays refused.
* "Realtor" is blocked: it's treated as Realtor.com's brand, so "Destin realtor" and the agent's own brand ads are refused.
* Names get cut off: O'Fallon became "O" in headlines.
* "Just Listed!" breaks Google: Google doesn't allow exclamation marks in headlines, and one rejected headline can fail the whole campaign.

The screen scored 19 of 25 against the 22 bar, mainly because the agent can't edit or remove a headline and there are three approval-looking buttons. These fixes run right after F5's ad-spend fixes, on the same combined ads branch. Meta, ChatGPT and TV start after both.
Pilot B (brand videos): all six videos scored 15 or 16 out of 25 against the 22 bar. The facts are right: price, beds, baths and the brokerage name appear on every frame, and the fair-housing wording is in place. The main problems:

* Agent missing: the agent is never named. The end card says "DM me to tour" with no name or phone.
* Fonts: headlines fall back to a default serif font, so three typefaces end up mixed.
* Captions don't match the footage: "A bright kitchen" plays over the primary suite.
* Caption flicker: for a single frame the caption box goes blank, visible in two of the six videos.
* Phone format: the QR code sits under TikTok's and Instagram's buttons.
* Market video: it has no actual numbers, source or date, and its QR code points to the listings page.

A second build round is fixing all of these in the product code and will re-render all six videos. The videos will stay silent until the voice provider key is added, and that alone limits how high they can score.
Also still running: fix rounds for F7 and Pilot A, and the two lanes building the gaps the legal review found.
F6's review is back, so all six reviews are in, and none passed on the first try. Every lane now has a fix round running. Nothing is merged or pushed.
F6 had six must-fix problems:

* Agents' calendars were open to anyone: the public home-value page let an anonymous visitor post any brokerage's ID. They got back up to 10 agents with name, email and mobile number, plus free time slots worked out from each agent's personal calendar. Nothing limited how often this could be called, and it used up the shared calendar allowance.
   * The fix ties the lookup to the visitor's own valuation request, limits how often it can run, and reads only the assigned agent's calendar. It returns no contact details.
* The texting-registration test filed for real: a staff "test only" check would delete a brokerage's failed texting campaign and file a new one with the carrier, which carries a real review fee.
* Type error: one would likely break the build's first step.
* Home-value email: it calls an automated estimate "based on the details you provided". A sentence later it says it came from an automated valuation model.
* Unreadable calendar: when the agent's calendar login couldn't be read, the system offered every slot as free instead of offering none.
* Narration blocked: ordinary wording like "great schools" or "wheelchair accessible" stopped it, even though your rule is that warnings pass through and only a hard fair-housing flag stops anything.

Still holding up: unreviewed showing feedback is kept from the seller, no contingency dates are made up, and life events show as unconfirmed with their source.
Running now:

* the F5 ad-spend fixes, then the Google keyword fixes on the same branch;
* fix rounds for F6, F7, Pilot A (signed packet) and Pilot B (videos);
* the two lanes building the gaps the legal review found.

Each lane gets a short second review before it's merged. The Meta, ChatGPT and TV lane starts after the keyword fixes land.
I'm checking that the owner register still passes its rule after the new entry. Then I'll report back.
Your payment ruling is recorded in the owner register, and the owner-sheet check passes 64 of 64.
I read it this way: the platform bills the account holder and never charges individual agents.

* Brokerage account (single or multi-office): the brokerage pays for every agent's and team's phone, AI and ad usage.
* Team or solo-agent account: that team or agent is the account holder and pays for itself.
* An agent's own Twilio or ad account: the provider bills that agent directly, outside our invoice. The lane building phone and texting supervision will count that usage against the agent, not the brokerage's provider budget.

This ruling uncovered a licensing gap. On a team or solo-agent account, the account name may be the team's or agent's own name, but ads must name the licensed brokerage the agent works under. The system has no field for that sponsoring broker. I told the ads builder:

* use that broker's name if it is already stored somewhere;
* otherwise refuse the launch with "add your sponsoring brokerage's name in settings";
* write a small database change file to hold it, which I'd apply after review.

If you'd read the ruling differently, tell me. One example: a team account charging its own members.
Still running:

* the F7 re-review;
* F5, then the keyword fixes;
* F6, Pilot A and Pilot B;
* the two legal-gap lanes;
* the two new lanes for phone, social and email supervision and routing leads to whoever paid.

Nothing is merged or pushed.
F7's independent re-review cleared it to merge. All three must-fix problems are confirmed fixed, along with the earlier smaller items and the rule that an agent's email account never becomes the brokerage's sender. Its 103 checks pass. Every test ran in simulation, so nothing went to SendGrid or Twilio. It isn't merged yet: the review found six smaller gaps, and I sent F7 back to its builder to fix them first.
What the review confirmed:

* Connection secrets: they're now encrypted when saved. Every part of the system that uses one decrypts it first; the reviewer found and listed each one.
* Showing request alert: it reaches the assigned agent, and the bell and badge counts both pick it up.
* Listing agent's suppressions: the listing agent's own unsubscribes still apply to the showing request. The buyer's do-not-call and unsubscribe status don't block it.

Smaller gaps being fixed now:

* Broken link: the showing alert opens a page that doesn't exist.
* Wrong sender: brokerage mail could go out under a broker's personal address, because the sender is guessed from who triggered the send.
* Platform fallback: if the brokerage's sender record can't be read, mail falls back to the platform's address instead of stopping.
* Double email: re-running the showing step can book and email twice.
* Plain-text keys: four other keys in the same settings record are still stored unencrypted: SendGrid, dotloop, GoHighLevel and Lob.
* Missing tenant check: the showing step reads the listing without checking the brokerage. The request also doesn't name the requesting agent or give a reply-to, and it shows the time in the server's time zone instead of the listing's.

Two cases go on the follow-up list rather than this round: an in-house listing with no agent email still alerts nobody, and a lead with no agent yet alerts nobody either.
Still running:

* F5, then the keyword fixes, on the ads branch;
* F6, Pilot A and Pilot B;
* the two legal-gap lanes;
* the two new lanes for phone, social and email supervision and for routing leads to whoever paid.

The billing and records lane, one of the two legal-gap lanes, is built. It isn't merged, and its database change isn't applied. An independent review is checking it, most importantly that the amount in each email is exactly what Stripe will charge.
What it built:

* Subscription confirmation email: it shows the plan, the amount of the next renewal charge, how often it bills and the next renewal date. It says it renews automatically and how a billing administrator cancels online. A sample reads "Amount of the next renewal charge: $249.00 USD … Next renewal date: January 3, 2027".
* Renewal reminder: same content, opening with the renewal date.
* Cookie banner: a separate on/off switch for Functional cookies.
* Legal acceptance receipts: they now record which signed-in user accepted. This needs a database change, written but not applied.
* Appraiser block: an AI-written listing packet could reach a licensed appraiser, so it's now blocked. Anything reaching an appraiser must not be AI-written.
* Data deletion after a brokerage cancels: the procedure is written down. How many days to wait is your decision and stays open; no automatic deletion job was built.
* Counsel review packet: corrected and still marked draft.

The lane's own check suite went from 12 of 46 checks passing to all 46, and 77 existing checks still pass. All of this is simulated. No email was sent, Stripe wasn't called and nothing was opened in a browser.
The counsel packet contains one wrong statement. It says the change that makes legal receipts permanent (m1408) was never applied. I checked the live database: it was applied, and its two protective triggers are in place. Those triggers block edits to existing receipts. The reviewer is confirming the new user-id change doesn't try to fill in old rows, which the database would refuse.
What the review is checking:

* The email amount comes from Stripe's own subscription, including discounts, multiple seats and other currencies. If the amount isn't certain, the email is held and an operator is alerted instead of sending a guess.
* The renewal date and frequency come from Stripe.
* The cancel instructions work for the person who gets the email, including a solo agent.
* A repeated Stripe notification sends one email, not two.

Still open: subscriptions billed by usage get no amount email, only an operator alert. That's yours to decide.
Still running:

* F7's small follow-ups;
* F5, then the keyword fixes, on the ads branch;
* F6, Pilot A and Pilot B;
* the call-compliance lane;
* the two new lanes for phone, social and email supervision and for routing leads to whoever paid.

F7 is ready to merge, the first lane of this wave to get there. It isn't merged yet: I'm waiting for the other lanes so the whole wave goes through one final check run.
The six smaller gaps from its re-review are fixed:

* the showing alert now opens a real page, and a check fails if a link points to a page that doesn't exist;
* brokerage mail picks an agent's sender only when the send explicitly asks for it, never by guessing from who triggered it;
* if the brokerage's sender record can't be read, the send now stops with a reason instead of falling back to the platform address;
* re-running the showing step no longer books or emails twice;
* the SendGrid, dotloop, GoHighLevel and Lob keys are now encrypted, and older unencrypted records still read;
* the showing step checks the brokerage when reading the listing, and the request names the requesting agent, gives a reply-to and uses the listing's time zone.

F7's own checks now number 126, all passing, plus the four related check suites. It's still simulated only, so no email or text was actually sent.
Left for later:

* Two keys stay unencrypted: one integration's partner key and the Google Ads developer token. Encrypting the partner key broke an existing check that runs without the encryption key.
* An in-house listing with no agent email still alerts no one.
* A lead with no agent yet still alerts no one.
* Two copies of the showing step running at the same moment could still book twice.

I've started an integration tracker. It lists each lane's state, the files where two lanes will clash when merged, and these follow-ups: /tmp/claude-0/-home-user-v0-Vip-Re-OS-V1/143341a3-3158-546e-a637-0e8308751cbe/scratchpad/wave159/successor/provider/INTEGRATION-TRACKER.md
Still running:

* the billing and records review;
* F5, then the keyword fixes, on the ads branch;
* F6, Pilot A and Pilot B;
* the call-compliance lane;
* the two lanes for phone, social and email supervision and for routing leads to whoever paid.

The billing review confirmed the money is right: every amount comes from Stripe itself. It still blocked merging, because some people get no working way to cancel.
What passed:

* Amounts: a 20% coupon showed $199.20 with a discount line, five seats showed $344.00 and Stripe-computed tax showed $268.92. A euro subscription, unfinished tax or a pending overage holds the email and alerts an operator instead of guessing.
* Date and frequency: both come from Stripe; a quarterly plan says "every 3 months".
* Duplicate notices: a repeated Stripe notice sends one email, not two (confirmed by reading the code, not by running it).
* The receipt user-id change: it only adds an empty column, so it can't collide with the protection that keeps legal receipts permanent.
* Smaller items: the cookie switch, the appraiser block and the deletion procedure, which says plainly that the day count isn't decided and no deletion job exists.

What blocks it:

* Solo agents: a solo-agent account owner never gets the email. Nobody is alerted, and that agent can't cancel online either.
* Team leads: a team-lead owner gets the email, but the billing page refuses them when they try to cancel.
* Cancel-by date: it's printed in UTC. A California admin who cancels at 8 p.m. the evening before the date shown would be after the charge.
* Counsel packet: it still says the permanent-receipts change was never applied. I checked the live database earlier, and it was.

Being fixed now:

* the owner of record always gets the email and can cancel;
* if no one can receive it, the email is held and an operator is alerted;
* dates are shown in the brokerage's time zone;
* the packet wording is corrected.

Smaller fixes in the same round:

* the daily check stops calling Stripe for every subscription every day;
* visitors are asked again about the new Functional cookie category;
* the appraisal reconsideration door is added to the appraiser block;
* already-saved listing binders stop showing an AI-written appraiser section;
* lot size gets its unit;
* the trial-ending reminder states the amount the same way;
* the deletion procedure checks whether deleting contacts would also delete the consent records it's supposed to keep.

Your decisions still open:

* whether usage-billed subscriptions get an amount email (they're held until you publish usage pricing);
* the deletion day count.

The billing lane will be merged together with the call-compliance lane, because the Florida calling-hours wording in the packet depends on what that lane enforces.
F6's second round fixes all six must-fix problems, and an independent re-review is checking them now. Nothing is merged.
The six must-fix problems:

* Agents' calendars: the public home-value page now only looks up the agent assigned to the visitor's own valuation request. It's limited in how often it can run, and it no longer returns any agent's email, phone or user ID. The same gate now protects booking the appointment.
* The texting-registration test: a staff "test only" check can no longer delete or file a real campaign with the carrier.
* Type error: the one likely to break the build's first step is fixed.
* Home-value email: it now says once, correctly, that the value is an automated model's estimate.
* Unreadable calendar: if an agent's calendar login can't be read, the page now offers no slots instead of showing every hour as free.
* Narration: ordinary fair-housing warnings like "great schools" now pass through; only a hard flag stops it.

Also fixed:

* Texting campaign: two people retrying the campaign at once now file it only once.
* Busy Microsoft calendars: events past the 200th are now read instead of being treated as free.
* Life events: the contact panel now marks them unconfirmed and shows their source.
* Unreadable calendar notice: an agent whose calendar can't be read now gets a visible alert.
* Phone lines past the tenth: they now join the texting registration. Until a line is attached, texts from it are held instead of going out unregistered.

F6's own checks went from 53 to 97, all passing. The capability coverage check, which was failing because of the calendar issue, is clean at 189 of 189. Every result is still from simulated runs.
I checked the live database for home values made by the old flat-rate formula. There are none; no home values are stored at all yet, so nothing needs cleaning up.
Still running:

* the F6 re-review;
* the billing lane's second round;
* F5, then the keyword fixes, on the ads branch;
* Pilot A and Pilot B;
* the call-compliance lane;
* the two lanes for phone, social and email supervision and for routing leads to whoever paid.

Pilot A, the signed transaction packet, passed 9 of its 10 must-pass checks in its second round. I also ran its database step on the live database and the result was exactly as expected. Nothing is merged.
What passed (simulated, with the PDFs opened and checked):

* the right people get the right documents to sign;
* a packet counts as fully signed only when everyone has actually signed;
* the stored copy is fingerprinted and checked against the provider's copy;
* DocuSign's notice is verified as genuine;
* a duplicate notice is handled once, without errors;
* the deal is completed only after the signing is confirmed;
* the right person is recorded as signing the seller's counteroffer;
* the price on the form matches the deal record;
* a deal under contract shows as Active Under Contract.

Not yet proven: that the signature fields land in the right place on the page. That needs a DocuSign sandbox account.
The pilot's own checks went from 48 to 81, all passing.
Live database step (run, then fully rolled back): with made-up test records, one accepted offer created exactly one transaction. The database refused a second transaction for the same offer. The brokerage's own admin could see it, and an agent from another brokerage saw nothing. Afterward, zero test records were left.
The builder's two questions, answered from standard practice:

* A countered offer on an outside listing: the original offer never needs the seller's signature. The contract is the buyer-signed original, each signed counter, and the other side's signed acceptance of the final counter.
   * The deal becomes a transaction when that last counter carries both signatures.
   * If one is missing, the screen will say which.
* Backup offers on an Active Under Contract listing: the invitation stays, because accepting backups is the point of that status. It's removed for pending, sold and withdrawn listings. It's also hidden if the listing already records the seller saying no backups.

The builder is adding those now, with checks for each. After that comes an independent re-review before merging.
Still running:

* F6's re-review;
* the billing lane's second round;
* F5, then the keyword fixes;
* Pilot B;
* the call-compliance lane;
* the lanes for phone, social and email supervision and for routing leads to whoever paid.

F6's independent re-review cleared it to merge: all six must-fix problems are confirmed fixed, and so are the phone lines past the tenth. I'm holding the merge for one money check that's still open, plus six smaller items. The builder is fixing them now. Nothing is merged.
What the review confirmed:

* Agents' calendars: a homeowner on their result page can still see slots and book with their assigned agent. Unknown or foreign request IDs, other brokerages' IDs and blank values are all refused before any calendar is read. From 25 rapid calls, 10 were served and the rest refused.
* Texting-registration test: a staff "test only" check made zero filings or deletions.
* Unreadable calendar: if an agent's calendar login can't be read, no slots are offered and nothing is booked.
* Two people retrying the texting campaign at once: only one filing.
* Lines past the tenth: 13 lines were all attached to the texting registration. A line not yet attached is never shown as approved.

The open money check: if someone retries the texting campaign while the hourly background job is running, the job can overwrite the retry. That leaves the new campaign orphaned and invites a second carrier filing fee. The fix makes every save check that nobody else changed the record first.
The smaller items being fixed:

* the check suite couldn't have caught that race, because its fake database shared records between the two runs;
* the "test only" check still makes one real change, adding a line to the brokerage's texting service;
* a line waiting to join the registration wrongly reads "Registered — under carrier review";
* a seller could book directly with an agent who's no longer active, instead of being sent to the brokerage;
* a refused save is reported as "already being submitted";
* two people could book the same slot at the same moment, the seller's name and address come from the form instead of the valuation request, and the fee-bearing retry isn't recorded in the action record.

Still running:

* the billing lane's second round;
* Pilot A's third round;
* F5, then the keyword fixes;
* Pilot B;
* the call-compliance lane;
* the lanes for phone, social and email supervision and for routing leads to whoever paid.

The call-compliance lane is built, and an independent legal review is checking it now. Nothing is merged.
What an AI call now says first (sample with a made-up brokerage):
> "This call may be recorded and transcribed for quality and training purposes, and is handled by an AI service. If you do not want to be recorded, just tell me. This is an AI-generated voice for Elm Realty. Our number is 305-555-0111. To stop our calls, say "stop calling" or press 9."
What else changed:

* Voicemails: they now give the brokerage name, a callback number and how to stop calls. Before, they said "no need to call back".
* Pressing 9 or saying "stop calling": it now records the opt-out on both incoming and outgoing calls.
* Objecting to recording: it now stops the recording.
* Florida: calls are limited to 8 a.m.–8 p.m. and at most three calls a day per person. If the person's state isn't confirmed, the strictest calling window applies.
* One wording source: what callers hear now comes from the same place that stores the disclosure wording.

The lane's own checks went from 3 of 44 passing to all 44. The 143 related checks I ran all pass. It's all simulated; no real call was placed.
I checked the live database for every column and allowed value the lane writes to. All of them exist, so no call record will be silently dropped.
What the review is checking:

* No AI call goes out without the brokerage's verified callback number.
* Pressing 9 or saying "stop calling" blocks every later call, text and drip to that number.
* Recording really stops when someone objects.
* Florida's hours and three-call limit hold, even when the call count can't be read.

Gaps the builder flagged:

* Voicemail purpose: voicemails read out the internal purpose of the call, which could disclose something private to whoever hears it. This pattern was there before, and I asked the reviewer to recommend replacement wording.
* Ringless voicemail drops and the platform's own phone line: neither carries the new wording yet.

Needs your accounts: a Twilio test account, to confirm recording really stops and that pressing 9 works on a real call. The live call-relay service also has to be redeployed for the new behavior to take effect.
Still running:

* F6's third round, with the money fix;
* Pilot A's third round;
* the billing lane's second round;
* F5, then the keyword fixes;
* Pilot B;
* the lanes for phone, social and email supervision and for routing leads to whoever paid.

Pilot B's second round fixed all eight problems from the creative review, but the videos still aren't client-ready. The builder's own grade is 18 of 25 for the listing video and 19 for the market video. The bar is 22, with nothing below 4. A third round is working on the gap now. Nothing is merged.
What's fixed (I haven't watched the new renders myself yet):

* Agent named: both end cards now show the agent's name and phone.
* One font: every headline, caption and end card uses the same typeface.
* Captions in sync: each photo and caption follows the script's beats instead of an even time split.
* No blank frames: the single-frame blank captions are gone, with zero dips across all 16 renders. The same detector still catches the two from round 1.
* Nothing under phone buttons: in the 9:16 versions, the QR code, captions and Equal Housing logo sit outside TikTok's and Instagram's button areas.
* Real headlines: with AI off, the headline comes from the brief's own title instead of "A Word From Your Agent".
* Market numbers: the market video shows figures with their source and date. With no figures available, it refuses instead of pretending. The figures in this pilot are made up and labelled that way.
* Market QR: it now opens the home-value page. That was confirmed by reading the code from the rendered frames.

The video file checks pass: 30 frames per second, standard colour tagging, listing videos 16 seconds and market videos 24. Pilot B's own checks went from 41 to 77, all passing.
What keeps it below the bar: art direction scores 3 on both videos, and completeness scores 3 on the listing video. The third round is fixing these:

* First and last frames: both are a flat brand-colour screen. The first frame is what platforms show as the thumbnail, so it should be a finished cover.
* Booking link: the call to action points to a booking page that doesn't exist.
* Safe zones: the TikTok and Reels safe-zone figures came from memory. They'll be checked against the published guidance.
* Brand fonts: a brokerage's own brand font isn't loaded yet.

The videos stay silent until you add the ElevenLabs voice key and licensed music. They need to work with the sound off anyway, since most social video autoplays muted. Once the builder's own grade clears 22, an independent reviewer re-grades them.
Still running:

* the call-compliance review;
* F6's money fix;
* Pilot A's third round;
* the billing lane's second round;
* F5, then the keyword fixes;
* the lanes for phone, social and email supervision and for routing leads to whoever paid.

Both rulings are recorded in the owner register and are being built now.
Usage-billed subscriptions get the amount email: the billing builder is adding this to its current round.

* The confirmation, renewal and trial-ending emails go out like any other subscription's. Each one states Stripe's own preview of the next charge: the fixed plan charges plus usage recorded so far.
* It names the date usage is counted to, for example "Amount based on usage through January 2, 2027: $312.40 USD". It says that usage until the period ends can change the final total, and shows the fixed portion separately.
* An email is never held back just because a subscription is usage-billed. It's still held when Stripe hasn't finished calculating tax, the currency isn't supported, there's no one to send it to, or the amount can't be read from Stripe.

No home-value lead magnet without a calendar: the F6 builder is adding this, since it already owns the home-value calendar code.

* Creating or publishing a home-value lead magnet is refused until the agent who receives its appointments has a linked Google or Microsoft calendar. A calendar whose login has expired or can't be read doesn't count.
* For a brokerage or team magnet, the check applies to the agent its appointments go to.
* The refusal says what to do: "Connect your Google or Microsoft calendar first so homeowners can book a time with you". It links to the existing calendar screen.
* Every way of creating one is covered, including templates, duplicating an existing magnet and the AI assistant.
* If a calendar disconnects after the magnet is live, the magnet stays up. It offers no booking times, the agent gets an alert, and the magnet shows "Reconnect your calendar" in the agent's list.

One thing I chose that you may want to change: when a calendar disconnects, the magnet stays published rather than being taken down. If you'd rather it pause until the calendar is reconnected, say so.
I'm re-running the owner-sheet check after adding the two rulings. It's waiting for other lanes' checks to finish.
The independent legal review says the AI-call compliance work isn't ready to merge. Two of the five must-pass checks fail outright and two fail in part. The builder is fixing everything the review found, and nothing is merged.
What failed:

* Opting out stops calls but not texts. Saying "stop calling" or pressing 9 blocks later calls, but texts and text drips still reach that number. The fix makes a call opt-out also block texts.
* Florida's panhandle is on Central time and isn't checked. The calling-hours check used Eastern time only for all of Florida. A Florida number at 7:30 a.m. Central was wrongly allowed. Texas, Tennessee, Kentucky, Indiana and the other states that span two time zones are now covered too. When the caller's location within the state isn't verified, the strictest window applies.
* Voicemails can read a private reason aloud. In testing, one said "needs to sell before the divorce is final", taken from the internal notes. Anyone with access to that mailbox would hear it. Voicemails will now use fixed wording only: who's calling, the callback number and how to stop calls.
* The opening is in the wrong order. Federal rules want the business name at the very beginning and the opt-out right after. The recording notice currently comes first and takes about 10 seconds. The fix puts the brokerage name first.
* Common objections are missed. Phrasings like "I'm not comfortable being recorded" or "I object to being recorded" weren't recognised. The detector is being widened, and the AI will never say recording stopped unless it actually did.
* Ringless voicemail drops skip the checks entirely. They don't carry the required wording and bypass calling hours and the three-call limit. That's only reachable if the drop service key is set in production; I haven't checked whether it is.

What held up:

* An AI call with no verified callback number is refused before it dials.
* When someone objects, the recording really stops.
* Florida's 8 p.m. cutoff and three-call limit work.
* One brokerage's data never reaches another.

Two questions for counsel: I've added both to the counsel packet rather than deciding them.

* Whether these calls need a toll-free opt-out line.
* Whether the line that placed the call can count as the callback number.

Your two rulings: usage-billed subscriptions still getting an amount email, and no home-value lead magnet without a calendar. Both are recorded in the owner register, and its consistency check passes 64 of 64.
Still running:

* the call-compliance fixes;
* F6's money fix, now with the calendar rule;
* Pilot A's third round;
* Pilot B's third round;
* the billing lane, now with the usage-billed email;
* F5, then the keyword fixes;
* the lanes for phone, social and email supervision and for routing leads to whoever paid.

The lane that lets brokerages, teams and agents run their own phone, social and email accounts is built, and an independent review is checking it now. Nothing is merged.
What it changes:

* Texting is blocked until registered: a number on any account — the brokerage's, a team's or an agent's own, including Telnyx and Bandwidth — can't text until the carrier registration for the business actually sending is approved. Before, Telnyx, Bandwidth and older accounts skipped that check.
* STOP replies on an agent's or team's own number: they now reach the opt-out list. Before, those numbers had no route for incoming texts, so STOP replies were lost.
* Supervision: the broker and the compliance officer can see every phone account a team or agent connects and revoke it.
* Social posts: an agent can no longer post to another person's account, and YouTube no longer falls back to whichever account was listed first.
* Brokerage name and disclosures: every post carries the brokerage name and the required disclosures, even when the text already says "Equal Housing".
* Team names: team names follow Texas and Florida's rules on showing the team name with the brokerage's.
* Email campaigns: they carry the sender's identity and a physical address at every level.
* Who pays: usage is charged to whoever your ruling says pays. A brokerage pays for its agents' usage, and a team or solo-agent tenant pays for itself. Nothing is passed on to agents as a fee.

The lane's own checks went from 14 failing to 82 passing. Of the 289 existing checks touching these files, only 100 ran, because other lanes held the shared lock; all 100 pass. The other 189 are running now. All of this is simulated against a test database; nothing was sent for real.
What the builder flagged, and what the review will decide:

* Brokerage-account texts before STOP replies work: texts from a number connected to the brokerage's own Twilio account still go out before replies to that number are proven to reach the system. The reviewer will decide whether a STOP reply can be lost that way.
* Telnyx and Bandwidth stay held: their texts are blocked for now, because nothing records their carrier registration.
* Existing connected numbers: they would need to be reselected to receive replies. There are none in the live database today, so nothing is affected yet.

Still running:

* this review and the 189 checks;
* the call-compliance fixes;
* F6's money fix, now with the calendar rule;
* Pilot A's third round;
* Pilot B's third round;
* the billing lane, now with the usage-billed email;
* F5, then the keyword fixes;
* the lane that routes leads to whoever paid.

The LV-COMMS builder has started the 190 remaining checks as one background job. Each check takes the shared lock in turn, so the other lanes can still run theirs in between, and the job runs without database credentials. The results are going to `/tmp/claude-0/-home-user-v0-Vip-Re-OS-V1/143341a3-3158-546e-a637-0e8308751cbe/scratchpad/wave159/successor/provider/lvc-guards/`.
The builder isn't changing any code while the independent review runs. When the checks finish, it will report how many passed, failed or were skipped, and whether each failure also fails before this lane's changes.
Nothing is merged.
The billing lane's second round is built, including your ruling that usage-billed subscriptions still get an email with the amount. An independent re-review is checking it now. Nothing is merged.
What the usage-billed renewal email now says (made-up brokerage, simulated):
> Your Alpha Realty subscription renews on February 4, 2027
> Amount based on usage through January 2, 2027: $312.40 USD
> Fixed recurring portion: $249.00 USD
> Usage recorded so far: $63.40 USD
> Usage until the billing period ends can change the final total of the next renewal charge.
> To cancel online before February 4, 2027 at 10:00 PM EST: sign in at …/settings/billing and choose "Cancel subscription"…
What else changed:

* Online cancelling: a solo agent who owns the account and a team lead who gets the email can both cancel online now. Before, the solo agent got no email at all, and the team lead got the email but couldn't cancel.
* Dates: renewal and cancel-by dates use the brokerage's time zone instead of UTC.
* Appraisers: the AI-written content in the appraiser packet is blocked from reaching a licensed appraiser.
* Counsel packet: it now correctly says the terms-of-service receipt protection was applied to the live database on December 16.

The lane's own checks went from 46 passing and 35 failing to 81 passing. The legal-packet, subscription, billing-access and operations checks all pass.
One thing I asked the reviewer to rule on: visitors who earlier chose "Necessary cookies only" get the new Functional cookie category switched on until they're asked again. If that turns a category on for someone who refused cookies, it fails, and their earlier choice must carry forward as off.
Still open:

* Prorated charges, one-off charges and plans with mixed billing intervals still hold their emails.
* The cancel page hasn't been opened in a browser yet.
* About 40 lower-priority checks haven't run.
* How many days before an account deletion takes effect is still your call.

Still running:

* the LV-COMMS review and its 189 remaining checks;
* the call-compliance fixes;
* F6's money fix, with the calendar rule;
* Pilot A's third round;
* Pilot B's third round;
* F5, then the keyword fixes;
* the lane that routes leads to whoever paid.

# Post-termination data deletion — the manual procedure

Status: DRAFT PROCEDURE. Not approved, never run. Written in wave 160 (lane LP2) for counsel item 06-1
(`docs/legal/drafts/v2026-12-29/00-COUNSEL-REVIEW-PACKET.md`). No deletion job exists and none is built by this document.

## 0. Decisions that must be made before the first run

| Decision | Who | State |
|---|---|---|
| The number of days after termination before deletion starts | OWNER DECISION (with counsel) | Not decided. No number appears in this procedure or in any text until the owner sets it |
| The retention period for each "kept by law" row in section 3 | Counsel | Not decided. Real-estate transaction records carry state retention periods (`lib/platform/tenant-export.ts` notes 3 to 7 years; not verified against statute here) |
| The named person who runs it and the second person who checks it | Owner | Not named |

Until all three are decided, nothing is deleted under this procedure.

## 1. When it starts

The brokerage's subscription has ended (or the account is terminated), and the day count in section 0 has passed since the end.
It never starts on a suspended or past-due account, on an account with an open legal hold, or on an open data-subject or
regulator request that needs the records.

## 2. Who runs it

A platform staff member (the `platform_role` column, never a tenant seat) named by the owner, with a second platform staff member
checking each step. No AI manager and no scheduled job runs any part of it.

## 3. What is deleted or de-identified, and what is kept

| Data | Action | Where it lives |
|---|---|---|
| Contacts, leads, messages, call records and transcripts, chat sessions, website visitor rows | Delete, or de-identify where another kept record points at the row | `contacts`, `leads`, `communications`, `website_visitors` and their children |
| Voice and face models, recordings used to make them | Delete here and ask the voice or avatar provider to delete; keep the provider's answer | provider consoles and the matching rows |
| Marketing assets, campaigns, tasks, appointments, vendor bench | Delete | the matching tables |
| Seats and sign-in accounts | Deactivate, then remove the sign-in | `users` and the auth provider |
| Acceptance receipts | KEEP. They are append-only (m1408) and prove what was agreed | `platform_tos_acceptances` and the platform evidence rows |
| Invoices, subscription history, payment records | KEEP (books and tax) | `billing_invoices`, the subscription rows, Stripe |
| Consent records, opt-outs and suppression entries | KEEP (proof of consent and the promise not to contact again) | consent event and suppression tables |
| Action and audit ledgers | KEEP | `agent_action_ledger`, `superadmin_audit_log` |
| Transaction and listing records the brokerage must keep by law | KEEP for the period counsel sets, then delete. Offer them to the brokerage first | `transactions`, `documents`, `listings` |
| Backups | Left to expire on the database provider's schedule; never restored for any other use | database provider |

This table is not a census of every table. Before the first run, list every table with a `brokerage_id` column (read-only):

```sql
select table_name from information_schema.columns where table_schema = 'public' and column_name = 'brokerage_id' order by 1;
```

Each table on that list gets one of the actions above, in writing, before anything is deleted.

### 3.1 Does deleting contacts also delete the consent or suppression records that are kept?

Read from the repository (`scripts/schema-fk-map.ts` names which columns point at contacts; it records no delete rule, so the rule
comes from `scripts/add-compliance-rail-tables.sql`). No live readback was done.

- `contact_consent_events.contact_id` and `contact_suppression_list.contact_id` are `ON DELETE SET NULL`: the rows SURVIVE a
  contact delete, but lose the link to the contact. Before deleting, record on each kept row the phone or email it is about, or
  the proof can no longer be matched to a person.
- `deconflict_suppression_log.contact_id` points at contacts; its delete rule was not found in the repository. UNKNOWN.
- Opt-outs held ON the contact row itself (`contacts.opt_out_channels`, do-not-call flags) ARE deleted with the row. Copy each
  opted-out phone or email to `contact_suppression_list` first.

Confirm the live rules before the first run (read-only). A `c` in `confdeltype` is a cascade and stops the run:

```sql
select conrelid::regclass, conname, confdeltype from pg_constraint
 where contype = 'f' and confrelid = 'public.contacts'::regclass order by 1;
```

## 4. Steps

1. Record the request: brokerage, termination date, the day count in force, the two names.
2. Confirm section 1 (ended, day count passed, no hold, no open request).
3. Offer the export. The brokerage detail page's "Download tenant export" (`lib/platform/tenant-export.ts`) is audited and never
   deletes. It covers the named core tables only; its bundle says what it holds.
4. Count rows per table before (saved with the record).
5. Delete or de-identify table by table, inside a transaction, filtered by the one `brokerage_id`. Read the deleted rows back and
   count them: a delete that matches nothing reports no error.
6. Ask each provider that holds the brokerage's data to delete it, and keep the answers.
7. Count rows per table after. Any count that is not zero and not on the KEEP list stops the run.

## 5. How it is evidenced

One `superadmin_audit_log` entry at the start and one at the end, naming the brokerage, the two people, the day count, the before and
after counts, the KEEP list applied and the provider answers. If either entry cannot be written, the run does not start or is not
reported as complete. A written confirmation goes to the brokerage if it asked for one.

## 6. What this procedure does not do

It does not erase one person's data on request (that is the data-subject rail), and it does not run by itself.

Checking the state record-keeping laws and ElevenLabs' own deletion rules against official sources before I set the deletion timing.

I've set account deletion to follow how ElevenLabs handles it, with real-estate record-keeping law deciding what must be kept. The billing builder is rewriting the deletion procedure to match. Nothing is merged, and the procedure has never been run.

**What I took from ElevenLabs** ([deletion help page](https://elevenlabs.io/docs/help-center/account/general/how-can-i-delete-my-account), [privacy policy](https://elevenlabs.io/privacy-policy), both read today):
- The account holder deletes the account themselves from Settings and confirms by typing the account email.
- An account can't be deleted while a payment is outstanding, and deletion is permanent.
- Their policy says: "We won't keep data we generate about your voice for longer than 3 years after your last interaction with us, unless the law requires or allows otherwise."

**How that maps to the OS:**
- **Subscription end:** an ended subscription doesn't start any deletion timer. The account becomes read-only and can still be exported. Deletion happens when the account holder asks for it.
- **Refusals:** a deletion request is refused while a payment is outstanding, while there's a legal hold, or while a regulator or privacy request still needs the records.
- **Inactive accounts:** after 3 years with no sign-in and no subscription, voice and face models are deleted after notice. This is ElevenLabs' voice rule.
- **Providers:** each voice a person cloned is deleted at ElevenLabs, and each avatar at D-ID, and their answers are kept. A delete that fails is recorded and retried, never reported as done.
- **An agent deleting their own account:** this never deletes the brokerage's records. Those belong to the broker, who carries the duty to keep them. The agent's login, profile, personal accounts, voice and avatar are deleted.

**What real-estate law says must be kept** (official texts read today):

| Law | What is kept, and for how long |
|---|---|
| [Texas 22 TAC §535.2(h)](https://www.law.cornell.edu/regulations/texas/22-Tex-Admin-Code-SS-535-2) | 4 years from closing or termination: disclosures, commission agreements, substantive communications with the parties, offers and contracts, commission payments, management contracts, CMAs, BPOs and appraisals, and sponsorship agreements |
| [Texas §535.146(e)](https://www.law.cornell.edu/regulations/texas/22-Tex-Admin-Code-SS-535-146) | Trust-account documents, 4 years |
| [Florida §475.5015](https://www.flsenate.gov/Laws/Statutes/2025/475.5015) | All brokerage records, 5 years; with litigation, 2 years after it ends and never less than 5 in total |
| [California B&P §10148](https://california.public.law/codes/business_and_professions_code_section_10148) | 3 years from closing, or from the listing date if the deal doesn't close |
| [Federal lead-paint rule, 24 CFR 35.92(c)](https://www.law.cornell.edu/cfr/text/24/35.92) | The seller and any agent keep the disclosure 3 years |

A brokerage's records are kept for the longest period among the states it's licensed in, or 5 years if that isn't known.

**A gap this found:** the draft procedure would have deleted messages and call transcripts. Texas requires keeping substantive communications with the parties to a transaction, so those are now kept. Only messages not tied to a transaction are deleted.

**Still open:**
- The legal research tool needed a fresh sign-in, so I read these laws from the official sources linked above instead.
- I couldn't find an official ElevenLabs page giving a backup retention period, so none is cited.
- Counsel still needs to confirm the retention periods.

Your ruling is in the owner register, and its consistency check passes 64 of 64.

Should an ended subscription start no deletion clock, as with ElevenLabs, or would you rather set a fixed day count?

Leads from a paid ad now go to whoever paid for it, per your "Route to who paid" ruling. An independent review is checking it now. Nothing is merged.

**Where a lead from a Meta lead form goes:**

| Who paid for the ad | Where the lead goes |
|---|---|
| An agent | That agent |
| A team | A member of that team |
| The brokerage | The brokerage's normal routing |
| The paying agent is no longer active | The brokerage's normal routing |
| No campaign can be matched | The brokerage's normal routing |

**What else changed:**
- **Lead cost:** the cost of each lead now comes from the right campaign data. Before, it was read from the wrong table.
- **Meta Page check:** a lead from a Meta Page that isn't linked to the brokerage is refused. Brokerages that already connected Meta will need to reconnect once for this check to work.
- **Website forms, the widget and listing pages:** these now carry the campaign tag too.

The lane's own 36 checks pass; they all failed before. All 121 existing checks that touch these files pass. All of this is simulated; no real Meta lead came in. Today's live data has two Meta campaigns and no tagged leads, so nothing is affected yet.

**One gap, now with the ads lane:** ads without a lead magnet, such as listing ads and brand ads, weren't passing the campaign tag, so their leads couldn't be routed to whoever paid. I sent that fix to the ads builder. I also fixed one rule for both lanes: when an agent pays, the ad records the agent's login ID, not their separate agent-profile ID. Those two IDs never match, so mixing them up would send leads nowhere.

**The review is also checking:**
- **Meta's permissions:** whether the Meta connection asks for the permissions needed to fetch a lead at all. The builder found that the lead-fetch permission isn't requested.
- **Payer checks:** whether a forged or cross-brokerage payer can steer a lead. It also checks whether a repeated Meta notification creates only one contact.

**Still running:**
- this review;
- the LV-COMMS review and its remaining checks;
- the billing lane's re-review and deletion rewrite;
- the call-compliance fixes;
- F6's money fix, with the calendar rule;
- Pilot A's third round;
- Pilot B's third round;
- F5, then the keyword fixes.

Should an ended subscription start no deletion clock, as with ElevenLabs?

The independent review says the brokerage, team and agent phone, social and email lane isn't ready to merge. Four of its six legal checks fail. None of the failures can happen today, because no one has connected their own phone or ad account yet, but they would as soon as someone does. The builder is fixing them now, and nothing is merged.

**What failed:**
- **A STOP reply can be lost.** If an agent texts from one number and later switches to another, a STOP sent to the old number isn't matched to the brokerage and is rejected. The fix matches every number the brokerage has ever texted from. If none matches, it still records the STOP against the sender's phone and tells the carrier the message was received.
- **Approval can be faked.** A broker could mark a Telnyx, Bandwidth or older Twilio account as carrier-approved through a general settings form, and texts would go out unregistered. The form will no longer accept that mark, and those accounts stay blocked until real carrier proof exists.
- **A revoke can be undone.** After a supervisor revokes an agent's own phone account, the agent could reconnect the same account and texting would resume, still approved. A reconnect will now start unapproved.
- **YouTube posts can reach the wrong channel.** With no channel picked, a post could go out on the personal channel of a seat without an agent profile, such as an ISA or an admin. The lane's own test treated that as correct. The fallback is being removed, and the brokerage's channel will only be used when it's explicitly granted.
- **Posts can go out without the brokerage name.** If the brokerage's name can't be read, a post currently publishes with only "Equal Housing Opportunity". It will be held instead.
- **Social accounts have no supervisor revoke.** Brokers and compliance officers can revoke an agent's phone account but not their social accounts. That control is being added.
- **Brokerage-account texts aren't held.** Numbers on the brokerage's own Twilio account still text before replies to them are proven to reach the system. They'll be held like agent and team numbers.

**What passed:**
- Email campaigns carry the sender's name, postal address and license number, and have a working unsubscribe.
- Usage is billed per your ruling: the brokerage pays for its agents, and a team or solo agent tenant pays for itself. Nothing is passed on to agents as a fee.
- An agent can't see or revoke another agent's account.
- The compliance officer being able to revoke fits the role rules.
- Texas' team-name rule matches the official text. Florida has no team-name rule, but requires the brokerage name next to online contact details. That placement is being added.

The remaining 190 related checks were stopped partway. They'll run again on the fixed version.

**Still running:**
- LV-COMMS round 2;
- the review of routing paid-ad leads to whoever paid;
- the billing lane's re-review and deletion rewrite;
- the call-compliance fixes;
- F6's money fix, with the calendar rule;
- Pilot A's third round;
- Pilot B's third round;
- F5, then the keyword fixes.

Should an ended subscription start no deletion clock, as with ElevenLabs?

The billing lane's second round isn't ready to merge yet. Its money and cancellation rules all pass, but two legal checks fail and one renewal email is wrongly held. Round 3 is fixing these together with the account-deletion rewrite, and nothing is merged.

**What passes:**
- **Amounts:** every subscription email states Stripe's own figure. The reviewer tried nine cases: fixed price, usage only, fixed plus usage, zero usage, a coupon, tax finished, tax not finished, a currency other than US dollars, and a trial ending. Usage-billed plans are never held, per your ruling.
- **Dates:** a renewal at 2 a.m. UTC on January 5 reads "January 4, 2027" with a cancel-by of "6:00 PM PST" for a Pacific-time brokerage.
- **Cancelling online:** a solo agent who owns the account, and a team lead who owns their team's account, both get the email and can cancel online. Cancelling stops renewal at the end of the paid period.
- **One email each:** a repeated reminder sweep or Stripe notification sends only one email.
- **Counsel packet:** it now correctly says the receipt protection was applied to the live database.

**What fails:**
- **Cookies:** a visitor who earlier chose "Necessary only" now gets the new Functional category switched on, and it's pre-ticked when they're asked again. That turns a refusal into consent. Their earlier choice will carry forward as off.
- **The appraiser packet:** if the agent leaves the contract price blank, the packet fills it in with the AI's own suggested price. An appraiser would read a number the AI picked as if it were the contract price. That breaks the rule that nothing AI-written reaches a licensed appraiser. The fallback is being removed, so the packet will show the real contract or list price or leave the line out.
- **AI overage:** when last period's AI overage is billed as a separate charge, the renewal reminder is held for the whole renewal window. This falls under your usage-billing ruling, so the email will state Stripe's total and name the overage line.

**Smaller fixes in the same round:**
- Older listing-packet PDFs in the agent's library will be labelled as working copies, not for the appraiser.
- Cancellations will be recorded in the action record.
- "Usage through" will give the exact time Stripe's figure was taken.
- A brokerage with no owner on file will get the email at its Stripe billing contact.

**Still running:**
- LV-COMMS round 2;
- the review of routing paid-ad leads to whoever paid;
- the call-compliance fixes;
- F6's money fix, with the calendar rule;
- Pilot A's third round;
- Pilot B's third round;
- F5, then the keyword fixes.

Should an ended subscription start no deletion clock, as with ElevenLabs?

**You need to approve something:** the billing builder is stopped on a prompt asking permission to run a shell command. It can't continue the billing fixes or the account-deletion rewrite until you answer that prompt.

The independent review of routing paid-ad leads to whoever paid says it isn't ready to merge. Four of seven must-pass checks fail, and Meta leads can't be fetched at all yet. None of this can happen on today's data, because no leads carry a campaign tag yet. The builder is fixing everything, and nothing is merged.

**What failed:**
- **Team routing:** a lead from a team-paid ad skips the team lead's own rules, including territories and who owns the mailbox, and uses a default pick instead. On a team-plan account, every lead from its own ads did this. The fix applies the team's own rules, and on a team-plan account its own ads count as the account's ads.
- **Email, organic and QR clicks counted as paid ads:** a click from a brokerage email or a QR code was treated as paid by whoever funded an ad in the same campaign. In testing, a brokerage email lead went to an agent who had paid for one ad. Only an actual ad click will count as paid.
- **Listing leads:** a tag from an agent's own ad could pull an inquiry on another listing to that agent. The ad's tag will only count on the listing, form or lead magnet the ad was actually for, and only while the ad is active.
- **Lead cost:** the brokerage's cost added up everyone's ad spend. With a $30 brokerage ad and a $50 ad on an agent's own account, the brokerage saw $80. It will see $30, and the agent will see their own $50.

**Meta can't deliver leads yet:** the Meta connection doesn't request the permissions needed to read leads (`leads_retrieval`, `pages_read_engagement`, `pages_manage_ads`, `pages_manage_metadata`). It also never subscribes the Page to lead notifications. Both are being added, per [Meta's lead-retrieval docs](https://developers.facebook.com/docs/marketing-api/guides/lead-ads/retrieving/) and its [lead webhook setup guide](https://developers.facebook.com/docs/graph-api/webhooks/getting-started/webhooks-for-leadgen/). After that, Meta's own app review of these permissions will be a step for you.

**What passed:**
- An agent-paid lead goes only to an agent of the same brokerage, even when the payer ID points elsewhere.
- A lead from a Meta Page not linked to the brokerage is refused.
- A repeated Meta notification creates one contact.
- The ID rules the two lanes use for who paid now agree.

I've also sent the ads lane the same team-plan fix for when it records who paid.

**Still running:**
- this round 2;
- LV-COMMS round 2;
- the billing lane, waiting on your approval;
- the call-compliance fixes;
- F6's money fix, with the calendar rule;
- Pilot A's third round;
- Pilot B's third round;
- F5, then the keyword fixes.

Should an ended subscription start no deletion clock, as with ElevenLabs?

Pilot B's third round fixed what it was asked to, but the videos still grade 19 of 25, short of the 22 bar. I looked at the frames myself to see why. A fourth round is fixing what I found, and nothing is merged.

**What round 3 fixed:**
- **First and last frames:** the opening frame is now a finished cover instead of a flat colour, and the last frame is the end card.
- **Booking link:** the call to action now points to a page that exists.
- **Brand fonts:** a brokerage's own font is used; a second-font test render worked.
- **Sound off:** every claim is in the captions, so the videos stand up with the sound off. The voice and music stay off until you add the ElevenLabs key and licensed music.

Pilot B's own checks went from 74 to 91, all passing.

**What I saw in the frames:**
- **Listing video:** it doesn't use photos. The test pictures are flat colour blocks with "FICTIONAL PHOTO 1 – Front elevation" printed across the top, so the video looks like a wireframe. That's a test-input problem more than a product problem. The price card also leaves its lower half as a dim block.
- **Market video:** the text is clean and every figure shows its source and date, but the bottom half of every frame is empty green.

**What round 4 does:**
- **Real photos:** it swaps the placeholder pictures for real photos of one house, from free commercial-use photo libraries. The photos stay out of the code, with each one's source and licence recorded. The address stays made up, and the pilot stays labelled simulated.
- **Price card:** the main photo now fills the card, with the price and room counts across the bottom third. That's the standard real-estate reel layout.
- **Market video:** the content is centred so it fills the frame, and each figure gets a simple icon. A comparison bar appears only if the data has an earlier period; no trend is made up. There's one brand header instead of two.
- **Open-house link:** the "RSVP" code currently points to a page that doesn't exist. It will point to the existing open-house sign-up.

Whatever the builder scores itself, an independent grader will then score round 4.

Should an ended subscription start no deletion clock, as with ElevenLabs?