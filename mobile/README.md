# Griffith Hiking Club mobile

Release 1 implementation for iOS and Android using Expo SDK 58 and managed
Supabase. The main website supplies the olive-and-paper palette, Anton and
Newsreader typography, and club photography. The app does not read Sanity.
The public website keeps its existing CMS.

## Release 1 scope

- Microsoft sign-in, restricted to Griffith's tenant, with server-side student
  identity checks using the verified Azure identity rather than editable metadata.
- Onboarding uses Microsoft's full name when available, otherwise asks for it,
  then offers Australian mobile collection. The field starts empty; the
  no-Australian-mobile link skips to the emergency-contact step with a null personal phone number.
  Supplied Australian mobiles are normalized to E.164. Profile editing supports
  adding or removing an optional number later.
- Emergency contact: full name, relationship and phone number are required at the
  final onboarding step. Australian mobiles/landlines and international numbers
  are supported. Existing members with no contact see only this final step.
  Contacts can be edited in the collapsed Emergency contact section of Your profile.
- Completing onboarding creates active standalone club membership. There is no
  CampusGroups integration or officer approval requirement. No expiry is imposed
  unless an officer sets one. Repeating onboarding cannot reactivate membership.
- Phone numbers remain **unverified**. No SMS provider or verification is enabled.
- Home and Membership tabs, real event details and in-app registration.
- Profile editing, sign-out and permanent account deletion with a confirmation dialog.
- Member profile pictures use bundled DiceBear Gaze, seeded by SHA-256 of
  `griffithhiking.club~` followed by the trimmed, lowercase account email. The hash
  is stored privately in the database and maintained on account creation/email
  changes. Existing avatar hashes and appearances are preserved. Profiles, offline
  rosters and signed passes carry the hash; avatars and role accessories are drawn
  locally, including after a restart or when first seen offline. No image or
  metadata requests go to DiceBear. Gaze is by DiceBear, licensed CC0 1.0; a bundled
  fallback is used for legacy records without a hash. The base avatar uses
  `react-native-svg` to render its nested eye definitions directly: the iPhone
  image decoder could display the head without the eyes.
- Admins and managers can create drafts through Drafts beside Upcoming events.
  Both can edit events; admins publish drafts and delete events.
- Native sessions persist in device-only SecureStore entries, chunked atomically
  to accommodate long OAuth tokens. Membership is checked with the server on sign-in,
  foregrounding and opening the card. Connectivity failures preserve the last
  authenticated profile, saved pass and prepared hikes; authoritative access denials clear it.

There are no bundled sample people, bookings, messages or attendance. The eight
published website events were copied once into a SQL migration with their actual
2026 dates. All are past events as of 16 November 2026. At the user’s request,
`[TEST] App test hike` was added to the hosted database for 24 November 2026,
using `supabase/fixtures/upcoming_test_hike.sql`. It is clearly marked as a test
and can be unpublished after testing; no real meetup is scheduled.

Offline QR and Bluetooth check-in are implemented. Attended-event galleries,
announcements, carpool chat and Wallet issuance belong to later checkpoints.

## Run the app

```sh
pnpm install
cp mobile/.env.example mobile/.env.local
# Fill in the project's public URL and publishable key.
pnpm dev:mobile
```

The current checkout already has `.env.local` configured and ignored. Never put
Microsoft secrets or Supabase service/secret keys in `EXPO_PUBLIC_` variables.

A native development build is required for the app's OAuth callback scheme:

```sh
pnpm --dir mobile exec expo run:ios --device
pnpm --dir mobile exec expo run:android --device
```

These commands generate ignored native projects and select a connected device.
Xcode and CocoaPods are installed on the current Mac, and the paired iPhone has
an available Apple development signing identity. After installation, run
`pnpm dev:mobile` and open Griffith Hiking Club on the phone. Keep the phone and
Mac on the same Wi-Fi; select the local server in the Expo development launcher.
Native dependencies or app configuration changes require another native build.
Use an installed development build rather than Expo Go for Microsoft sign-in.

`pnpm --dir mobile web` is a development convenience. The hosted project allows
`http://localhost:8081/auth/callback` for local browser testing, alongside the native
callback. Start a fresh sign-in after changing redirects. Supabase silently falls
back to its Site URL when a requested URL is not allowlisted; with a native Site
URL, this can leave a browser stuck on Microsoft trying to open an uninstalled app.
For other ports or devices, add only the exact intended `/auth/callback` URL.
Do not add a wildcard production redirect. Verify the deployed redirect policy:

```sh
pnpm --dir mobile check:auth-redirects
```

This sends a controlled OAuth cancellation through Supabase, asserts the return
URL, and logs no codes/tokens. It creates an auth-log entry but no user or session.
It does not replace a real Microsoft sign-in test.

## Database and authorization

`../supabase/migrations/` contains the schema, row-level security policies, RPCs
and a one-time snapshot of published website events. `../supabase/tests/` tests
authorization against actual Postgres roles. Test fixtures always roll back.

```sh
# Docker must be running. Starts only the local database services needed by tests.
pnpm db:start
pnpm db:test
# Rebuild the LOCAL database after changing migrations (destroys local data):
pnpm exec supabase db reset --local
# Stop the local project database when finished:
pnpm exec supabase stop
```

Direct member-table access is restricted to self and admins. The shared member drawer
returns public identity, verified student email and aggregate attendance to active
members; only current admins receive phone and emergency contact fields. Only officers can list member contact
details or edit events. Published event details are public; drafts are officer-only.
Members cannot change their own status, expiry, member number, officer role or
phone-verification flag. Account/profile mutations use narrowly scoped SQL RPCs.
Deleting an account cascades its profile, identities and officer assignment.

