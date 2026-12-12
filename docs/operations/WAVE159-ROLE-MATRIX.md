# Wave 159 — tenant, office, team and platform role matrix

**Status: FILLED by lane 159O2 (PASS 2) on 2026-12-07** from the role sets in code (read at the line numbers shown on that day) and from the owner rulings OC-1 to OC-13 in `WAVE159-OWNER-RULING-MATRIX.md`. No role list is restated here: each seat names the Set that holds it, and a reader who wants the members reads the Set. Evidence word for every row: PASS—CODE (the rule is in code and the lane guard named in the ruling matrix pins it). Nothing here is a live-database read and nothing here says a database packet has run; every Wave 159 packet is NOT APPLIED. The two-tenant checks with real sessions are NOT RUN (register OI-10).

## 1. Seats and where each is defined in code

A seat is a `users.user_type` value, or the `platform_role` column for staff. The permission vocabulary (`lib/security/types.ts`) and the seat vocabulary are deliberately different sets, so a lender or a title agent is a canonical permission role but is NOT a seat (CLAUDE.md section 4).

| Set | File and line | How it is built | What it answers |
|---|---|---|---|
| `TENANT_ADMIN_USER_TYPES` | `lib/auth/resolve-user-role.ts:291` | the root roster | the operational admin class of one brokerage |
| `ROLES_HELD_OUT_OF_BROKERAGE_MONEY` | `lib/auth/resolve-user-role.ts:465` | a named list of seats removed | who may not keep the books |
| `BROKERAGE_FINANCE_ADMIN_USER_TYPES` | `lib/auth/resolve-user-role.ts:473` | the root roster minus the held-out set | who keeps the brokerage's books |
| `TENANT_COMMERCE_ADMIN_USER_TYPES` | `lib/auth/resolve-user-role.ts:620` | the root roster minus the compliance officer | who may obligate the brokerage to pay (seats, subscription, vendor charges) |
| `LEAD_DESK_USER_TYPES` | `lib/auth/lead-visibility.ts:154` | the root roster minus `NOT_LEAD_DESK_USER_TYPES` (line 152), plus the ISA | who sees brokerage leads (leads belong to the brokerage) |
| `CRM_CONTACT_STAFF_USER_TYPES` | `lib/auth/crm-contact-staff.ts:79` | the contact-scope staff set (`lib/portal/require-contact-access.ts:68`) plus `CRM_CONTACT_STAFF_EXTRA_USER_TYPES` (line 68) | who is staff for a Contact door |
| `OWNER_OF_RECORD_USER_TYPES` | `lib/kernel/resolve-user-office.ts:135` | the root roster minus team lead and compliance officer | who is the whole tenant (`isOwnerOfRecord`, line 147) |
| `PLATFORM_STAFF_ROLES` | `lib/platform/platform-staff-roster.ts:36` | the `platform_role` column, not `user_type` | platform staff (`isPlatformStaffIdentity`, `lib/auth/resolve-user-role.ts:119`) |
| `PLATFORM_ACTOR_ROLES` | `lib/platform/platform-staff-roster.ts:136` | the staff roles plus the non-human actor roles | who may appear as an actor in the staff ledger |
| `ROLE_AUTHORITY_RANK` | `lib/auth/role-grants.ts:98` | an ordered list | the order in which a grant may be given |

The tiers are derived from the root roster by named subtraction. A change to the roster therefore moves every tier at once, which is the intent; `scripts` that pin the roster to CLAUDE.md section 4 keep the prose line and the code from disagreeing.

The staff-seat floor: `requireStaffCaller` (`lib/auth/require-caller.ts:507`) admits a caller only when `isStaffSeat` holds, that is `isCrmContactStaff` or `isPlatformStaffIdentity`; every other seat is refused with the reason `forbidden_seat`. Lane 159F6 swapped 272 session-only doors onto this one floor (`test:wave159-f6`). It is a floor, not a reach rule: it keeps a client or vendor login out of a staff door, and the reach rules below decide which records a staff seat then sees.

## 2. Tenant seats — what each sees and may do

Ruling OC-1: the broker owner is the whole tenant. The leadership grant is recorded when the brokerage is created and backfilled for older ones; a claimed seat type with no evidence fails (`lib/kernel/tenant-creation.ts` `materializeOwnerLeadershipGrant`, `lib/kernel/resolve-user-office.ts` `isOwnerOfRecord`).