The student rule requires a verified Azure identity with Griffith issuer and tenant
`5a7cc8ab-a4dc-4f9b-bf60-66714049ad62`, an object ID, and a preferred username
at the exact `griffithuni.edu.au` domain. Both student-number and named usernames
are accepted, including `alex.student3@griffithuni.edu.au`. Griffith documents
named student addresses in its [account guidance](https://intranet.secure.griffith.edu.au/computing/account-management/accounts-and-services).
This proves an accepted student account, not current course enrolment. Staff
addresses, guest usernames, other tenants, editable metadata and email-only
claims do not qualify. Real Microsoft sign-in remains an end-to-end release check.

No officer is automatically granted from an email address or the first signup.
After the intended officer signs in, the database owner can grant access using
that verified user's UUID in the Supabase SQL editor:

```sql
insert into club_private.officers (user_id)
values ('<verified-auth-user-uuid>')
on conflict (user_id) do nothing;
```

Remove an officer's role from this private table when their duties end; membership
status and officer authorization are separate. Role edits in the app use an admin-only RPC; members cannot grant themselves access.

Apply hosted migrations with the Supabase CLI using authenticated management
access or a database connection supplied securely. Run a dry run first; never run
`db reset` against the hosted project. CLI migration history must remain in sync.

Generated database types live in `src/data/database.types.ts`. Supabase's type
generator cannot infer nullable SQL function arguments; retain the documented
`expires_on: string | null` correction when regenerating.

## Hosted configuration and remaining release gates

- Project: `griffithhiking-app`, Griffith Hiking Club, Free plan.
- Reference: `nfwnrqbrerpaaamsatmp`.
- Dashboard: https://supabase.com/dashboard/project/nfwnrqbrerpaaamsatmp
- Region: `ap-northeast-1` (Tokyo), selected by Supabase's Auto region.
- Azure is enabled with tenant URL
  `https://login.microsoftonline.com/5a7cc8ab-a4dc-4f9b-bf60-66714049ad62`.
- Email/password, phone and anonymous sign-in are disabled.
- Site URL and native redirect: `griffithhiking://auth/callback`.
- Local browser redirect: `http://localhost:8081/auth/callback`.
- Automatic RLS is enabled and automatic grants on new tables are disabled.
- Both migrations were deployed through the CLI with certificate verification on
  16 November 2026. The live API returns eight published events and rejects
  anonymous access to members and account RPCs. Migration history is recorded.

The existing Microsoft **Connect** application, client ID
`9fd9ed1b-64de-488d-9094-55d4f5be74a5`, now has this **Web** redirect URI
registered and confirmed in Entra:

```text
https://nfwnrqbrerpaaamsatmp.supabase.co/auth/v1/callback
```

The registration is owned in a separate home directory from the Griffith tenant accepted for sign-in. The existing bot callback is also registered.

Before calling Release 1 releasable, verify real student/staff sign-ins and
cancellation on both native
platforms, grant the intended officer role, and test the onboarding/profile/event
flows on devices. Check keyboard, accessibility and small-screen layouts.
Configure the club's Expo project and Apple/Google signing for signed builds,
and provide store privacy/deletion disclosures. No signed IPA/APK or store release
has been produced. `eas.json` contains development, preview and production profiles.

## Checks and code map

```sh
pnpm check:mobile
pnpm lint:mobile
pnpm test:mobile
pnpm build:mobile
pnpm db:test
```

The mobile build exports JavaScript/assets for iOS, Android and web, not signed
installers. CI checks the app and database separately from the existing website.

- `src/app/`: routes, onboarding and officer screens.
- `src/data/club-provider.tsx`: sessions and account operations.
- `src/data/supabase.ts`: client configuration and platform storage.
- `src/data/events.ts`: database event queries and optimistic edits.
- `src/domain/`: dates, membership, input validation and secure storage adapter.
- `src/components/`: shared visual and form components.
- `src/theme.ts`: website-derived colours and typography.

### 17 November account updates

Migrations `202611170001_optional_phone` and `202611170002_microsoft_profile_name`
are applied to the hosted project and recorded in migration history. Phone
collection can be skipped; Microsoft-provided names are read-only in the app
and enforced by the profile RPC using verified Azure identity data. Names
entered manually remain editable. The deployed function bodies were verified
against the local database test version (73 passing assertions).

### Trail pass

Membership IDs use random `GHC-XXXX-XXXX-XXXX` values instead of a sequence.
Migration `202611170007_random_member_numbers` updates existing IDs and the
new-member default. The database retains uniqueness and prevents client edits.
The ticket encodes the server-issued `GHC1` credential. Its Ed25519 signature can
be verified offline. The payload contains an opaque member ID, pass ID, validity
window, optional signed `av` avatar hash and accessory `role`; it contains no name, email, personal
phone or emergency contact. QR and nearby check-in use the same credential.
Verified check-in records retain the hash and role, so the avatar and accessory
do not require an image cache. The signed role only selects artwork; scanner and
registration permissions are independently checked. Role changes issue a new
canonical pass on the next online refresh; offline appearance reflects issuance. Legacy passes without `av` remain valid and use the prepared roster hash.
The next online pass refresh replaces a legacy barcode with one containing `av`. Passes
last up to 90 days, capped by membership expiry, and renew online near expiry.
The exact canonical barcode is stored on the backend and reused by the app;
future Apple/Google Wallet issuance must use this same value. Wallet issuer setup
remains deferred. The website's legacy unsigned scanner does not accept this new
app credential; use the app's check-in screen.

The signed QR prevents fabricated membership credentials, but a copied QR remains
a bearer credential. It is not proof of physical identity. Scanners show the member
name and avatar for an organiser to check. Cached revocations and confirmed rosters
work offline; changes made after preparation become known on refresh/reconnection.

### Home and hiking history

The olive stats card opens personal hike history; its pale-green footer opens the
all-time leaderboard and shows the caller's position. `hike_leaderboard` (migration
018, deployed) ranks active, unexpired members by synced check-ins on published
hikes/trips. Social attendance is excluded. Equal counts share competition ranks
(1, 1, 3); the list contains at most 10 people, with alphabetical name and ID
ordering to break display ties at the cutoff. The caller's own position is returned
separately even below tenth, while zero hikes has no rank. Names, avatar hashes,
accessory roles and aggregate counts are the only profile data returned; no
contact details or individual attendance records are exposed. The query requires
an active, verified student membership and does not grant raw table access.

Standings are cached per signed-in account for offline use. Focus, foreground,
check-in sync and pull-to-refresh update them without clearing the visible card.
Offline receipts enter the shared ranking when uploaded; the personal stats can
include them immediately. The leaderboard page highlights the current member,
uses avatars generated locally from the saved hashes, and has no extra subtitle
or separate own-position row. The Home card still shows the caller’s position.

Home shows one tappable stats section (hikes, kilometres walked and longest hike),
followed by upcoming hikes and club events. There are no badges, milestones,
coming-soon messages or public past-event lists. The entire green section highlights
as one button and opens Your hikes: a newest-first list of full-width hike cards, without
sort controls. HikeHistory accepts only attendance-backed records, not the public
event archive.

Attendance now comes from accepted check-ins. Bluetooth receipts count locally
immediately; QR scans count on the member’s phone after the scanner uploads and
the member refreshes. History is cached for offline reading. Social events do not
count as hikes. Distance is frozen at scanner preparation; unknown distance is
never fabricated. Nothing is inferred as attended from registration or event dates.

Cards and details use the main website's one-to-five mountain difficulty scale,
including its SVG path and colours. The detail screen shows the difficulty name,
event information and in-app registration. Open registration confirms immediately;
approval-required hikes collect requests for officers to choose from. There is no
capacity limit, automatic allocation, waitlist or first-come ordering. Cards and
detail pages label the joining mode as Open registration or Approval required.

Meeting points can use shared Apple or Google Maps pins. The
private event_meetups table stores the HTTPS link. The compact meeting card opens that exact URL once the member is confirmed. Older named
meeting points open a Google Maps search. This is a map-app handoff, not an
embedded map or an in-app pin picker. Descriptions remain optional and take no
space when blank. The profile modal has no explicit X button; saving still closes it.

## In-app hike registration

Migration `202611170008_event_registration` moves time and meeting-point values
from public events into a private table. `app_events` only returns them to confirmed
participants, or to officers explicitly using the management view. The app shows
a lock tile otherwise; pending requests do not receive the hidden values.

The backend supports Open registration and Approval required. Admins and managers
can create drafts, edit events and manage registrations in the app; admins publish drafts. Members can withdraw requests or cancel;
reapplying to an approval hike needs a fresh decision. Repeating a declined
request cannot erase the decision.
Active standalone club membership is required (created automatically by onboarding).
Registration does not create attendance or affect hike stats.

Two clearly labelled test hikes allow comparison in the app:

- `[TEST] App test hike` requires approval and keeps meetup details locked while pending.
- `[TEST] Open registration hike` confirms immediately and reveals its test time and map pin.

Neither is a real scheduled meetup. Approval notifications and the remaining management screens
are deferred. Registration decisions remain stored in Supabase.

## Emergency contacts and refresh behaviour

Migration `202611170009_emergency_contact` stores emergency contacts privately,
returns only the signed-in member’s contact through `app_account`, and saves
onboarding/profile changes atomically. The old two-argument onboarding operation
is internal only. Account deletion also deletes the emergency contact. Membership
IDs and status are preserved when an existing member supplies a missing contact.

Home, hike details, the trail pass, Leaderboard, Your Hikes, check-in and All
Members share page-wide pull-to-refresh through `usePageRefresh`. Each pull
refreshes the account and reconciles pending attendance before fetching the
page’s data (attendance sync is unnecessary for the member directory). Home
reloads events, hiking stats/history and leaderboard position together. The
spinner lasts until all page requests settle; one failure does not prevent the
other loaders from running, and repeated pulls share one operation. Concurrent
check-in sync callers await the same upload rather than returning early.

Check-in pull forces a fresh signed roster, bypassing the preparation cache;
it does not repeat self check-in within the same screen visit. Pulling the trail
pass also clears prior pass and nearby check-in errors without interrupting an
active Bluetooth request. Only a user swipe activates the pull-down indicator;
navigation refreshes run silently. Focus refreshes keep the
loaded content mounted, replacing it in place when the request finishes. A failed
refresh keeps public event information but removes private meetup details and
registration actions until access is checked successfully again.

## Admin identity

The existing server-controlled officer role is displayed as Admin in the app.
The shared MemberAvatar accepts the member and adds an outlined pastel crown to
admin avatars, with an accessible admin label, in the header and profile view. It never infers access
from a client-side email. Hike creation is available through the admin-only + on Home; hike editing is available from the detail-page pencil; other management tools remain deferred.

Accessories use locally generated Gaze metadata to match the exact sampled head
rotation and scale. Crown placement adapts to all eleven Gaze silhouettes. The
base image and accessory use the same hash and options, with animation disabled.
A bounded memory cache avoids repeat work; rebuilding it needs no network or
stored image. Profile roles come from the authorised profile/roster. Check-in presentation can
use the signed pass role; legacy passes fall back to the prepared roster.
Accessories use Gaze's pastel palette and dark ink outlines (2.2 units in the
100-unit SVG viewBox, approximately 1px at 44px). Admin uses a peach crown,
manager a green ranger hat, priority a lavender lightning bolt; default has none.
The shared component accepts a presentation-only role, with existing admins always
showing the crown. All variants share one metadata fetch per seed and adapt to the
same head transforms. This adds no native dependency.
The account response supplies the server-controlled role, so manager and priority
accessories appear automatically. The optional accessory prop itself grants no
permissions. Managers can create drafts and edit events; admins publish drafts.

## Creating events

Admins see a + beside Upcoming events. It opens a protected Create event modal with
name, Australian-format start and optional end date,
location, walking distance and the website difficulty scale for trail events,
Open registration / Approval required, and private time / Maps pin fields.
Publish event calls the existing officer-authorized `save_app_event` RPC and returns
to Home, which refreshes silently. Descriptions are not required or fabricated.
An admin-only pencil beside the hike’s registration button opens the same form
with the existing values. Editing fetches the officer view so private meetup fields
are preserved even if the admin has not registered. Save changes updates the same
record with its original `updated_at` version, rejects conflicting edits, and closes
the modal. Fields not exposed by the form (photo, descriptions, links, publication
status) are preserved. Unchanged past dates and legacy
distance / meeting-point formats are preserved too.
New events use the existing fallback event photo; photo uploads remain deferred.

## Priority registration

Migration `202611170010_priority_registration.sql` adds private manager/priority
role assignments. Existing officers remain admins. Admins, managers and priority
members all confirm immediately when registering for an approval-required hike;
ordinary members still request approval. Registration still requires a verified
student identity, active unexpired membership and a published upcoming event.
Meeting details remain private until registration is confirmed. Cancellation
relocks them, and priority applies again on rejoining. An existing pending request
can be confirmed by tapping Register after receiving priority; an explicit admin
decline is never overwritten by priority registration.

`app_account` returns the current role. `set_member_role(member_id, new_role)` lets
only existing admins assign manager/priority or restore default member status.
It cannot create or downgrade admins. Assignments are private, record the assigning
admin and cascade on account deletion. Admins can now edit roles from another member’s Edit profile drawer.
Managers can create drafts and edit existing events, including published events,
without approval. Only admins can publish drafts. Priority members have no event
management permissions. Managers additionally have check-in and registration-management access. Role removal affects subsequent registration attempts and does not
cancel an already confirmed place.

## Event organisers

Migration `202611170011_event_organisers.sql` stores a nullable organiser member
reference privately for each event. New hikes default to their creator; existing
hikes are left unset. The create/edit form offers a searchable active-member
picker, including name and role-aware avatar, and allows clearing the organiser.
The organiser is shown beneath the location on the detail page, never on cards.

Admins and managers can search organiser candidates or save assignments. Search returns
at most 30 matches and only ID, name, avatar seed and role. Event responses expose
that same narrow identity to signed-in students, without email, phone or member
number. Name/avatar/role follow the linked profile, and deleting the account
clears the organiser without deleting the hike. Assigning an organiser grants check-in access for that hike, including its
confirmed-member roster; it grants no publishing or role-management permissions. Existing inactive organisers may remain on historical
hikes, but new assignments require an active, unexpired member.

Organiser changes share the event's save transaction and version check. Older
clients that omit the organiser field preserve an existing assignment; explicitly
sending null clears it. Search results ignore outdated responses and the picker
closes on selection, dismissal or a tap outside.

## Member directory

Admins and managers see an All members link below their trail pass. The protected
`members` route shows the overall member count, name search and alphabetical rows
with role-aware avatars. It includes every member record, regardless of membership
status. Search keeps the overall count visible; the list loads further results
automatically on scroll, without page controls or a load-more button.

Migration `202611170012_member_directory.sql` adds the read-only `member_directory`
RPC. Every request requires a verified admin/manager role and returns only ID,
name, avatar seed and role. It does not grant managers raw member-table access or
expose phone, email, emergency contact or membership numbers. Backend batches are
bounded at 50 rows. Total and matching counts are returned even for empty results.
The app debounces searches, ignores outdated responses, prevents concurrent scroll
loads and deduplicates merged rows. Focus refresh is silent; user pull refresh has
a spinner. A permission denial clears previously displayed directory data.

### Hike deletion and tab paging

Admins can delete a hike from the bottom of its edit form after confirming.
The delete request matches both the ID and loaded version; existing database RLS
restricts it to verified admins. Foreign keys remove associated registrations,
meeting details and organiser assignments. No schema migration is required.

Home and Membership share a fixed club header and bottom tab bar. Their bodies
sit side by side in a native horizontal paging ScrollView, so dragging follows
the finger and preserves each page's vertical scroll position. Settling a page
updates the Expo Router tab, while tab presses and logo navigation scroll the
same pager. Both tab icons use filled variants when selected.

## Offline check-in

Admins, managers and the assigned hike organiser can open **Check-in** from a
hike’s detail page using the scanner icon beside Edit. The app automatically
prepares upcoming hikes the member can manage when Home or a hike loads online.
Opening check-in loads the saved copy immediately and refreshes quietly, then
refreshes once per minute while foregrounded. This saves a seven-day, signed,
device-specific scanner permit, confirmed roster, verification keys, known pass
revocations and existing check-ins. Home has no separate check-in section; cached
hike cards and details preserve the route to the scanner after an offline restart.
Cached navigation never unlocks private meeting details.
Members must open Membership online once to cache their signed trail pass.