| Seat group | Set that holds it | Sees and may do (derived) | Does not |
|---|---|---|---|
| Owner of record | `OWNER_OF_RECORD_USER_TYPES` | every office, team and agent record of the one tenant; the books; seats and subscription | another tenant (the tenant comes from the session, never from a body: CLAUDE.md section 4) |
| Finance admin | `BROKERAGE_FINANCE_ADMIN_USER_TYPES` | the brokerage's books | none of the held-out seats (team lead per m472, compliance officer) keep them |
| Commerce admin | `TENANT_COMMERCE_ADMIN_USER_TYPES` | obligate the brokerage to pay: seats, subscription, vendor charges | the compliance officer |
| Lead desk | `LEAD_DESK_USER_TYPES` | the brokerage's leads; the lead reaches an agent only once qualified or showing positive intent | the compliance officer (section 5 of CLAUDE.md and `is_lead_visible_role()`) |
| Compliance officer (OC-4) | in `TENANT_ADMIN_USER_TYPES`, held out of the books and the lead desk | within scope: correct, approve and send, recorded and version-checked (`authorizeComplianceWrite`, `withComplianceWrite`) | the books; the money acts |

Commission amounts are shown to the agent (their own) and the team lead (their teams'), never another agent's private payout. That is a product ruling (CLAUDE.md section 5), and the reach is read from the agent-work functions in section 4, not from the roster.

## 3. Office seats — what each sees and may do

Ruling OC-2: an office broker sees their own office, including that office's billing page (read only) and its voice board. The reach rule is `assertOfficeBillingReach` (`lib/auth/agent-work-oversight.ts:640`). A tenant that is not multi-location makes a roster seat tenant-wide by seat type alone (`lib/kernel/resolve-user-office.ts:197`); that is review finding R-09, listed in `WAVE159-EXCEPTION-LEDGER.md` section 2, and database packet m1373 closes the self-escalation route (NOT APPLIED).

Ruling OC-13: buyer and seller representation agreements are tied to the LOCATION brokerage (`lib/brokerage/compliance-identity.ts` `resolveResponsibleOfficeBrokerage`). Ruling OC-10: vendor earnings are visible at the SPONSORING office; the owner and finance see the aggregate; the vendor sees their own.

## 4. Team seats — what each sees and may do

Ruling OC-3: a team lead sees their own team plus explicit collaboration grants (`assertOverseesAgentWork`, `lib/auth/agent-work-oversight.ts:96`; `resolveAgentWorkListScope`, line 411). The team lead anchors on `teams.team_lead_id`, and a team is a mini brokerage. Teams see only their own board; platform sees all tenants.

Ruling OC-6: an agent has full ordinary rights over THEIR Contacts and never another agent's (`assertAgentOwnsContact`). Ruling OC-8: the voice manager board is for owners, office brokers (their office), team leads and voice seats, cut to the speaker's reach (`lib/voice/team-commands.ts` `boardSubjectJudge`).

## 5. Assigned-only seats (transaction coordinator, human ISA)

Ruling OC-5: a transaction coordinator and a human ISA see only the Contacts, Listings and Deals assigned to them (`assertAssignedWork`, `lib/auth/agent-work-oversight.ts`; `decideDealDesk`, `lib/transactions/role-guard.ts`; `contact-reassignment`). Two gaps are open and named, not hidden:

- A human ISA assigned a contact by name (`contacts.isa_user_id`) is refused in words until packet m1350 is applied (NOT APPLIED; register OI-25).
- MX-4 waits for the assigned-coordinator rule, and the revoked-staff-grant negative test is NOT RUN (exception EN-01).

## 6. Platform staff

Ruling OC-7: platform staff see and act on everything, audited, with a reason, short-lived where privileged, secrets masked (`lib/platform/staff-action-gate.ts` `gateStaffAction`, `beginPrivilegedStaffAct`). They live in the `platform_role` column, NOT `user_type='superadmin'`, which no live row carries. Impersonation is a support-investigation tool: a grant walks the account and never exceeds it.

## 7. External seats (contact, vendor, lender as a vendor category)

Contacts, lenders and vendors see no financials except their own. A LENDER IS NOT A USER TYPE: it is a vendor category, and so is a title agent (owner, 2026-09-04). The seat is `user_type='vendor'` and the lender-ness is `vendors.category`. It resolves through `lib/kernel/lender-linkage.ts` and is gated by `requireLenderVendorActor` (`lib/kernel/portal-auth.ts:64`); the title twin reads the same way. A user typed `lender` would match none of the five transaction SELECT policies and every read would come back successfully empty, which is why `m603` removes it from the CHECK (written, not part of this wave).

## 8. What this matrix does not prove

- The roster is read from code; the live `users.user_type` values and `platform_role` rows were NOT read (no database in this lane).
- The ruling-matrix guards were last run by lane 159J at its head; lane 159O2 did not re-run them. The integrator's full chain on the certified commit is the proof that counts.
- The 245 open seat-gate census findings (`scripts/seat-gate-census-ledger.json`) are per-door reach work, so a seat's reach on those doors is NOT PROVEN by this matrix.