Opening the check-in screen also records the scanner’s own attendance using their
saved signed pass. This happens only when the screen is opened, never during
background hike preparation. Admins, managers and the assigned organiser need no
separate RSVP for their own attendance; other members still require confirmed
registration. Repeated opens use the same durable record and count once. Migration
`202611170014_organiser_self_checkin.sql` enforces this narrow self-check-in exception
on upload while retaining all scanner-authority and credential checks.

- The camera occupies the top of the check-in screen. **Scan QR code** enables
  camera access when needed; subsequent visits open it automatically. Scanning
  checks the signature, membership validity window and cached
  confirmed roster. A receipt is signed with the scanner’s device key and saved
  to SQLite before the app confirms success.
- A single **Nearby check-in** toggle switches between **Open** and **Closed**.
  Opening it advertises the hike over Bluetooth. Keep the screen open; it stays
  awake. Members tap the white **Check-in** button with its green check icon below
  their pass. An authenticated,
  encrypted exchange returns a durable signed receipt and a green confirmation
  with the member’s name, hike and time. If no device is found, use the QR code.
- Receipts survive app restarts and retry upload while signed in and foregrounded.
  The server verifies signatures, canonical credentials, scanner/uploader authority,
  current confirmed registration and validity windows. Unique hike/member rows
  prevent duplicate attendance and distance. Rejected records stay visible for
  review; refresh the hike before rescanning a corrected registration.

Nearby connections authenticate the scanner with a club-signed permit and device
signature. X25519/HKDF establish separate directional ChaCha20-Poly1305 keys;
sequence numbers prevent replay within a connection. Scanner-to-scanner
Bluetooth reconciliation is deferred; devices upload independently when back online. Framing supports the minimum
20-byte BLE payload; host notifications use acknowledgements and bounded retries.
Nearby exchange is foreground-only. Devices need Bluetooth permission; scanning
QR codes additionally needs camera permission. No phone/contact data is exchanged.
An offline scanner cannot learn about later revocations until it reconnects.

Check-in rows swipe left to reveal a rounded red trash button. Only one row
stays open at a time, with finger-tracking movement and a short removal transition. Admins, managers and the assigned
organiser can remove a check-in using a valid prepared hike offline. Durable
per-member/event deletion cutoffs are uploaded before receipts and prevent old
scanner uploads or cached rosters restoring attendance. Explicit newer QR or
nearby scans can check the member in again. Opening check-in automatically checks the organiser in once per screen visit,
including after deleting themselves. Refreshes during that visit do not restore
a deliberately deleted self check-in; leaving and reopening does. Rejected removals restore the local row and show
an error. All scanners and members reconcile relevant deletions on reconnect;
current server permissions are checked when applying each removal. History and
stats remove local attendance immediately; shared rankings update after upload.

### Check-out and return tracking

The attendance screen switches between Check-in and Check-out. Mode controls both
QR scanning and nearby requests; changing mode closes the advertiser, which must
be explicitly reopened. Check-out shows Still out first and an expandable list
of returned members with timestamps. The organiser can check themselves out from
their own row. This never deletes attendance, hike distance or leaderboard credit.

Check-outs are separate signed receipts with an authenticated `action: check-out`.
Legacy check-in receipts keep their original signature encoding. The Bluetooth
handshake signs the mode too; the member verifies action, hike and identity before
showing success. The same valid trail-pass QR works for either scanner mode.
Both sides persist the receipt before confirming, and records survive restart.
Check-out may arrive at the server before a different offline scanner uploads
check-in; it does not create attendance and later check-in does not undo return.
Repeated scans deduplicate. Completed attendance cannot be silently reopened by
scanning in again; removing the attendance clears its associated return first.

The Trail Pass button changes to Check-out after a successful nearby check-in.
Check-in uses Bluetooth even online. Check-out first uploads pending attendance,
then uses the authenticated network endpoint when connected. Network failures fall
back to nearby check-out; explicit server rejections are shown. There is no dropdown
or event-name subtext. Check-in has a green icon and Check-out a red icon.
QR-scanned attendance and return receipts arrive on reconnect. If a member’s phone
has never received an offline QR check-in, the organiser can scan its QR to check out.

Online returns require existing attendance for the authenticated member. The Edge
Function signs a separate `GHC-CHECKOUT1` receipt bound to the original check-in ID,
original credentials, member, event and return time. The database rechecks the
original check-in under the event lock, so removal/re-entry cannot be closed by a
stale response. Offline clients verify the issuer signature; they never manufacture
network attendance or scanner authority. Returns remain verifiable after the
original attendance credentials expire and preserve attendance credit.

Pending check-ins/check-outs/removals retry on connectivity changes, app activation,
and every 30 seconds while active. Calls arriving during an upload request another
pass before the shared promise resolves. Open scanner pages refresh every 15 seconds
and on reconnection, without clearing the visible list. The operating system may
suspend a closed/background app; reopening resumes the durable queue. While the
Trail Pass is focused and foregrounded, it also fetches the member’s server attendance
every five seconds: an organiser’s online QR scan switches their button to Check-out
without a manual refresh. Failed refreshes retain the last verified state.

No attendance automatically expires or marks someone returned. Offline scanner lists
only know their saved server data and local receipts. Other scanners' records merge
online; scanner-to-scanner wireless reconciliation remains deferred. The empty
check-out list says “Everyone’s back.” only when a prepared list is available, with
an explicit local-list qualifier offline.

`NothingHere` supplies an outlined leaf and “Nothing here yet.” for upcoming events,
history, rankings, the empty member directory and empty check-in lists. Check-out,
errors, 404s and search results retain their specific meaning.

Event history and leaderboard counts include all published event types. Walking
kilometres still come from recorded distances. Event type is not shown or selected;
distance and difficulty are optional for every event. Existing internal event kinds
and RPC/cache names remain compatible.

### Attendance management and member drawers

Attendance rows show check-in and check-out dates/times. Their menu offers manual
check-out, Remove check-out, and Remove check-in. Removing a check-out keeps attendance
credit, persists a cutoff locally, and reconciles a server tombstone so late receipts
cannot restore the removed return. Pending changes sync quietly in the background.
Admins, managers and the event organiser share attendance-management access.

Member check-out never succeeds optimistically. It requires a verified receipt
from a server-persisted return or the nearby organiser's durable store. A failure
shows “Check-out wasn’t confirmed”; it neither hides the active attendance nor queues
an unacknowledged return. In offline operation, confirmation applies to that organiser;
other scanners learn about it after synchronising online.

Tapping member identities opens `/member/[id]`, with avatar/accessory, name, verified
student email, the green stats card and leaderboard position. Admins additionally see
click-to-call phone and emergency contact details. Managers do not receive contacts.
`member_profile` rechecks access on the server. Drawer contacts stay only in memory,
are cleared on background/blur/account changes, and are re-authorised on reopening.
The drawer's route parameters contain public identity fallbacks only. Own profiles
provide an Edit profile button to the existing account editor.

### Backend deployment

Apply `202611170013_offline_checkin.sql`. Create a 32-byte Ed25519 private key
outside the repository. Store only its base64url public key in
`club_private.trail_signing_keys`, with one `issuing` row. Set the Edge secret
`TRAIL_PASS_SIGNING_KEYS` to a JSON dictionary of key IDs to base64url private keys.
Never put this secret or the service-role key in mobile environment variables.
Deploy `supabase/functions/trail-pass`; its `verify_jwt=false` config delegates JWT
validation to `auth.getUser`, which runs before every action. SQL independently
requires verified Griffith identities and limits service-only mutation RPCs.
Keep old non-revoked public keys available until their credentials expire.

The hosted project has migrations through 027, its issuing public key, encrypted
signing secret and the updated `trail-pass` function deployed. Apply migration
018 before deploying the function with removal reconciliation; apply 019 before
deploying the function with check-out and own-attendance responses; apply 020 before
deploying the online check-out endpoint; apply 021 before deploying checkout undo
reconciliation and member profiles. Deploy the signer
that preserves `av` and `role` before applying migrations 015/016, so newly issued
canonical barcodes retain their database avatar and role snapshots. A private signing-key backup is
stored outside the checkout in the Mac’s `~/.local/share/griffithhiking/` directory
with owner-only permissions. The dashboard deployment bundles the local function
and crypto modules; the checked-in TypeScript remains the source of truth.

### Testing and native builds

`pnpm --dir mobile test` covers Home’s actual refresh handler, delayed/concurrent
attendance sync, independent loader failures and spinner completion. It also includes real SQLite persistence tests and simulated BLE
adapters running the actual check-in code. They cover minimum MTU, dropped
notification retry, QR/Bluetooth deduplication, automatic preparation, cached hike
navigation, restart,
account isolation, offline upload retry and refusing success on storage failure.
Removal tests cover restart, stale receipt imports, deliberate rescans, remote
member reconciliation, permission rejection and restoring self check-in on a new visit after deletion.
Return tests cover signed intent, wrong-mode/wrong-hike rejection, offline
QR/nearby checkout, restart, upload order, membership credit and storage failures.
Cryptographic tests cover altered/expired credentials, signed avatar hashes/roles,
legacy passes and channel replay. Offline QR/nearby tests persist the signed
accessory role through receipt storage and restart. Avatar tests prohibit network access and verify
deterministic regeneration in a fresh process without native structuredClone.
`pnpm db:test` checks permissions and deduplication against PostgreSQL with fixtures
that roll back. No real attendance is created by these tests.

A second physical phone is still required to validate radio discovery, permissions,
throughput and device-to-device behaviour on iOS↔iOS and iOS↔Android. Simulation
and successful native compilation do not replace those checks.

For independent offline launch, install a bundled **Release** build. A development
client that needs Metro is insufficient for cold-start testing without the Mac:

```sh
pnpm --dir mobile exec expo run:ios --configuration Release --device --no-bundler
pnpm --dir mobile exec expo run:android --variant release --device --no-bundler
```

For the two-phone acceptance test: cache the member pass and prepare a hike on
both scanners online; disconnect internet while leaving Bluetooth on; restart
both apps; scan/check in the same member on each device; reconnect
and verify the member has exactly one hike/distance entry. Also test Bluetooth
disabled, no host, an unconfirmed member, expired preparation and interrupted upload.

### Event registration management

Active admins and managers see Registered counts on event details, plus Awaiting
approval for selection events. Each opens a searchable alphabetical roster; profile
identities open the shared member drawer. Managers can approve, remove, and restore
removed registrations, with a confirmation for removal. Member withdrawals remain
withdrawn and attendance records are preserved. Open events show one primary list.

Migration `202611170022_registration_management.sql` adds narrow roster and decision
RPCs. The roster includes name, avatar, role, status and version only. It does not
expand manager access to phone or emergency contacts. Mutations recheck role and
membership on the server and compare the loaded registration version under the event
lock, so concurrent decisions or member withdrawals cannot be silently overwritten.
Decisions require connectivity; failed requests never optimistically change counts.
Pull-to-refresh includes the roster, and event detail counts reload on return and
after the viewer registers or withdraws. Removed registrations remain under Removed
for restoration; they are not deleted from the database.

### Member bios and admin profile editing

Profiles display a short bio in a white speech bubble hanging from the centred avatar. Only admins
can edit any bio, including their own. Managers retain self-service phone/emergency
contact editing but cannot change bios or edit other members. Admins can open Edit
profile on any member drawer, update contact details and bio, and edit manually
entered names. Verified Microsoft names stay disabled and are independently enforced
by the mutation RPC using the target member's Azure identity.

Migration `202611170023_member_bios_profile_editing.sql` stores bios privately and
exposes them through the member drawer RPC. Its admin edit endpoint validates and
saves the name, phone, contact and bio in one transaction, checks the loaded profile
version, and clears phone verification only when the number changes. Non-admins
receive neither the private contact fields nor the edit metadata. Existing self
profile endpoints cannot write bios. Clearing the bio removes the speech bubble.

### Admin role editing

Admins can choose Member, Priority, Manager or Admin in another member’s Edit
profile drawer. The avatar previews the selected accessory; Save changes writes
the role and profile atomically, then closes the drawer. Own-role editing is
hidden and blocked by the server, so admins cannot remove their own access.
Managers and other members cannot edit anyone’s role.

Migration `202611170024_profile_roles.sql` includes roles in the optimistic profile
version, serializes role writes and rechecks active admin authority after acquiring
the lock. This prevents stale forms or concurrent demotions from overwriting newer
roles or removing both admins. Existing clients can omit the role to preserve it;
the legacy lower-role endpoint retains its restrictions and shares the lock.
Promotion to Admin updates the actual officer authority; demotion removes it.
Role accessories and account permissions refresh through the existing profile and
account loaders; cached offline passes reflect their last signed role until refreshed.

### Draft events and manager editing

Home’s Drafts link beside Upcoming events opens a management-only list,
ordered by last edit, whose cards open the draft editor. New events are created
from this list, so all event creation starts in Drafts.
Drafts require a title, date and location; distance, difficulty and meeting
details remain optional. They are never part of the member Home feed and cannot
accept registrations. Both roles can edit any draft or published event; changes
to published events go live immediately. Only admins see Publish event and
Delete event. Publishing saves the current form and makes the event visible in
one transaction, then opens its event page. Managers cannot publish or unpublish.

Migration `202611170025_event_drafts.sql` gives active, verified managers access
to management event reads and organiser search, retaining the narrow identity
fields. Publishing uses a separate admin-only RPC; regular saves cannot change
publication state. Every mutation checks the loaded event version and role, and
locks against concurrent role changes. Failed publication rolls back form changes.
Private draft data is never written to the offline event cache; failed management
refreshes clear it. Existing contact and role editing remain admin-only.

The profile role picker opens a floating menu with outside-tap dismissal. It
uses the same outlined accessory artwork as avatars and leaves the form layout
in place while open.

### Event push notifications

Migration `202611170026_push_notifications.sql` adds push delivery without an inbox.
The only triggers are new publication, officer approval, declined applications,
removal of confirmed registration, public date/location changes, private meeting
changes, cancellation, the day-before reminder, and manager-created drafts.
Manager drafts notify active verified admins on first save only. Admin-created
drafts and later draft edits are silent. Publishing is still admin-only; managers
can edit live events immediately. Cosmetic edits, distance and difficulty changes
are silent in this checkpoint. Public and private edits in one save share a
per-recipient key and produce one notification. The acting member, unverified,
inactive and explicitly marked test accounts are excluded.

Reminders are scheduled at 18:00 Australia/Brisbane the day before the start date,
with a two-hour catch-up window and expiry at midnight. Event time remains free
text; reminders never guess a timestamp from it. Current registration, active
membership, role, event cancellation and reminder date are rechecked before
sending. Registrations that have since changed suppress obsolete decisions.

`club_private.push_jobs` is a private, transactional outbox; it is not exposed as
an inbox. `push_deliveries` binds each job to a device/token and uses leased work,
bounded exponential retry and Expo ticket/receipt tracking. A missing receipt is
rechecked without resending an already accepted message. Invalid tokens are
disabled. Rows are retained for 30 days for diagnosis. HTTP timeouts can still
produce duplicate provider delivery: push is not exactly-once. Expo acceptance
and successful APNs/FCM handoff do not establish that a member saw the message.

Device registrations are tied to a verified member and their live auth session.
Sign-out unregisters the installation; revoked sessions delete bindings. Reusing
an installation for another account removes old deliveries. The app also validates
the recipient and destination before opening notification links. Bodies never
contain phone numbers, emergency contacts, hidden meeting times or map pins.

`push-notifications` is a Supabase Edge Function with JWT verification disabled
because it uses a separate random worker secret, not a member JWT. The secret is
created in the private worker config by the migration, is never sent to the app,
and is checked through a service-role-only RPC. Supabase Cron calls the worker
once a minute through pg_net. No service-role key is embedded in the cron command.
The worker secret, token tables and dispatch RPCs are inaccessible to app roles.

Deploy the function, then enable the scheduler through an administrative query:

```sql
update club_private.push_worker_config
set project_url='https://nfwnrqbrerpaaamsatmp.supabase.co', enabled=true
where singleton;
```

The app is linked to Expo project `c0c9ae97-5a0f-4c6c-83f8-35f18c0e3719` under
`williamjaackson`. Platform push delivery is deliberately gated in `app.config.ts`:

- iOS: enrol in the paid Apple Developer Program, configure the Expo APNs key,
  then build with `GHC_IOS_PUSH_ENABLED=1`. Until then, the notifications plugin's
  `enableRemoteNotifications` option is false, so Personal Team installs remain
  supported and the notification switch is hidden.
- Android: configure the Firebase Android app for `club.griffithhiking.app`,
  upload its FCM v1 service account to Expo, and supply the local or EAS file path
  in `GOOGLE_SERVICES_JSON`. Both the Google services config and Expo credentials
  are required before delivery can be tested. Never commit service-account keys.
- With a platform configured, the app requests permission after registration or
  through Notifications in Your profile. It refreshes the device token on launch,
  foreground and token rotation. The switch disables this installation, not other
  devices. No badge or notification inbox is created.

Publishing and material live edits show an audience-count confirmation. The count
is eligible members, not guaranteed recipients (push permission and delivery can
fail). Cancel event is separate from the existing permanent Delete event action. Cancelled
events remain accessible through their notification links, show Event cancelled,
leave the upcoming feed, and reject new registrations/approvals. Existing attendance
is preserved. Permanent deletion remains admin-only and removes the event and its queued notifications. There is no submit-for-review action or review-status workflow.

`push_notifications.test.sql`, `notifications.test.ts` and `push-worker.test.mjs`
cover recipient permissions, privacy, deduplication, stale jobs, account rebinding,
leases, provider errors and notification routing. Real device delivery still needs
platform credentials and a physical end-to-end check after they are configured.

### Chats — checkpoint 1

Migration `202611170028_chats.sql` adds pinned Announcements, event conversations
and one DM per member pair. All message content, reactions, preferences and read
cursors live in `club_private`; only narrow, authenticated RPCs expose them.
`public.chat_activity` is an RLS-protected, content-free Realtime invalidation
signal. The app also reconciles on foreground, focus, pull-to-refresh and every
20 seconds while active, including membership revocation that cannot be sent to
a now-unauthorised subscription. No new Edge Function or client secret is needed.

- Active, verified members can read Announcements. Only admins can post. There
  are no join/leave messages, and only admins can request its readership.
- Published events automatically have a channel. Confirmed registrants and the
  organiser can read the full history. Pending/declined/withdrawn applicants
  cannot. Roles do not automatically grant access to every event conversation.
  Cancelled event conversations remain readable but cannot receive messages.
  Event deletion cascades its conversation. Past events stay conversational.
- A member can start a DM with a current shared event participant, someone who
  has enabled **Allow messages from anyone**, or someone with whom they already
  exchanged a message. Announcements never count. Empty conversations do not
  preserve eligibility; an actual message does, including a later-deleted one.
  Eligibility is rechecked when sending. No staff role permits browsing others’
  DMs. The profile preference applies to the signed-in member only.
- Five quick reactions (❤️ 👍 😂 😭 🎉) are available to all chat participants. Admins and
  managers act as moderators in chats they can access; members can delete their
  own messages. Deletion clears the stored text and reactions and leaves a
  tombstone. No reporting, global DM access or additional moderator role.
- Event/DM participants can view readers below each message. Admins can do
  this for Announcements. Cursors are monotonic, account-wide and only advance
  after messages are visible in a focused, foreground conversation. They record
  a read-through position, not an exact per-message read time. Tabs preloading
  never marks conversations read.
- History and people lists use keyset pagination (50 per request), without page
  controls. Message UUIDs make retries idempotent. A failed send retains its text
  and retry ID; only a server acknowledgement clears the composer. Content stays
  in memory during a session, scoped to the signed-in account. Durable offline
  history/outbox, chat push notifications, images, replies, editing, typing
  indicators and full-history search remain later checkpoints.

The Chats tab follows Home and Membership. Conversations are root-stack screens
above the tabs, keeping the underlying header and tab bar mounted for Back.
The conversation composer is outside the horizontal pager's touch handling.
Profiles, member lists and message avatars use the existing profile drawer and
local Gaze avatars/accessories. Event-page and profile shortcuts select Chats.

Validation: `supabase/tests/chats.test.sql` exercises permissions, confirmed vs
pending membership, withdrawal, real vs empty DMs, open-profile opt-in, retry
idempotency, moderation, reactions and announcement read privacy. App tests cover
message reconciliation and three-tab deep-link ordering. Real multi-account chat
interaction should also be exercised on devices; fixture accounts do not have
sign-in credentials. Chat pushes are not part of this checkpoint.

### Chats — checkpoint 2

Migrations 029–033 extend chats without changing event membership rules:

- Admins can initiate a DM with any active member. Managers retain the shared
  event/open-profile/existing-conversation rule. This does not grant admins access
  to unrelated DMs. The member can reply after the admin sends a message.
- Announcements is the same row as other chats, ordered first without a separate
  box, pin glyph or separator. Registration/withdrawal refreshes Chats immediately;
  the organiser remains a participant independently of their registration.
- Event chat is an icon with an unread badge in the bottom event action row,
  before Edit. Scan has its own full-width row beneath these actions, using the
  existing admin/manager/organiser permissions. There is no separate Scan tab.
- The chat list has a search field with the compose icon beside it. Tap the
  conversation title or settings gear, or long-press a chat row, for settings.
  Settings contains search, members and notification muting; only admins can
  list Announcements members (enforced by `chat_members`). Announcements cannot
  be muted, including through the RPC; migration 033 clears older mute settings.
- Swipe inward to reply: right on others' messages, left on your own. The
  message follows the finger with resistance, a threshold haptic and a 140 ms
  return. Pulling back below the threshold cancels. Long-press has visual/haptic
  feedback and opens five quick reactions plus Reply, Edit or Delete as allowed.
  Ordinary message taps no longer open the options menu. `expo-haptics` requires
  a native rebuild. Older reactions remain readable and removable.
- All custom overlay popups share `Popup`: 130 ms opening and 90 ms closing,
  respecting reduced motion. The last open content remains through dismissal,
  so clearing selection does not remove buttons early. Message actions wait
  for dismissal before opening a confirmation or focusing the keyboard.
  Native profile drawers retain their system presentation.
- Receipt summaries contain exactly three public member identities at most and
  the full reader count; tapping the avatars opens the paginated reader list.
  Announcements summaries and reader details are admin-only. Deleted/system
  messages have no summary. `chat_receipts.test.sql` tests privacy and >50 readers.
- Tab highlighting follows the majority-visible page during the drag. A pending
  destination guards against stale animation completions during rapid tab taps;
  `tab-scroll.test.ts` covers that settlement policy.
- Keyboard Controller 1.22.7 (Expo-compatible) replaces the conversation’s JS
  layout animation. The composer uses the navigator’s measured header height and
  removes the home-indicator inset in step with native keyboard progress. It needs
  a native rebuild. Physical-device keyboard feel remains a user acceptance check.
- Replies quote the live source message within the same channel. Deleting a source
  clears its quoted text, including cached quotes on refresh. Authors can edit
  their own messages; optimistic version checks prevent overwriting another edit.
  Edits/reactions/system messages do not send push notifications.
- Chat settings opens full-message search. Search is authorised and
  keyset-paginated; removed/deleted messages
  cannot leak through search or cross-channel replies.
- Sending first persists an account-scoped SQLite outbox entry (localStorage on
  web). Automatic retries run on foreground and every 20 seconds while active;
  they use a stable UUID, a 12-second request timeout and at most five attempts
  before manual retry. Pending/sending/unconfirmed states never claim delivery.
  Membership is rechecked on the server, and an expected sender ID prevents a
  queued message being sent under a different login. New messages queued during
  an in-flight send drain in order. A failed retry can be discarded locally.
- Recent chat lists/history are cached per account. Successful refresh prunes
  inaccessible channel caches; explicit sign-out clears chat caches/outbox. Offline
  caches cannot learn about remote removals until connectivity returns. No claim
  of end-to-end encryption is made. Editing/search/read receipts need a connection.
- New human messages enqueue push jobs through the existing delivery worker.
  Announcements notify active members; event chats notify confirmed participants
  and the organiser; DMs notify the peer. Muted chats, already-read messages,
  deletions and lost event access are rechecked before delivery. Payloads contain
  routing identifiers and “New message”, not message content. Android has a
  separate Chats notification channel. iOS delivery still needs the paid Apple
  Developer setup; Android still needs the previously documented Firebase setup.

`design/chats-populated.html` is a standalone populated preview using local Gaze
avatars and fictional conversations. It does not insert messages into live chats.
Typing indicators and advanced search navigation remain later work.

### Chats — checkpoint 3

Migration 034 adds photo messages, mentions and up to ten pinned messages per
conversation. Pin/unpin is enforced by the database: admins and managers in
conversations they can access, and admins only in Announcements. Being an event
organiser alone does not grant pinning. The latest pin appears above the messages;
the banner and chat settings open the full pinned list. Deleted messages lose
pins immediately. Pinning does not generate a push notification.

Members can choose up to four photos from the system photo picker, optionally
add a caption, and tap a thumbnail to open the full image. The iOS viewer supports
pinch zoom. Photos are re-encoded to JPEG, bounded to 2048 pixels, compressed,
and stripped of EXIF/GPS, IPTC and comment segments; each has a 480-pixel preview.
The full file is limited to 3 MiB and its preview to 512 KiB. The photo picker,
manipulator and filesystem packages require a native rebuild.

Files live in the **private `club-photos` Supabase Storage bucket**, separate from
Postgres, which holds only asset ownership, dimensions, object paths and message
references. A staged asset authorises exactly two immutable object paths. A
message is published atomically only when both objects exist with the expected
sizes and MIME types. Stable photo/message UUIDs make retries safe after lost
acknowledgements. Pending images are stored in the account's document directory
(on web, IndexedDB), not inside the SQLite message JSON; drafts retain those
references. Acknowledgement, discard and sign-out remove the local files.

Storage read policies follow current conversation access. Withdrawing removes
access; deleting a message revokes new photo requests. Signed download URLs last
60 seconds, so a previously issued URL may work until it expires. Downloaded
copies cannot be remotely erased. Received images use memory caching rather
than a persistent offline gallery. Pending local photos remain available offline.
The existing authenticated push worker also removes deleted/orphaned assets and
abandoned uploads older than 24 hours, through the Storage API. It marks assets
before deleting their files, preventing attachment during cleanup, and retries
failed deletions on its next run.

Typing `@` opens a searchable list of current chat members. Selected mentions
link to the member profile and adjust the existing recipient push to “Mentioned
you”; they do not send a duplicate notification or bypass muting. Announcements
still cannot be muted. The server rejects mentions outside the conversation.
Push credential limitations from checkpoint 2 still apply.

The file-processing and asset layer is shared groundwork for the event gallery.
There is no gallery UI or automatic chat-to-gallery promotion in this checkpoint;
a future gallery must use attendance permissions independently of registration-
based chat membership. No Supabase billing tier is changed by this feature.

Validation includes `chat_media.test.sql` for pin roles, private staged uploads,
complete publication, immutable objects, idempotent sends, mentions, withdrawal,
deletions and worker-only cleanup; app tests cover metadata stripping, mention
composition and preserving photo files through failed delivery/restarts. Physical
photo selection, keyboard interaction and multi-account viewing remain device
acceptance checks.

### Chat navigation and notification controls

Migration 035 adds bounded message-context loading and notification modes. Search
and pinned results dismiss back to their conversation, centre and briefly
highlight the chosen message. The server returns 50 nearby rows, with older and
newer pagination; refresh updates that contiguous range rather than merging in a
separate latest page. The down arrow returns to the latest messages. Context
lookup rechecks chat access and does not itself mark messages read.

Mentions are group-only, including `@everyone`. DMs reject mention metadata at
the server and do not display suggestions. The suggestion tray fits the number
of results, capped at 160 points. Group notification settings are All messages,
Mentions only (individual or everyone), and Muted. DMs offer All messages or
Muted. Announcements remain unmutable. Preferences are checked when jobs are
created and again before delivery; removed members, read/deleted messages and
changed preferences cannot bypass the existing delivery checks. `chat_mute`
remains compatible with older clients and maps to All messages/Muted.

The attachment tray has a fixed thumbnail-height viewport instead of inheriting
ScrollView's flex growth. Deleted messages have no long-press or accessibility
message actions. Pin controls share an outlined thumbtack icon. Event Scan is in
the scrollable content, while registration/chat/edit remain in the footer. The
Chats badge sums unread counts; each event icon uses its own channel count, and
read acknowledgement immediately refreshes the shared count state.

`chat_navigation_notifications.test.sql` covers bounded windows, membership,
continuity, unread aggregates, DM mention rejection, everyone and notification
preferences. `chat-window.test.ts` covers range refresh and cancellation;
`chat-attachments.test.mjs` checks the actual tray component against the native
ScrollView flex default that caused the preview to float up.

### Chat lifecycle

Migration 036 adds admin-only event chat lock/unlock, with one system message per
actual state transition. Locked chats remain readable/searchable but reject new
posts, edits, photo staging and reaction changes. Moderation deletion remains
available. Locked and cancelled event chats sit in a collapsed Old chats section;
search includes them automatically. Announcements and DMs cannot be locked.

Event-chat membership remains derived from confirmed registrations and the
organiser assignment. Open registration and approval join immediately; withdrawal,
removal and deleted registrations revoke access and emit a leave message.
Organisers retain access independently of registration. There is no separate
leave-event-chat action. Announcements has no join/leave system messages.

Hide chat on a DM changes only that member's hidden setting. History and actual
read state remain intact. New incoming human messages or explicitly opening the
DM through New message restore it. Edits and reactions do not restore it. Hidden
metadata remains in the authorised `chat_list` result so the provider can suppress
both the row and a stale offline outbox copy; hidden chats do not contribute to
the navbar badge. `chat_lifecycle.test.sql` and `chat-list.test.ts` cover these rules.

Requested live test fixture: **Test event — Creek Loop**, 15 November 2026, 8 km,
event ID `f07a9c7d-2891-489c-ae53-2539cf8e9615`. William has confirmed registration,
organiser assignment, completed attendance and a locked event chat. It is clearly
labelled test data and no push jobs were retained for it. The check-in and checkout
use valid historical signatures so ordinary attendance reconciliation still works.
The fixture uses a non-issuing public key `test-past-f07a9c7d`; both temporary private
keys were discarded, the fixture pass/permit have already expired, and the live
issuer was not changed. Removing the test event cascades its registration, chat,
preparation and attendance records. Retain its verification public key for cached
historical receipts; it has no private signing material available.

### Unread and reply navigation

Migration `202611170037_chat_unread_navigation.sql` adds `chat_unread_window`.
A conversation opens around its first unread human message, even beyond the latest
50 rows. Own, deleted and system messages do not create an unread boundary. Looking
up the window does not acknowledge reads. The New messages divider is captured at
entry and remains fixed while read acknowledgements and background refreshes run.
Explicit search, pin and reply targets take precedence; Jump to latest bypasses the
unread opening. Quote taps resolve the original message, including a deleted
message's tombstone, through the same authorised bounded-window RPC.

During an offline opening, cached history remains available but cannot acknowledge
the unread backlog before the server resolves the opening position. Pagination
connection failures retain loaded rows and allow retry. Access revocation clears
cached conversation content. See `tests/chat-history.test.mjs`,
`tests/chat-conversation.test.mjs`, `tests/chat-delivery.test.mjs` and
`supabase/tests/chat_unread_navigation.test.sql` for fault-injection, component and
real Postgres regression checks. Evidence and the limits of these tests are saved
in `test-results/chat-navigation/README.txt`.

### Event gallery

Gallery sits between Membership and Chats. Albums are tied to published events;
ordinary members need recorded attendance, and admins can moderate all albums.
Registration alone does not grant access. Migration
`202611170038_event_gallery.sql` enforces access on both RPCs and private Storage
objects. Signed image URLs expire after one minute. Removing attendance revokes
new access; copies already saved by a member cannot be recalled.

Original JPEG, PNG, HEIC, HEIF, WebP, GIF and AVIF images are uploaded unchanged,
up to 50 MiB each. Small separate JPEG previews serve grids. Photo selections are staged per account on the device while the upload sheet is
open; closing it discards unfinished selections. Files become visible only
when both original and preview are present and validated. The first completed
upload supplies the default cover, and only admins can choose another cover.
Uploaders and admins can delete photos. The existing push worker also cleans up
deleted objects and unfinished uploads older than 24 hours.

On iOS and Android, Save to Photos imports selected originals directly into the
photo library after permission is granted. Select all saves the whole album.
Transfers run sequentially, validate downloaded size and support retry without
repeating completed saves in the same job. Dismissing the save sheet stops the
remaining transfers. Reliable background/terminated-app transfers are not
implemented; the JavaScript queue and Photos import require an active app. On web, downloads
use an uncompressed ZIP with a 200 MiB batch limit. Native saving has no ZIP step.
The new expo-media-library module requires a rebuilt native app.

Gallery verification covers original bytes, interrupted transfers, permissions,
immutable upload paths, attendance revocation, cover permissions and deletion.
See `test-results/gallery/README.txt` for results and device-testing limits.

Migration `202611180039_gallery_capture_dates.sql` adds capture timestamps. The
native picker reads EXIF dates without changing original bytes. Only the capture
timestamp is copied into database metadata. Album display sorts by capture time,
then publication sequence for ties; missing dates fall back to publication time.
Pagination and automatic covers still use publication order. Capture offsets are
preserved; when EXIF has no offset, the picker device timezone is used. Web picker
assets without EXIF use upload time.

Upcoming events include the entire final calendar day in Australia/Brisbane,
using the end date or start date when no end is set. Regression checks cover
23:59:59.999 on that date and midnight the following day for both event shapes.

### Grouped notifications and gallery reminders

Migrations 040–041 extend the push-only queue; there is still no in-app inbox.

- Chats and event edits collect a burst for 30 seconds and then use a two-minute
  cooldown per recipient/conversation or event. A fixed first deadline prevents
  continuous conversation from postponing delivery indefinitely. Approvals,
  declines, removals, cancellations, event reminders and draft-created alerts keep
  their existing immediate eligibility and audiences.
- Original jobs remain as batch sources. Delivery and retry recheck access, current
  mute/mentions settings, deleted messages and read receipts for every source.
  Summaries retain mention cues without exposing message text or private meetup
  details. Reactions, reads, joins/leaves and lock messages remain silent.
- New published gallery photos notify other attendees, with 15-minute batching
  and at least six hours between album alerts. Scheduled photo alerts move into
  the 10am–8pm Brisbane window. Gallery pushes use normal priority and no sound.
  The queue checks cooldowns at dispatch as well as enqueue time, so a producer
  racing a dispatch cannot evade the interval.
- One contribution reminder becomes eligible at 10am Brisbane on the day after
  the event's final date. A three-day daytime catch-up window accommodates late
  attendance sync. Only actual attendees with active verified accounts qualify.
  Contribution history is retained after photo deletion; contributing before
  dispatch suppresses an already-queued reminder. Cancellation, date changes,
  membership or attendance revocation invalidate stale jobs. A recent album
  reminder replaces a simultaneous new-photo alert for that same recipient.
- Opening an album records its displayed publication boundary and suppresses
  already-viewed photo alerts. Gallery pushes open the album; chat pushes open
  the conversation at the ordinary unread position. Foreground notifications
  for the current destination are suppressed; entering that destination clears
  its notifications from the phone tray. Gallery receipt refreshes visible albums.
- Expo payloads use account-scoped thread IDs, collapse IDs and Android tags.
  iOS groups related alerts; tags replace already-displayed Android alerts.
  Event cancellation uses a distinct collapse key from event changes. Android
  background visual stacking is platform-dependent, so server batching and tag
  replacement do not depend on stacking support.

The new behaviour is covered by grouped_notifications.test.sql, worker payload
and notification-routing tests. Apple APNs and Android Firebase setup still gate
real device delivery; no enabled push installations existed at deployment.
Reference: https://docs.expo.dev/push-notifications/sending-notifications/

Chat Members now has a server-side name search with literal, case-insensitive
matching and keyset pagination. Announcements membership remains admin-only;
event searches cannot disclose pending applicants or unrelated members. The
separate All Members screen and Membership link are removed. Admins use
Announcements → Members. Registration-management access is unchanged.
