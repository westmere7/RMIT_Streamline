# Streamline knowledge base

## 1. Purpose, scope, and evidence

Streamline is the RMIT creative and marketing team's own work-management application. It combines:

- configurable task boards, with automations and board templates;
- stakeholder booking through one portal, and allocation of that booked work to teams;
- deliverable tracking, a live dashboard and a workspace calendar;
- spreadsheets (called trackers in the code), with merges and formulas;
- threaded discussions with mentions and tags, direct messages and notifications;
- workspace administration, including snapshots.

This document is the technical and operational reference for developers, maintainers, administrators, testers and coding agents. It describes the implementation in this repository, how its parts fit together, and which files to read before changing behaviour.

**Snapshot.** This document was rewritten on 26 September 2026.

- **Base:** revision `0649d71`, package `0.49.0`.
- **On top of it:** the changes of that day's audit, released as `0.49.1` and listed in `Test_prompts/audits/2026-09-26-full-e2e/FIX_LOG.md`, and the phone revamp, released as `0.50.0`.
- **Where the audit changed behaviour**, this document describes the new behaviour and says so. Examples: portal booking by department name, requester renaming, ticket search, `column_cleared`.
- **The audit's SQL** (migrations 0079–0081 and policy 0020) is in `supabase/` and applies on the next deploy. It is described here as current.
- **Repository heads:** migration **0081**, policy **0020**, `supabase/sequence.txt` listing all 100 SQL files, IndexedDB **17**.

**Brought up to date on 22 November 2026** (package `0.153.1`, revision `c41c315`). The second changes table below and the sections it points to describe the app as it is now; older paragraphs that the new behaviour replaced were rewritten, the rest stand. Compiled from the commit messages v0.91 → v0.153 and the SQL itself; where this prose and the code disagree, the code wins.

- **Heads then:** migration **0151** (149 files; there is no 0069 or 0141), policy **0039**, `supabase/sequence.txt` listing all 188 SQL files, IndexedDB **21**.
- **The app is live for the team** (since 18 November). Every SQL file in `supabase/` on `main` is applied to production on the next build: draft and prove new SQL on the disposable stack (§19) first.

**Brought up to date again on 27 November 2026** (package `0.170.1`, revision `1eb728c2`). The third changes table below covers v0.154 → v0.170.1, compiled from `src/lib/changelog.ts`, the commit messages and the code; each named file, symbol, route and migration was checked in the repository.

- **Heads then:** migration **0159** (157 files), policy **0040**, `supabase/sequence.txt` listing 197 SQL files, IndexedDB **22**; 1,855 unit tests in 195 files and 329 Playwright tests in 52 files (listed by the runners).

**Brought up to date again on 2 December 2026** (package `0.193.0`, revision `32e9157f`). The fourth changes table below covers v0.170.2 → v0.193.0, compiled from `src/lib/changelog.ts`, the commit messages, the SQL and the code. Where an older paragraph no longer held (the Internal portal page, "Guest portal" as a name, Trackers as the UI word, task links as bare signatures, unlinking keeping both tickets), it was rewritten in place.

- **Heads then:** migration **0165** (163 files; still no 0069 or 0141), policy **0040** (40 files), `supabase/sequence.txt` listing all 203 SQL files, IndexedDB **22** (the calendar's local store is localStorage, not IndexedDB).
- **Counted files:** 41 `page.tsx` and 51 `route.ts` files under `src/app`; 37 repositories in `Repositories`; 214 unit test files under `tests/unit`; 69 Playwright spec files under `tests/e2e`. Test cases were not re-listed by the runners for this update.

**Brought up to date again on 2 December 2026** (package `0.198.2`, revision `a2e145c7`). The fifth changes table below covers v0.193.1 → v0.198.2, compiled from `src/lib/changelog.ts`, the commit messages `2bce3eb2..a2e145c7`, the SQL and the code. It is mostly one feature, the workload gauge (§13b), with the date rule it brought (§11). Where an older paragraph no longer held (capacity from a seat's weekly hours and the Members Hours column, the sidebar's Favourites list and Teams heading, the profile's eight figures, profiles without a gauge), it was rewritten in place.

- **Heads then:** migration **0166** (164 files; still no 0069 or 0141), policy **0040** (40 files), `supabase/sequence.txt` listing all 204 SQL files, IndexedDB **22**.
- **Counted files:** 41 `page.tsx` and 51 `route.ts` files under `src/app` (no new routes; the dashboard route takes two new query parameters); 37 repositories; 221 unit test files under `tests/unit`; 73 Playwright spec files under `tests/e2e`. Test cases were not re-listed by the runners.

**Brought up to date again on 7 December 2026** (package `0.202.0`, revision `81c30ff1`). The sixth changes table below covers v0.198.3 → v0.202.0, compiled from `src/lib/changelog.ts`, the commit messages `a2e145c7..81c30ff1` and the code; there is no new SQL. Where an older paragraph no longer held (asset links only in the row's menu, struck-through done lines, the unsaved Default view's clean board in whatever view was on screen, a public booking recorded as the workspace owner, the profile's second Live marker, the dashboard and workload reads that always read in full), it was rewritten in place.

- **Heads now:** unchanged: migration **0166** (164 files; still no 0069 or 0141), policy **0040** (40 files), `supabase/sequence.txt` listing all 204 SQL files, IndexedDB `rmit-streamline` **22**. A second, separate IndexedDB database, `streamline-snapshots` (version 1), keeps the last dashboard and workload reads (§16).
- **Counted files:** 42 `page.tsx` (the booking preview page is new) and 51 `route.ts` files under `src/app`; 37 repositories; 225 unit test files under `tests/unit`; 73 Playwright spec files under `tests/e2e`. Test cases were not re-listed by the runners.

**Brought up to date again on 10 December 2026** (package `0.214.0`, revision `e6f108c`; a v0.215.0 row added the same day). The seventh changes table below covers v0.202.1 → v0.215.2, compiled from `src/lib/changelog.ts`, the commit messages `81c30ff1..e6f108c` and the code; each named file and symbol was checked in the repository. Rows for v0.202.3, v0.203.0–v0.206.0, v0.207.0, v0.208.0, v0.209.0 and v0.210.0 were added to the sixth table as those versions shipped and stay there. Where an older paragraph no longer held (snapshot files in the row, eight work types at most, `DB_VERSION` 22, the smoke test's built-in account), it was rewritten in place.

- **Heads now:** migration **0168** (166 files; still no 0069 or 0141), policy **0040** (40 files), `supabase/sequence.txt` listing all 206 SQL files, IndexedDB `rmit-streamline` **23** (`bookingSavedServices`, v0.203.0). One new Storage bucket, `snapshots` (private, server only).
- **Counted files:** 42 `page.tsx` and 52 `route.ts` files under `src/app` (`/api/snapshots/move` is new); 38 repositories in `Repositories`; 232 unit test files under `tests/unit`; 74 Playwright spec files under `tests/e2e`. The unit runner passed 2,156 tests on `e6f108c`; Playwright was not re-run for this update.

**Evidence precedence.** When sources disagree, trust them in this order:

1. Executable code and current configuration.
2. Tests. They show intended behaviour and regression coverage; a test existing does not mean it ran.
3. Comments and older prose.

SQL must be read in the order it is applied (`supabase/sequence.txt`), including later policy replacements.

What was executed for this rewrite, and what was only read, is recorded in the audit folder (`COVERAGE.md`).

### Changes since the 13 September snapshot (v0.19 → v0.49)

| Area | What changed |
| --- | --- |
| Tickets | Every task can carry a ticket such as `CP_014`. The number comes from a per-workspace counter; the prefix is set in Settings → Tickets. Uniqueness is enforced in `TicketService`. Tickets replaced the `TA-` booking references (migrations 0050/0051). |
| Automations | Board rules — "when this, then that" — fired by Postgres triggers into a queue and drained server-side by `/api/automations/run`. 21 triggers, 23 actions, 10 recipes, quick runs, a heartbeat and a running indicator (0052–0057). |
| Columns | New types: Dropdown, People, Rich text → Brief, Requester, Date, Time, Date + Time, Countdown, Booking time. Column roles ("Used as"). 10 special columns on every board; deleting one only removes it from view (0075). One of each special type per board. Departments locked to Settings' list (trigger 0074). |
| Task panel | Name first; pop-up mode; three widths (300/520/880); two panes in the wide view; columns as draggable rows with their own menus; hide in panel (0044); task journey. |
| Collaboration | Threaded updates with replies (0062); 16 reactions (0070); inline "Delete?"; reply notifications; profile hover cards. |
| Booking and portal | Requester special column filled by bookings; public bookers found by email or added as pending members; live email check and name fill. Per-link portal settings (0058); booking page scale (0060/0061); the published form is named (0059). Portal task journey; "Portal and Booking" naming. |
| Boards | Saved board templates with chosen parts (0077). Folded groups become one summary row. Item column resize. Board menu regrouped. |
| Administration | Settings regrouped (Workspace / Lists / People / You / Data / Help). Snapshots with download, upload and restore (0071). Danger zone wipe (0076). New-version card with a changelog. Undo offer. Resizable sidebar. |
| Everywhere | Realtime on the remaining workspace tables (0049); "Department" is the only word for who work is for (0063/0065). |
| Phone | Card list with quick sheets and a New item button; grid and Kanban fitted to a phone (v0.24–v0.25). In v0.50: dialogs as bottom sheets, full-screen search, My Work search and filters, Settings as a list, calmer task cards, installable to a home screen, an offline bar. |
| Operations | The migration runner applies `supabase/sequence.txt` order, so an empty database can be built from the repo; `db:seed` works again (audit fixes F-108, F-109). |

### Changes since the 6 October update (v0.91 → v0.153)

| Area | What changed |
| --- | --- |
| Security | The 22 November audit (v0.149–v0.150): anon locked out of five definer functions (0138/0139), join and booking keys behind `workspace_keys()` with column-level SELECT on `workspaces` (0140/0149), share rows for managers only (p0033), activities, notifications, follows and storage tightened (p0032–p0036), ownership and structure guards (0142–0147), teams admin-only (0148), owner-only re-onboard and wipe. §9 |
| Team access | A team decides who can see and who can edit its boards, with a per-board override (0120/0123, p0028–p0030); a team kept to itself is hidden live; Task Allocation has its own seats and the Admin team is admins-only (0125/0126, p0031). §9 |
| Members | Join-link sign-ups wait for approval (0121/0122, switch 0128); admins change emails through the server (0111) and remove someone from one workspace; you change your own password; department chosen at invite. §8, §9 |
| Task Allocation | Built-in intake group "Booked by Form" that takes bookings only (0132/0133/0136); `booked_via` and `allocated_at` on tasks (0134/0135); Re-allocate; Move to board; "Book via form" as its New item. §10, §11 |
| Booking | Steps are Essentials → Brief → Assets → Confirm; the editor has its own page; Auto-allocation rules with a landing group; question kinds switch in place, Acknowledgement, own choices, formatted answers; Download PDF; past bookings on the receipt; publish history (0127/0129); Saved forms published or scheduled for Vietnam-day windows (0151); auto-save; idempotent retries. §12 |
| Portal | Two cards (Portal, Booking form) with separate switches; closed booking page with its own heading and rich text (0130/0131); team filter; member read-only view (0118); `ViewControls` on every visitor page; revision-gated polling (0116/0117). §13c |
| Polling cost | Public dashboard, portal board and shared board/task answer `{ unchanged }` when the workspace revision (0109) has not moved; pg_cron's run log pruned daily (0114, 381 → 53 MB). §13, §13b, §17 |
| Linking | No two linked tasks on one board, even by a move (0143); a change reaches the linked tasks the person may edit and skips the rest with a message; "New task" in the link dialog. §11 |
| Trackers as assets | Asset roles from the column menu, sheet lines edited on the task, Move into sheet, New tracker for this task, fresh sheets set themselves up, non-asset rows (bands, left out), wrong-type checks and the fit prompt, keep assets when a sheet is deleted, the compact mapping grid with "If the cell is empty". §11, §15 |
| Updates | Pinned updates and replies, one overview pin above the description (0150, p0039); checklist ticks by the update's author only (p0038); whole-name mentions. §14 |
| People | Online dots over Realtime Presence, per workspace (p0027 → p0037); the person card almost everywhere; profiles update live; avatar crop. §14 |
| Home | Portal and Booking cards, Favourites, Recently visited (0124), My work, and a sticky Recent activity column. §14 |
| Boards | Task counts in the sidebar and on team pages, live; T-shirt sizes as spans of working time (0110); Assets recap format; Clear archive; board access shown in the header; tabbed board and team settings. §10 |
| Automations | A board move raises `item_created` on arrival and `item_moved` on departure (0137); Create a task never lands in Booked by Form. §13e |
| Phone | Keyboard-aware sheets (`KeyboardInset`); task, group, lane and column menus shared with desktop; Browse with the sidebar's menus. §13d |
| Look | Dim theme removed; RMIT logo on visitor pages; no hover outlines on cards and rows; Tech stack in About; team rows aligned with the menu (v0.153.1). |

### Changes since the 22 November update (v0.153 → v0.170.1)

| Area | What changed |
| --- | --- |
| Brief | The brief as booked is kept and can't be overwritten (0152, v0.154); Edited note and Revert; work types under the service; the brief is edited as it reads, with the service as a heading (v0.165). §12 |
| Form editor | Bold, italic, underline and links in hints, help lines and questions (`FormattingTextBox`, `plainLabel`, v0.155); a running schedule leads the panel (`ScheduledFormCard`); Live badge (v0.162); save over a saved form from the list (v0.170.1). §12 |
| Links and forms | Short keyless links `/<ws>/portal` and `/<ws>/booking`, old links redirect (v0.156); in the app every Book a task opens the pop-up form; booked tasks say Via booking form. §6, §12 |
| Landing groups | `boards.landing_group_id` (0153): every board has one (chosen, else first open group); allocation picks a board only and lands there (v0.156.1). §10 |
| Portals | Internal portal for admins and allocators (v0.157–v0.159); the stakeholders' portal is the Guest portal; both group by team; skeleton loading. §13c |
| Dashboard | Matrix figures open their tasks; tasks open in a new tab (switch); the year day by day under the month chart; T-shirt size split; Aging work and Departments removed; days in the reader's timezone (`localDateOf`). §13b |
| Trackers | Drag-select, fill handle, column/row moves, cell formats (v0.160); 2 s batched saves with the remote copy held; New sheet for a task in an existing tracker (v0.164); tab menus. §15 |
| Saving | Write holds, folded board-cell saves, batched asset/checklist writes, `quickSave`/`lastSave` everywhere, flush on leave (v0.161). §16 |
| Realtime | Catch-up when the feed is up, `workspace_changed_within` probe (0154); saved views and baselines in the publication. The new-tasks dot came and went (0155/0156). §16 |
| Task pop-up | Card layout, one merged feed, wider right column (v0.166); feed options saved with the view, Open tasks in, Sort / Filter as one button (v0.166–v0.167.1). §11 |
| Linked tasks | Missing status/dropdown labels are added on the other board; Updates and replies stay in sync (v0.165). §11 |
| Automations | When / Only if / Then builder with insert chips (v0.167); the cron tick calls the app only when there is work (0157); "the time" condition (v0.170). §13e |
| Send back | A booked task goes back to its requester for what's missing: one-time 14-day link, lock, Sent back chip, journey rounds (0158, p0040, v0.168–v0.170). §12 |
| Intake | Nothing moves back into Booked by Form, in the app and in the database (0159, v0.168.1–v0.169.1). §10 |
| Concurrency | Equal positions sort the same everywhere (`byPosition`); a second send-back is 409; concurrent allocation is 409 `MOVED_MEANWHILE` (v0.169). §11, §12 |
| Task link | Signed read-only link to the task on the receipt (`review.shareTaskLink`, v0.169). §12 |
| Shared task page | Share by link and the task link render one page in the pop-up layout, with a menu that knows where else the task opens (v0.170). §13 |
| Activity | Task, board, asset, column and requester names in activity open where they say (v0.168.1, v0.170); profile figures open their lists. §14 |

### Changes since the 27 November update (v0.170.2 → v0.193.0)

| Area | What changed |
| --- | --- |
| Portal | One Portal at `/<ws>/portal`: guests get the guest view; active non-guest members get **Requests** and, for admins and allocators, **All work** (the old Internal portal, now including Task Allocation's waiting bookings). Members skip the portal password on the server; `/workspace/<ws>/internal-portal` redirects to `?scope=all`; Home has one Portal card; the unused staff comment and asset routes are gone (v0.190.0–v0.190.2). §13c |
| Task links | One share setting per task: a booking whose form gives task links creates the task's `item_shares` row (on, anyone), and the receipt address `/<ws>/booking/t/<id>.<sig>` opens only as that share allows; New link retires the receipt address (0165 with a backfill, v0.189.1–v0.191.0). §12, §13 |
| Spreadsheets | Trackers are called Spreadsheets on screen and at `/workspace/<ws>/spreadsheets`; `/trackers` redirects with its query; code identifiers still say tracker (v0.193.0). Value bar, cell right-click menu, merged cells (`cell-spans.ts`), formulas (`formulas.ts`), Data row / Sheet header / Sheet/asset header, the re-format prompt, Insert copied row, save retries with backoff under contention (v0.183–v0.192). §15 |
| Task overview | Linked spreadsheets under the description (v0.188.0); description takes mentions, with Save and Discard (v0.171.0); PIC lock while the person holds asset lines on the task (v0.190.1). §11 |
| Booked work | Special statuses Waiting allocation, Sent back and Archived drawn over the real status (v0.172.0); Reset booking on Task Allocation (`/api/booking-reset`, v0.173); leaving Booked by Form asks first (v0.171.1); "Allocated to" toast with Open (v0.187.1). §10, §12 |
| Calendar | `/workspace/<ws>/calendar`: the year as a heat map or one week, with a day panel; holidays, leave, key dates, a private iCal feed (0162, v0.175–v0.178); closures on the booking form; working days in date automations. §14 |
| Start day | `START_DATE` special column (0163), dates kept in step with the Timeline (`date-sync.ts`), Start day set on the first move into progress, Production time and Waiting on the dashboard; `calendar_tasks` reads Start day (0164) (v0.177). §10, §13b |
| Updates | `@all`, `@task`, `@board` (v0.171.0); tags to tasks, boards, teams, spreadsheets, sheets, assets and asset blocks, stored by id as `{#kind:id}`; one @ picker for people and tags, in its own layer (v0.179–v0.192). Link cells can point into the app (v0.181.0). §14, §10 |
| Journey and shares | Compact task journey with hover cards (v0.189.0); a task's public link shows its whole history, moves between boards included, and the journey from its menu (v0.188.1). §11, §13 |
| Tickets | Unlinking gives the newer task the next ticket; the older keeps it (v0.173.3–v0.173.5). §11 |
| Speed | Hover prefetch of a task, batched brief and count reads, `values_naming_user` (0160) and `board_item_counts` (0161), one read of view settings per board (v0.174). §16 |
| Look | Right-click menus match the ⋮ menus (v0.182.0); presence is a green outline (v0.192.0); sidebar hairline, Admin drawn like a team, + on the Teams heading; automation icon only for rules that run by themselves; shaded kanban lanes (v0.193.0). §10, §14 |

### Changes since the 2 December update (v0.193.1 → v0.198.2)

| Area | What changed |
| --- | --- |
| Workload gauge | How full a team or a person is over the next working days (10 by default) against the hours they have: a level (Idle, Light, Steady, Busy, Stretched, Overloaded) and a percentage, with every task and person behind it (`src/domain/workload/workload-gauge.ts`, `src/features/workload/*`). A Workload tab on the dashboard (a card per team or per member, fullest first, with a weekly or monthly history line), the gauge on profiles, a small one in hover cards (v0.194.0); figures that agree everywhere (v0.195.0–v0.195.2); a team gauge on team pages (v0.196.0). §13b |
| Counting | Each open rated asset line counts on its own (its hours, its own due date and people), the task's Size only when it has no asset lines at all; work due later is spread from its start (or today) to its due date; overdue counts in full; undated work is listed, not counted; a team's gauge counts work by the people doing it, other teams' people shown as one "elsewhere" line (v0.197.0–v0.198.0). §13b |
| Capacity | From the work hours on each profile (whole span × 5 days; 9 to 5 when none), the same in every workspace, less holidays, closures and leave; work hours required at onboarding and in Edit profile; the Members Hours column and the hours figure in the board's Workload view are gone (v0.196.0). §8, §13b |
| Settings | Settings → Workload: where each level starts for teams and for people, and the window (5, 10, 15 or 20 working days), stored in `workspaces.workload_levels` (0166, readable by members). §7, §13b |
| Focused reads | `/api/workspace-dashboard/<slug>?person=<id>` or `?team=<id>` reads only that person's or team's tasks and their linked copies (`loadPersonDashboardSnapshot`, `loadTeamDashboardSnapshot`), trimmed to what the workload reads (`workloadOnly`, v0.198.2); profile and team cards refresh every minute and show Live (v0.197.0). §6, §13b |
| Date rule | A task's deadline (Due date, else Timeline end) is never earlier than its latest asset: prompts both ways ("Due after its task", "Assets due later"), and a floor in the services for every path that can't ask (`src/domain/board/deadline.ts`, v0.197.0–v0.198.0). §11 |
| Profile | The gauge beside two figures (Overdue tasks, Assets overdue) instead of eight; subtasks left out of its figures; the Live marker above the figures under a small Work heading (v0.193.5, v0.195.1). §14 |
| People | Names hover and link to profiles across the app (`PersonName`, v0.197.0). §14 |
| Reads | Asset reads by item and by board are paged (a read past a thousand lines was cut short, v0.197.0). §16 |
| Uploads | A photo or cover whose WebP upload gets no answer is sent again as JPEG (`uploadWithFallback`, v0.193.3). §11 |
| Sidebar | No Favourites list (Home has them; `SHOW_FAVOURITES`), no Teams heading; Add new sits under the main menu above Admin; thinner online outline (v0.193.4). §10 |

### Changes since the 2 December update (v0.198.3 → v0.202.0)

| Area | What changed |
| --- | --- |
| Docs | The guide's Workload chapter and this document brought to v0.198.2; no app change (v0.198.3). |
| Fewer reads | Signed-in dashboard, team, profile and hover-card reads send the tag of the snapshot they hold (`?rev=`); the server answers `{ unchanged, revision }` without reading when `dashboardTag` (workspace revision plus a hash of team membership, the reader's role and board seats, the focus and the build) matches. The last read is kept in IndexedDB `streamline-snapshots` for 7 days and cleared on sign-out (`src/features/dashboard/snapshot-cache.ts`, v0.199.0). §6, §13b, §16 |
| Workload cards | Hours left against hours available, "55/148 h", negative and red when over (`HoursLeft`, v0.199.1). §13b |
| Asset lines | Hovering a line shows its first two links with Open and Copy (`AssetLinksPeek`); a click anywhere on the line opens it; done lines are faded, not struck through (v0.199.2). §11 |
| Profiles | Awaiting approval: a badge in place of the role and one line in place of the figures; one Live badge, on the workload card (v0.199.3); Deactivated when the seat in this workspace is, not only the account (v0.199.7). §14 |
| Bookings | A booking made without signing in is recorded as the person the form names, the owner only when nobody can be (`actorId = signedIn ?? requesterId ?? inviterId`); the first activity reads "booked" (v0.199.4). §12 |
| Saved views | The unsaved Default view compares with a clean board in Main Table, so switching view shows the Edited dot; Discard returns to Main Table (v0.199.5). §10 |
| People | Adding someone to a team or a board shows a faded "Adding…" row until saved; removing fades with a spinner; failures are reported (`usePendingPeople`, `PendingPersonRow`, v0.199.6). §10 |
| Form for stakeholders | Download PDF of the whole form in the editor (`booking-form-pdf.ts`, sharing `pdf-writer.ts` with the receipt); a preview page `/<ws>/booking/preview` (`?form=draft` for the editor's saved draft) that books nothing; "Which form?" when the editor's form isn't the published one (v0.200.0). Pinned step bar and button row cover their gap (`useStuck`, v0.200.1). §6, §12 |
| Date question | A Date kind in the form editor: one date or a range, with a time when Include a time is on (`BookingDateBlock`, answer `{ kind: "date", start, end }`, `dateAnswerProblem`, `formatDateAnswer`, v0.201.0). §12 |
| Empty space block | Block kind `space` with `size` (BOOKING_SPACE_SIZES: small/medium/large); furniture like separator and text: not a question, never numbered, never saved as a block, skipped by composeBrief; zod reads an unknown size as medium. Form: SpaceBlockView (SPACE_HEIGHT h-2/h-6/h-12); PDF: SPACE_MM 2/5/10; editor: SpaceSizePicker and a dashed box (hatching was uneven at fractional pixel ratios). v0.210.0 |
| Work types in the editor | `useSaveWorkTypes` (work-types-section.tsx) saves the workspace list and syncs every form; Settings and the editor's `WorkTypeToggles` share it. Chips have a right-click menu (offer, rename, colour, delete) and a New work type chip (`WorkTypeNameDialog`); the editor's own draft follows through the `FollowWorkTypes` context (`syncFormWorkTypes`). Full at `MAX_WORK_TYPES` (8 then; 10 since v0.213.0) explains itself. Editor step tabs show 01–04 in monospace (v0.209.0). |
| Done rule | `mapping.done.rule` (`DoneRule`: ticked, words, values, filled); `doneRuleOf` picks the old reading when absent; `isDoneCell` reads, `doneCellValue` writes the mark back (✓, Done, the first word); a dropdown with nothing to write is refused as before. `DoneRulePicker` in tracker-asset-ui (v0.208.0). |
| Tracked marks | `TrackedMark` and `TRACKED` (editor-controls): a chart icon with an instant tip on the parts the Dashboard reads (requester and department, due date and priority, the service's routing, asset lines and asset types); `FixedEntry.tracked` (v0.207.0). §12 |
| Numbering | `bookingQuestionNumbers(template, service)`: one count, "@who", then the Overview layout ("@title", "@timing" when either is asked, "@service", question blocks), then Details (`numberedQuestions(blocks, start)`), then Assets ("@assets-list", "@asset-types", "@assets-link"). Form, editor, form PDF (Assets left unnumbered there) and `composeBrief` (Overview's answers first) read it. `isWebLink` for link answers and the reference link. Editor settings (`editor-settings.ts`, localStorage): fadeOthers + fadeStrength (`data-focus-fade`, `data-fade-strength`, `[data-fade-unit]` in globals.css, only while a text field is focused), confirmDelete (`DeleteGuard` context in brief-builder, follow-ups too), showNumbers. Saved blocks are named by their question (`savedName`, no name field; duplicate appends "(copy)" to the question). Text blocks: one `RichTextEditor`, `textBlockBody` maps old heading/subheading levels to "#"/"##" lines, `textBlockHeadings` feeds the brief (v0.206.0). §12 |
| Editor menus | Right-click menus (`ContextActions`) on blocks (`moveActions`, `requiredAction`, Duplicate, Save as a block, Delete), follow-ups, fixed parts (`FixedEntry.actions`), choice chips, routing rules, saved block rows and stashed rows. `ContextActions` gained `fieldsKeepMenu` (a field focused before the press keeps the browser's menu) and `isolate` (a nested menu opens alone). ConfirmDialog's secondary button now has a visible label (`text-foreground`). Service block on the form is a neutral outline (v0.205.0). §12 |
| Overview blocks | Steps renamed Overview and Details (keys stay `basics`/`brief`). `basics.blocks` (step one's own blocks, answered into `request.answers`, ids never shared with a service's; schema refuses a clash) and `basics.order` (`@title`, `@timing`, `@service` and block ids; read through `basicsLayout`, which mends gaps; normalised away when it says nothing). Wizard `StepBasics` renders Who is asking, then the layout; the service sits in `booking-service-block`. `blockErrors` checks both steps' blocks; the server lets step one's answers through; `composeBrief` appends step one's answers after the service's, unnumbered; the form PDF follows the layout. Editor: `BlocksBuilder` (brief-builder.tsx) takes `FixedEntry` parts among blocks, saved blocks on both steps (`basics-*` / `brief-*` test ids); pointer drags use `pointerWithin` then `closestCenter`; a grip's arrow keys move one place (`arrowMove`), dnd-kit's keyboard sensor is gone. Service cards: no tick, a hover settings icon with the right-click menu (v0.204.0). §12 |
| Services | Right-click menu on step one's cards and step two's picker rows: Rename (dialog), Duplicate, Stash, Delete (asks first) (`serviceActions`, `ContextActions`). Stashed services in `booking_saved_services` (0167, members read, admins write, one per name, stashing a name again replaces it); `BookingService.stashService`, `listSavedServices`, `deleteSavedService`; Stashed beside Add a service adds a copy (`copyServiceWithNewIds`, work types re-synced) or deletes after asking. Duplicate mints new block and rule ids (v0.203.0). §12 |
| Saved blocks | Edit in a pop-up (`SavedBlockEditor` in a dialog, Save and Discard, unsaved edits hold it open, the menu comes back after; v0.202.3) and Duplicate ("<name> (copy)") beside Delete; `BookingService.updateSavedBlock`, `duplicateSavedBlock`; the menu opens upward (v0.202.0). §12 |

### Changes since the 7 December update (v0.202.1 → v0.215.2)

| Area | What changed |
| --- | --- |
| Docs | The guide, this document and the README brought to v0.202 (v0.202.1). |
| Saved blocks menu | 30rem wide (was 20rem), roomier rows, a taller list before it scrolls (v0.202.2). §12 |
| Sheet as a task's assets | Linking a sheet that has rows and no task offers Clear the sheet first (off by default): `TrackerService.linkSheet` takes `clearRows`, saves the sheet down to one blank row through `saveSheetDraft` (refused on a conflict), keeps the columns, then links; a sheet already linked is never cleared (v0.202.4). §15 |
| Booking alerts | The admins' TASK_BOOKED alert is written by `bookingAlert` (`src/services/booking-service.ts`) from what booking did: auto-allocated (rule, matched work types, board and group), no rule matched (where it went), a rule's board gone, routing off, or waiting on Task Allocation; then the due date. The Inbox shows a body over two lines, all of it on hover (v0.202.5). §12, §14 |
| Booking QR | A QR button on the Booking form card in Portal and Booking (`LinkTile`'s `trailing`) opens `LinkQr` (`src/features/portal/link-qr.tsx`): the booking link's code, dark on white, with Download PNG (1024 px); made in the browser with the `qrcode` package; hidden while the form takes no requests (v0.202.6). §12, §13c |
| Question numbers | `NumberBadge` is 16 px with 10 px figures, in the form and its editor (v0.207.1). §12 |
| Kanban cards | Colour kept for what needs attention: neutral tags with a colour dot, quiet `SizePill` and `PriorityPill` (grey below Critical), a grey subitem bar until all are done. Dark themes lift cards (`.kanban-card` in globals.css, a shadow in the lane's shade via `--lane-hex`; `laneDepth` sets Outline and Soft lanes a touch deeper) (v0.207.2). Display's Cards setting reads Height: Short, Medium, Tall (labels only; stored values stay `compact`, `standard`, `detailed`) (v0.207.3). §10 |
| Locked parts | A fixed part of the form editor shows `LockedMark` where a grip would be, with the tip "Fixed in place: this part can't be moved"; the tracked mark uses `ChartNoAxesColumn` (v0.208.1). §12 |
| Person card | Every line of the hover card is a link (email, department on Members, team, local time to the profile); the workload line opens `WorkloadDetailDialog` through `PersonWorkloadDialog` (v0.209.1). Since v0.213.0 the list is drawn by `PersonWorkloadHost` in the app shell, so it closes on a click outside and a person cell's picker stays shut. §13b, §14 |
| Editor zoom | Editor settings has Zoom, 80–120% in steps of 5 (`EDITOR_ZOOM`, `editorZoom`), as CSS zoom on the editor's root only; Ctrl + scroll or a pinch over the form steps it (`useEditorWheelZoom`). On a wide screen the editor's title sits atop the side panel (v0.209.2). §12 |
| Portal grouping | Grouped by status, a portal puts Waiting allocation (`payload.awaiting`) and Sent back (`payload.sentBack`) in groups of their own at the top (`SPECIAL_GROUPS` in `portal-grouping.ts`) (v0.209.3). §13c |
| Editor panel | The side panel drops its subtitle; Saved forms no longer offers Start from the built-in form (v0.210.1). §12 |
| Sidebar quick links | Right-click (or the "…" on hover, v0.212.0) on Home, My Work, Inbox, Dashboard, Calendar, Automations or Portal and Booking opens quick links into the page (`useNavQuickLinks` in `sidebar.tsx`): `?tab=` on My Work and Inbox, `?view=` on Calendar, `?board=` on Automations, plus Open in new tab and Copy link; the pages follow a param asked for while already open (v0.211.0). §6 |
| Form editor tools | Undo and redo a change at a time (`DraftHistory` in `booking-form-editor.tsx`, a burst of typing as one step, 100 deep); Find in the form (`findInForm`, `find-in-form.ts`: every piece of wording, locked parts included, accents ignored; Ctrl+F only while the editor is on screen); right-click a Details question to Copy to or Move to another service; Undo, Redo, Find, Zoom and Editor settings as one toolbar at the foot of the side panel (v0.212.0). §12 |
| Search settings | Behind a sliders icon in the search box, kept in this browser (`search-settings.ts`): open tasks in a pop-up over the page (`TaskPanelHost` in `command-palette.tsx`), start on the board you are on, include archived, keep the last Looking for, show Go to shortcuts (v0.212.0). A loading pop-up shows `ItemPanelSkeleton` in its own frame, with no side-panel flash (v0.213.0). §14 |
| Browser menu | The browser's own right-click menu is off across the app (`NativeContextMenuGuard`) except on fields, links, pictures, video, selected text and anything marked `data-native-menu` (v0.212.0). |
| Workload compare | The Dashboard's Workload tab adds a full-width chart of every team or member on one scale (`WorkloadCompare`, `workload-compare.tsx`): hours of work as a share of hours available, stacked in progress, scheduled and overdue, against the 100% line and the level ranges, up to `compareAxisMax`; hover for figures, sort Fullest, Most hours or A–Z (v0.213.0). Since v0.215.0 it is the tab's only view (the gauge grid and the Gauges / Chart / Both switch are gone): bars take one key by state, amber in progress, sky scheduled, red overdue (`BUCKET_FILL`, as Who is carrying what), the key under the summary, a scale every 50% (`compareTicks`) and each row's level beside it, 46 px rows scrolling past 12; a row opens `WorkloadSubjectDialog` (`workload-panel.tsx`), the gauge card wide with its history and the team's members (or a person's teams), each opening in place with Back. §13b |
| Work types | `MAX_WORK_TYPES` is 10 (was 8; no database limit). The editor's New work type and Rename dialogs list what they touch (v0.213.0). §12 |
| Deployment smoke test | `tests/e2e/deployment-smoke.spec.ts` signs in only as `E2E_EMAIL` / `E2E_PASSWORD` and skips every test without them; no account is kept in the repository (v0.213.1). §19 |
| Snapshots | Files out of the database (0168): `workspace_snapshots.file_path`, `file` nullable, a CHECK that one is set; the private `snapshots` bucket (also made by the server through the Storage API when missing). New, uploaded and safety snapshots go to the bucket, falling back to the row when Storage cannot be reached; `moveSnapshotsToStorage` (`POST /api/snapshots/move`) moves older files, verified, then `VACUUM FULL`; the Snapshots page starts it once per visit. On production the 31 snapshots then held (21.9 MB) moved on 9 December (v0.214.0). §6, §7, §17 |
| Workload tab | Who is carrying what and Per person, per department (`WorkloadSection`) move from the Overview to the Workload tab, under the chart, with `prefs.teamIds` set aside (the tab shows no filter) and the matrix's `MeasureToggle` in its own header (`measureControl`), which says how many people it leaves out; the PDF adds a Current workload page from `WorkloadExportButton` (`workloadCompareBars`, signed in only) and prints two parts of each panel's help (What it shows, What to do); overlays attach to the full-screen element when there is one (`overlayContainer`); the public link, which has no tab, keeps them on its overview (`!links` in `overview.tsx`) (v0.215.0). §13 |
| Team capacity | Someone in more than one team gives each the hours they spend on its work and an equal share of their spare hours; past full, their hours follow their work (`teamWeightsOf`, `weightOf` in `workload-gauge.ts`). Their work on other teams' boards is placed by where their own teams' work is (`TeamWeights.work`, `teamShareOf`), and the history weighs each period on its own. A team now reads about as full as its members, fuller only by work nobody has picked up (v0.215.2). §13b |

### Navigation

1. [Product and terminology](#2-product-and-terminology)
2. [Technology and repository map](#3-technology-and-repository-map)
3. [Architecture and request flow](#4-architecture-and-request-flow)
4. [Configuration and local development](#5-configuration-and-local-development)
5. [Routes and server endpoints](#6-routes-and-server-endpoints)
6. [Domain and persistence](#7-domain-and-persistence)
7. [Authentication and onboarding](#8-authentication-and-onboarding)
8. [Authorization](#9-authorization)
9. [Boards, columns, and views](#10-boards-columns-and-views)
10. [Items, tickets, links, and assets](#11-items-tickets-links-and-assets)
11. [Booking and allocation](#12-booking-and-allocation)
12. [Board and task sharing](#13-board-and-task-sharing)
    - [Workspace dashboard](#13b-workspace-dashboard)
    - [The Portal](#13c-the-portal)
    - [The phone experience](#13d-the-phone-experience)
    - [Automations](#13e-automations)
13. [Personal work and collaboration](#14-personal-work-and-collaboration)
14. [Spreadsheets and Excel interchange](#15-spreadsheets-and-excel-interchange)
15. [State, synchronization, and saving](#16-state-synchronization-and-saving)
16. [Database operations, snapshots and the danger zone](#17-database-operations)
17. [Deployment, build identity and updates](#18-deployment-build-identity-and-updates)
18. [Testing and verification](#19-testing-and-verification)
19. [Troubleshooting](#20-troubleshooting)
20. [Development change guides](#21-development-change-guides)
21. [Documentation discrepancies and implementation limits](#22-documentation-discrepancies-and-implementation-limits)
22. [Source index](#23-source-index)

## 2. Product and terminology

A workspace contains teams, people, boards, spreadsheets and docs. Boards contain groups, columns, items and subitems. Column definitions describe a board's structure; separate item-column value records hold each task's data.

| Term | Meaning in this application |
| --- | --- |
| Workspace | The organisation-level container: membership, roles, booking key, booking form, ticket prefix and counter, output rates. |
| Team | A group of members that organises boards, spreadsheets and docs and can name a board that receives bookings. The built-in Admin team (`system = "ADMIN"`) holds Task Allocation and sits above the other teams in the sidebar, drawn like a team with an Admins tag. |
| Board | A configurable work surface with ownership, visibility, members, groups and typed columns. |
| Group | An ordered section of a board, such as Planning or Completed. |
| Item / task | A task with identity, name, description, position, optional cover and optional ticket. |
| Subitem | An item whose `parentItemId` points at another item. It uses the board's columns. |
| Column | A board's field definition: type, position, width, settings, optional role, and the `hidden`, `hiddenInPanel` and `removed` flags. |
| Special column | One of the system types every board holds exactly once: Status, PIC, Requester, Due date, Start day, Timeline, Priority, Department, Size, Assets recap, Progress and Brief. Task Allocation also has Booking time. |
| Special status | Waiting allocation, Sent back or Archived: drawn in place of a task's status from where the task is, never written to the Status column. |
| Column role | A column's declared job on its board ("Used as"): status, pic, dueDate, timeline, priority, stakeholder, size, assetsRecap, requester, department, requestedTeam, assetType, brief. |
| Status role | What a status label means — done, stuck or progress — separate from its wording. |
| Ticket | A task's quotable code, `PREFIX_NNN` (for example `CP_014`), drawn from the workspace's counter. |
| Linked item | A separate item on another board, joined for selective field synchronisation, shared deliverables and a shared Updates conversation. |
| Asset / deliverable | A structured deliverable line on an item: type, quantity, assignees, due date, completion, spec and two links. |
| Department | Who the work is for. It comes from Settings → Departments, is stored in a STAKEHOLDER column, and is the only word used for it. |
| Requester | Who asked for the work: a person (a REQUESTER column), filled by bookings. |
| Brief | A booking's composed brief: one rich-text document in the Brief column. |
| Booking service | A kind of work on the booking form, with its own brief questions and optional receiving team. |
| Task Allocation | The built-in, admin-only board that receives bookings without a direct destination. |
| Automation | A board rule — trigger, optional conditions, actions — run server-side. A **quick run** is a saved group of actions fired by hand; a **recipe** is a ready-made starting point. |
| Board template | A saved layout (columns, and optionally groups, settings, layout, automations, task names, look) that new boards start from. |
| Snapshot | A gzipped JSON copy of every public table, kept as a file in the private `snapshots` Storage bucket (in the database row before 0168); it can be downloaded, uploaded and restored. |
| Danger zone | Settings' wipe of all board data. It takes a snapshot first. |
| Thread / reply / reaction | An update with one level of replies under it, and emoji reactions on either. |
| Task journey | A task's milestones from booking to archive, timed, in one dialog. |
| Board / task share | A read-only link to a board or one task: public or member-only, optional password and expiry. A booked task's share also answers at its booking receipt's address. |
| Portal | One workspace-wide link, `/<ws>/portal`. Guests see the requests published to them; members also get Requests and, for admins and allocators, All work. Department and date choices filter an already authorised set. |
| Spreadsheet | A workbook of sheets (`trackers` and `tracker_sheets` in the database, `Tracker` in the code). A sheet can hold one task's assets. |
| Tag | A reference in an update to a task, board, team, spreadsheet, sheet, asset or asset block, stored by id and named for each reader by their own access. |
| Calendar | The workspace's dated tasks with holidays, leave and key dates (`/workspace/<ws>/calendar`), distinct from a board's Calendar view. |
| Dashboard | Figures derived from the boards, in tasks, asset units or estimated effort; can be shared publicly. |
| Workload gauge | How full a team or a person is over the next few working days: open work's hours against the hours their people have, as a level (Idle → Overloaded) and a percentage. On the dashboard's Workload tab, team pages, profiles and hover cards. |
| Capacity | The hours a person has: the span of the work hours on their profile, five days a week, less holidays, closures and leave. |
| Invitation | A token-based onboarding link for a pending member. |

### Main user journeys

- **Team member:** sign in, find work (Home, My Work, search), update fields, discuss a task in its thread, track deliverables, read the Inbox.
- **Team manager:** organise boards and groups, assign people, set up automations, review workload and the dashboard, save a board as a template.
- **Admin:** run Task Allocation, the portal and the form editor; manage members, teams, departments, asset types, tickets; take snapshots.
- **Stakeholder:** open the portal or booking link, book in four steps, get a ticket and a task link, follow progress on the portal.
- **Member on the portal:** see Requests as guests do, open tasks in the app's panel, book in-app; admins and allocators see All work.
- **Share-link reader:** open a board, task or dashboard link and pass its gate.

Booking keys, board/task/dashboard share tokens, portal tokens, invitation tokens and the automation runner secret are separate credentials for separate purposes.

## 3. Technology and repository map

### Runtime and packages

Use Node.js **22.x** (the package's `engines`). The package is private, named `rmit-streamline`.

| Responsibility | Implementation |
| --- | --- |
| Application framework | Next.js `16.3.4`, App Router (read `node_modules/next/dist/docs/` before changing Next.js code, as `AGENTS.md` requires) |
| UI runtime | React and React DOM `19.2.8` |
| Language | TypeScript `^5.9.0`, strict, `noUncheckedIndexedAccess`, `noImplicitOverride` |
| Styling | Tailwind CSS 4 with CSS tokens, `tw-animate-css` |
| UI primitives | Radix UI (`radix-ui`), wrappers in `src/components/ui` |
| Icons, toasts, palette | Lucide, Sonner, cmdk |
| Remote-state cache | TanStack Query `^5.102.8` |
| Row virtualisation | TanStack Virtual `^3.14.11` |
| Client UI state | Zustand `^5.0.15` |
| Browser persistence | IndexedDB through `idb` `^8.0.3` |
| Shared backend | Supabase JS `^2.115.0`: Postgres, Auth, Realtime, Storage |
| Server-side SQL | `postgres` `^3.4.9` (migrations, seeds, snapshots, restore, wipe) |
| Rich text | Tiptap `^3.31.3` with mentions and placeholders; a Markdown subset stored as text |
| Word export | `jszip` builds `.docx` files from rich text (`src/lib/rich-text-docx.ts`) |
| Forms | React Hook Form, resolvers, Zod 4 |
| Drag and drop | dnd-kit core, sortable, modifiers, utilities |
| Dates | date-fns 4, react-day-picker 10 |
| Excel | ExcelJS `^4.4.0` |
| Unit/component tests | Vitest 4, happy-dom, Testing Library, fake-indexeddb |
| Browser tests | Playwright `^1.62.1` |
| Scripts | Node ESM scripts and `tsx` for TypeScript ones |

`.npmrc` sets `legacy-peer-deps=true`; Vercel installs with the same flag. `package-lock.json` controls reproducible installs.

### Directory responsibilities

| Path | Responsibility |
| --- | --- |
| `src/app` | App Router pages and layouts, providers, styles, and the 29 HTTP route handlers under `api/`. |
| `src/components/layout` | App shell, sidebar, phone shell, menus (`menu-sheet.tsx` renders menus as sheets on phones), loader. |
| `src/components/shared`, `src/components/ui` | Reusable controls (avatars with hover cards, rich text, labels) and primitives. |
| `src/domain` | Types, value unions, constants and pure helpers: board (with `date-sync.ts`, `pic-guard.ts`), item, ticket, automation, booking, portal, dashboard, template, calendar, comment (group mentions), tracker (`cell-spans.ts`, `formulas.ts`). |
| `src/data/repositories` | The 25 repository contracts shared by providers. |
| `src/data/local` | IndexedDB schema (v17), connection and repositories. |
| `src/data/supabase` | Supabase repositories, row mapping, HTTP transports for server routes. |
| `src/data/memory` | Read-only repositories over a public payload (shares, portal). |
| `src/data/seed` | Deterministic demo data, extras, 2025 history, trackers, top-up logic. |
| `src/services` | Use cases: boards, items, tickets, links, assets, booking, portal, automations (service and engine), templates, search, dashboard, notifications, comments. |
| `src/server` | Service-role server code: booking, requesters, portal, sharing, onboarding, automations runner, snapshots and wipe, HTTP helpers. |
| `src/features` | Screens and hooks by area: boards, items, automations, booking, portal, dashboard, calendar, comments (tags), journey, undo, version, workspace (settings, guide), members, profile, trackers (the Spreadsheets screens), mobile… |
| `src/lib`, `src/stores`, `src/hooks` | Config, routes, permissions, dates, rich text, realtime, query keys, changelog; Zustand stores; `useIsMobile`, clock hooks. |
| `supabase/migrations`, `supabase/policies` | Ordered SQL, applied in the order `supabase/sequence.txt` gives. |
| `supabase/optional` | SQL applied by hand only (the pg_cron automation driver). |
| `scripts` | Migration runner, seeds, top-up, special columns, snapshot rehearsal, ticket dedupe, account tools, e2e runners. |
| `tests/unit`, `tests/e2e` | Vitest suites (214 files at v0.193.0) and Playwright specs (69). |
| `Test_prompts` | Audit prompts and reports. Evidence, not the executable harness. |

Imports beginning with `@/` resolve to `src/`. `tsconfig.json` includes every `.ts`/`.tsx` file, **tests included**, so a type error in a test also fails `next build`.

## 4. Architecture and request flow

```text
App Router page / layout
  -> feature screen, context, hooks, TanStack Query cache
  -> service (use case)                     src/services
  -> repository interface                   src/data/repositories
     -> Local: IndexedDB                    src/data/local
     -> Supabase: PostgREST / Auth / Realtime / Storage  src/data/supabase

Public payloads (board/task shares, portal, dashboard link)
  -> server route (service role) -> projection -> JSON
  -> read-only memory repositories -> the same board views and panels

Automations (Supabase)
  write (any client) -> Postgres trigger -> automation_events (queue)
  pg_cron / GitHub Actions / member nudge -> /api/automations/run -> AutomationEngine -> ordinary services
```

The composition root is `src/features/data/data-context.tsx`. `createServices()` (`src/services/index.ts`) wires the services in dependency order, sharing `NotificationService`, `ItemLinkService` and the automation engine. Booking reuses the normal item, asset, link and ticket services rather than a parallel task system.

### Provider selection

`createRepositories()` chooses local or Supabase persistence. Both expose the same `Repositories` contract. Switching providers selects another store; it copies nothing.

The memory implementation is a read-only adapter for public pages, not a third backend. It returns empty results outside its payload and rejects writes.

### Application providers

`src/app/providers.tsx` composes, in order: the QueryClient, local cross-tab sync, data, auth, tooltips, theme sync and toasts.

Query defaults:

| Setting | Value |
| --- | --- |
| `staleTime` | 30 s |
| `gcTime` | 5 min |
| `retry` | 1 |
| `refetchOnWindowFocus` | on (gated by `staleTime`) |

Feature hooks override these where they need to.

`AppShell` mounts one of two frames, never both:

- **Phone** (below 768 px): `MobileShell`, a top bar plus five destinations.
- **Desktop**: sidebar plus main.

Shared overlays sit above that branch: the command palette, the undo bar, confetti, `VersionWatcher` and `SaveBoardTemplateHost`.

### Boundaries to preserve

- **Services and repositories.** Normal task data goes through services and repositories. Pure mapping and aggregation stay out of components.
- **Permission helpers.** Use the shared helpers in `src/lib/permissions/permissions.ts`.
- **Services check no permissions.** On Supabase, RLS and the server routes are the only gates. On the local provider, only the UI is.
- **Deliberate direct paths:**
  - avatar and cover uploads go straight to Storage;
  - snapshots and wipe use a direct `postgres` connection;
  - some feature reads use `services.repos`.
- **Service role in server code.** `routeRepositoriesThrough()` points the Supabase repositories at the service-role client with a module-level override. It is server-only.

## 5. Configuration and local development

### Configuration behaviour

`src/lib/config.ts` is authoritative:

1. `NEXT_PUBLIC_DATA_PROVIDER` is trimmed and lowercased.
2. Exactly `local` means local.
3. Anything else means Supabase.
4. If the Supabase URL or anon key is missing, it logs a warning and falls back to local.

An unknown provider string therefore follows the Supabase branch. A running app is not proof that it uses the intended backend.

### Environment variables

| Variable | Scope and purpose |
| --- | --- |
| `NEXT_PUBLIC_DATA_PROVIDER` | `local` or `supabase` (default). |
| `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Browser-visible project URL and public key; access is enforced by RLS. |
| `NEXT_PUBLIC_SUPABASE_REGION` | Optional label shown in About. |
| `SUPABASE_DB_URL` | Server/script-only Postgres URI (the session pooler for hosted projects). Used by migrations, seeds, snapshots, restore and wipe. |
| `SUPABASE_SERVICE_ROLE_KEY` | Server-only key for onboarding, booking, requester lookup, portal, shares, the dashboard link, the automation runner and seeds. |
| `AUTOMATION_SECRET` (or `CRON_SECRET`) | The automation runner's secret. The runner checks `AUTOMATION_SECRET` first, so when both are set `CRON_SECRET` is ignored. With neither set, `/api/automations/run` answers 503 to runner calls. |
| `AUTOMATION_TIMEZONE` | The zone scheduled rules read the clock in (default `Australia/Melbourne`). Snapshot names default to `Asia/Ho_Chi_Minh` when it is unset. |
| `SKIP_DB_MIGRATE` | `1` bypasses the migration runner (`predev`/`prebuild`). |
| `NEXT_DIST_DIR` | Build folder override, so a second dev server can run beside another (`dev-preview` uses `.next-preview`). |
| `SEED_PASSWORD`, `ADMIN_PASSWORD`, `SEED_APP_URL`, `ADD_USER_PASSWORD` | Seed/account tooling. |
| `E2E_PROVIDER`, `PW_PROVIDER`, `E2E_BASE_URL`, `E2E_EMAIL`, `E2E_PASSWORD`, `CI` | Test selection and targets. |
| Build identity | `VERCEL_GIT_COMMIT_SHA`, `GITHUB_SHA`, `BUILD_ID`, `VERCEL_ENV` are read; `NEXT_PUBLIC_APP_VERSION`, `NEXT_PUBLIC_BUILD_ID`, `NEXT_PUBLIC_BUILT_AT`, `NEXT_PUBLIC_DEPLOY_ENV` are set by `next.config.ts`. |

Never put privileged values in `NEXT_PUBLIC_*` variables. `.env.local` is gitignored.

**Fallback trap.** Scripts fill every *unset* variable from `.env.local`. If a hosted project's `.env.local` is present, any variable you forget to pass falls back to that project. Run disposable work from a separate checkout (§19).

### Local-only development on Windows

```powershell
npm ci
$env:NEXT_PUBLIC_DATA_PROVIDER = 'local'
$env:SKIP_DB_MIGRATE = '1'
npm run dev
```

The migration skip is explicit because `predev` (and `prebuild`) run the migration runner whenever `SUPABASE_DB_URL` is configured. Choosing the local provider does not disable that.

A second dev server beside your own needs its own build folder. `.claude/launch.json`'s `dev-preview` runs port 3200 with `NEXT_DIST_DIR=.next-preview`, local data and `SKIP_DB_MIGRATE=1`.

### First local session

Opening the local provider seeds IndexedDB when `meta.seededAt` is missing:

- the RMIT workspace, eight teams plus Admin, demo boards and their tasks;
- 2025 history, collaboration records, spreadsheets;
- pending members Anh, Lucas and Mai, with fixed invitation tokens `demo-invite-<key>-2026`.

Sign in from the account tiles (`login-<first name>`). No password is needed locally. Pending and deactivated checks still apply. Local data belongs to one browser profile and origin, so ports 3000, 3100 and 3200 each have their own store.

## 6. Routes and server endpoints

Use `src/lib/routes.ts` for links. Slugs are distinct from ids.

### Page routes

| Route | Purpose |
| --- | --- |
| `/` | Loading screen ("Checking your session…"), then the workspace or `/login`. |
| `/login` | Sign-in. Signed-in visitors see the loader, never the form (v0.45.2). `?next=` follows same-site paths only. |
| `/join/[token]` | Onboarding: preview, password (≥8), profile, photo. |
| `/book/[slug]/[key]`, `/book/[slug]` | Since v0.156: redirect to `/<slug>/booking`. |
| `/portal/[token]`, `/portal/[token]/book` | Since v0.156: move to `/<ws>/portal` (or `/booking`) with their query while the token is current (`LegacyPortalLink`); a replaced token keeps its "replaced" page. |
| `/share/[token]`, `/share/item/[token]` | Read-only board / task share. |
| `/dashboard/[token]` | Public full-screen dashboard. |
| `/workspace/[slug]` | Home. |
| `/workspace/[slug]/boards/[boardSlug]` | Board and view (`?view=`, `?item=`). |
| `/workspace/[slug]/boards/[boardSlug]/archive` | Archived tasks (`?item=`). |
| `/workspace/[slug]/my-work`, `/inbox`, `/messages` (`?to=`) | Personal work, notifications, direct messages. |
| `/workspace/[slug]/dashboard` | The live dashboard. |
| `/workspace/[slug]/automations` | Workspace automations page. |
| `/workspace/[slug]/book` | Portal and Booking (admins); others are redirected to `/book/[slug]`. |
| `/workspace/[slug]/members`, `/people/[userId]`, `/teams/[teamId]` | People and teams. |
| `/workspace/[slug]/spreadsheets`, `/spreadsheets/[trackerId]` (`?sheet=`) | Spreadsheets (`routes.trackers`, `routes.tracker`). `/trackers` and `/trackers/[trackerId]` redirect here keeping their query (`carried-query.ts`), so old links in updates still open. |
| `/workspace/[slug]/calendar` (`?view=year\|week`, `?d=`, `?task=&board=`) | The workspace Calendar (§14). |
| `/workspace/[slug]/docs`, `/docs/[docId]` | Docs. |
| `/workspace/[slug]/settings` (`?section=`, `&guide=`) | Settings and the in-app guide. |
| `/workspace/[slug]/browse`, `/more` | Phone directory and phone "More". |

Portal parameters are `?for` (department id), `?range`, `?group=board|status|stakeholder`, `?view` and `?task`. `routes.board()` omits `view=table`.

### HTTP endpoints

Every handler awaits its promised `params`. `src/server/http.ts` wraps them:

- `HttpError` statuses are kept.
- Zod failures and malformed JSON become 400.
- Anything else is logged and returned as a generic 500.
- JSON carries `Cache-Control: no-store`.

| Endpoint | Methods | Access and behaviour |
| --- | --- | --- |
| `/api/version` | GET | Public. `{version, buildId, builtAt}` of the running server. |
| `/api/changelog?since=` | GET | Public. Entries newer than `since` (or the latest one). |
| `/api/invitations`, `/cancel`, `/regenerate`, `/reinitiate` | POST | Active workspace admin. Add a pending member; cancel; renew; start onboarding again (not for yourself). |
| `/api/join/[token]` | GET, POST | Invitation token. Preview, then complete (password via the Auth Admin API). |
| `/api/book/[slug]` | GET, POST (201) | Booking key, or an active member's session. A wrong key is 403 even with a session; no key and no session is 401; an unknown slug is 404. |
| `/api/book/[slug]/requester` | POST | Same gate. `{email}` → `{name}` for a person the workspace has; exact email match. |
| `/api/share/[token]`, `/api/share/item/[token]` | GET, POST | Share token (+ password). GET reports the gate; POST returns the payload. Member-only links need the caller's bearer. |
| `/api/dashboard/[token]` | GET, POST | Dashboard token (+ password). Trimmed snapshot. |
| `/api/portal/[token]` | GET | Portal gate. |
| `/api/portal/[token]/board`, `/tasks`, `/tasks/[itemId]`, `/tasks/[itemId]/journey`, `/requester` | POST | Portal grant (token, switch, credential version, password). The first four also take the caller's bearer: an active non-guest member of the workspace skips the password (v0.190.0, §13c). |
| `/api/portal/[token]/book` | PUT, POST | PUT reads the form behind the gate (`?form=draft`: the workspace's saved draft instead of the live form, for the preview page, v0.200.0); POST books, idempotent on a submission key. `departmentId` may be null (resolved by name, v0.49.1). No password waiver here: members book through the in-app form. |
| `/api/automations/run` | GET, POST | Runner secret (Bearer or `x-automation-secret`): full tick. Otherwise any valid Supabase session: drain only (≤50 events, no sweep, no schedules, no heartbeat). 503 when no secret is configured and no session is given. |
| `/api/automations/run-now` | POST | Member session with edit rights on the board. Fires a quick run on up to 50 tasks. |
| `/api/snapshots` | GET, POST | Admin/owner. List; take (name ≤120). |
| `/api/snapshots/[id]` | DELETE | Admin/owner. |
| `/api/snapshots/[id]/download` | GET | Admin/owner. `application/gzip` file. |
| `/api/snapshots/[id]/restore` | POST | Admin/owner. `{workspaceId, confirm:"RESTORE"}`. |
| `/api/snapshots/upload` | POST | Admin/owner. Raw body ≤4 MiB, `.json.gz` or `.json`. |
| `/api/snapshots/wipe-boards` | POST | Admin/owner. `{workspaceId, password, resetTickets}`. |

### Added since v0.91

| Route | What it does |
| --- | --- |
| `/workspace/<slug>/book/form` | The booking form editor's own page (`routes.bookFormEditor`); non-admins are sent to the links page |
| `POST /api/allocate` | Allocates as the service role after checking, with the caller's session, that they can edit Task Allocation and see the target board (`src/server/allocation.ts`); 403 when not seated |
| `POST /api/reallocate` | Sends a booked task back to Task Allocation (`ReallocationService`); checks `private.can_edit_board` on both boards as the caller, then runs with the service role (no member may delete activity) |
| `POST /api/people/<id>/email` | Admin changes a person's email: trimmed and lowercased, 409 when taken; Auth first, then the profile, Auth put back if the profile fails |
| `POST /api/people/<id>/remove-seat` | Remove from this workspace (admins). Refused for yourself, an Owner, or someone with no other active seat |
| `POST /api/account/password` | Change your own password: the current one is checked with a throwaway client, the new one set with the service role, other sessions signed out |
| `POST /api/book/[slug]/past` | Past bookings for an email, with the booking key; answers nothing unless the live form's `showPastBookings` is on |
| `DELETE /api/snapshots?confirm=DELETE` | Owners delete every snapshot and its file in Storage, then `VACUUM FULL` (best effort) |
| `POST /api/snapshots/move` | Owners move snapshot files still in the database into Storage, about 20 s per call; the Snapshots page calls it while any are left |

- **Refusals are 409.** A service's `RefusedError` (`src/domain/common/errors.ts`) reaches callers as 409 with its message and `NotFoundError` as 404 (`handleRoute`), not a generic 500 (was F-113).
- **Revision-gated reads.** The public dashboard, the portal board and shared board/task routes admit first (link, password, expiry, sign-in) and then answer `{ unchanged, revision }` when the page's revision is current (§13, §13b, §13c).
- **The portal's booking routes** resolve with a scope (`StakeholderPortalService.resolve(scope)`): "board" needs the portal open, "booking" needs `allow_booking` whatever the portal switch says; a password applies to both.
- **`/api/automations/run`**: a session nudge needs an active seat in some workspace.

### Added since v0.153

At v0.170.1 there are 38 page files and 50 route files under `src/app` (counted). New ones:

| Route | What it does |
| --- | --- |
| `/[workspace]/portal` | The Portal at the workspace's short address (`routes.workspacePortal`, `WorkspacePortalPage` in `src/features/portal/short-links.tsx`). Guests get the guest view, behind the switches, password and settings; members get Requests and All work (`?scope=all`, `routes.portalAllWork`); `?as=guest` shows the guest view to anyone (§13c). |
| `/[workspace]/booking` | The one external booking form (`routes.workspaceBooking`); a signed-in member is still known as the booker. |
| `/[workspace]/booking/preview` | Since v0.200.0: the same form in preview (§12); `?form=draft` shows the editor's saved draft. noindex, no-referrer. |
| `/[workspace]/booking/r/[token]` | The requester's send-back form (`ResubmitScreen`); the 32-character token is the only key. noindex, no-referrer. |
| `/[workspace]/booking/t/[token]` | A booking's task link (`TaskLinkScreen` → `SharedItemScreen`), opened through the task's share since v0.191.0 (§12). |
| `/workspace/[slug]/internal-portal` | Since v0.190.0 a server redirect to `/<ws>/portal?scope=all`, keeping every query parameter except `scope` and `as`. |
| `GET /api/portal-link/[slug]` | The portal token behind a short address (`StakeholderPortalService.tokenForWorkspace`); makes the portal row, off with booking on, on a first visit. Answers anyone with the address. |
| `GET /api/portal/[token]/where` | Where an old portal link lives now (`workspaceForToken`); null for a token no longer current. |
| `POST /api/booking-send-back` | `{itemId, note}`. Bearer session; `requireEditor` checks `canEditBoard` by the app's own rule, then `BookingSendBackService.send` runs with the service role (`src/server/send-back.ts`). |
| `POST /api/booking-send-back/cancel` | `{itemId}`. Same check; recalls the open send-back. |
| `GET`, `POST /api/booking-resubmit/[token]` | No session. GET opens the form, prefill, note and sender; POST `{request, reply?}` resubmits. An unknown token is 404, a used, recalled or expired one 410, a validation failure 400, `NOTHING_CHANGED` 409. |
| `GET /api/booking-link/[token]` | The task behind a receipt's task link, read-only (`portalServices().taskLinks.open`), or `{handover}` to the share's own page when the share is Workspace-only or has a password. Share errors map through `shareErrorStatus`. |
| `GET /api/booking-link/[token]/openings` | Where else that task opens for the caller (`loadTaskLinkOpenings`). |
| `POST /api/share/item/[token]/openings` | The same for a Share by link task, behind the link's password (`loadShareItemOpenings`). |

Workspace addresses can't take the app's own paths (`RESERVED_WORKSPACE_SLUGS`, `workspace-service.ts`).

### Added since v0.170

At v0.193.0 there are 41 page files and 51 route files under `src/app` (counted).

| Route | What it does |
| --- | --- |
| `/workspace/[slug]/calendar` | The Calendar (`CalendarPage`, `src/features/calendar/calendar-page.tsx`). |
| `/workspace/[slug]/spreadsheets`, `/spreadsheets/[trackerId]` | Spreadsheets; they render `TrackersPage` / `TrackerPage`. The `/trackers` pages are now redirects (`OldTrackersRoute`, `OldTrackerRoute`). |
| `POST /api/booking-reset` | `{itemId}`. Bearer session; `requireEditor`, then `resetBookingRequest` (`src/server/send-back.ts`) under `withExclusiveLock("booking-reset:<id>")`: a second reset meanwhile is 409 "Already resetting." (§12). |
| `GET /api/booking-link-for/[itemId]` | A booked task's receipt link for its Share dialog (`staffTaskLink`, `src/server/task-link.ts`). Bearer required (401), then the caller must edit the task. `{link}`, null for a task not booked, a subitem, or a share whose receipt address was retired. |
| `GET /api/calendar/[token]` | A person's private iCalendar feed, `/api/calendar/<token>.ics` (`calendarFeedIcs`, `src/server/calendar-feed.ts`); `cache-control: private, max-age=900`. |

**Added since v0.193.** No new route files (still 41 pages and 51 routes at v0.198.2). `GET /api/workspace-dashboard/[slug]` takes `?person=<id>` or `?team=<id>` (a uuid, else 400): `loadWorkspaceDashboard` (`src/server/workspace-dashboard.ts`) checks the bearer and membership as before, then `loadViewerDashboard(repos, workspaceId, viewer, { person } | { team })` reads only that person's or that team's tasks for the workload gauge (§13b). `HttpDashboardTransport.loadWorkspace(slug, focus)` (`src/data/supabase/dashboard-transport.ts`) adds the parameter.

**Added since v0.198.** One new page file (42 pages, 51 routes at v0.202.0):

- **`/[workspace]/booking/preview`** (`src/app/[workspace]/booking/preview/page.tsx`, v0.200.0) renders `WorkspacePortalPage` with `preview="live"`, or `"draft"` for `?form=draft`: the booking form in preview, always the guest view (members see the form too), nothing sent, kept or looked up (§12). It sits behind the same gate as `/<ws>/booking` (the Booking card's switch and password); there is no further check on `?form=draft`, so **anyone who can open the booking form can read the saved draft** through the preview link or `PUT /api/portal/<token>/book?form=draft`.
- **`GET /api/workspace-dashboard/[slug]?rev=<tag>`** (v0.199.0): the page sends the tag of the snapshot it holds (empty on a first read; at most 200 characters, else 400). `loadWorkspaceDashboard` reads the workspace revision (`readWorkspaceRevision`, 0109) alongside the members, team members, board members and teams, builds `dashboardTag(revision, viewer, focus, teamMembers, boardMembers)` (`<revision>~<16 hex>`: a SHA-256 over `CURRENT_VERSION.buildId`, the reader's id and role, the focus, every team membership with its role, and the reader's own board seats) and answers `{ unchanged: true, revision }` when it equals `rev`, without reading the snapshot; otherwise the snapshot with `revision` set. A request with no `rev` gets the bare snapshot, as before. The response type is `WorkspaceDashboardResponse` (`src/domain/dashboard/dashboard.ts`).

**Removed in v0.190.0:** `POST /api/portal/[token]/comments` and `/assets` (no UI had ever called them), with `HttpPortalTransport.comment`/`setDeliverableDone` and the service's `publicComment`, `publicSetDeliverableDone` and `admitWriter`.

## 7. Domain and persistence

### Principal entities

| Domain | Records |
| --- | --- |
| Identity | Profile (`profiles.id` = `auth.users.id`), session, workspace membership (ACTIVE/INVITED/DEACTIVATED), invitation. |
| Organisation | Workspace (ticket prefix/counter, booking form + draft + published name, output rates, creative team name), team, team membership. |
| Board | Board, membership, favourite, visit (with view settings), group, column (role, hidden, hiddenInPanel, removed), share, template. |
| Task | Item (ticket, cover, `booking_brief`), typed value, link (exclusions, hand-made pairs), asset line, read marker. |
| Collaboration | Comment (parent for replies, shared id), reaction, activity, notification, preferences, direct message. |
| Booking and portal | Published form and draft, named templates, saved blocks; departments (durable ids); the portal link; request provenance; submission claims. |
| Automations | Rule, event (queue), run (log), mark (depth), schedule receipt, heartbeat. |
| Operations | Snapshot (`workspace_snapshots` row; the gzipped JSON file in the `snapshots` bucket at `file_path`, or in `file` for rows not yet moved). |
| Spreadsheet (code: tracker) | Tracker, ordered sheet (columns, rows with formats and merges, frozen count, optional linked task and asset mapping). |
| Calendar | Workspace holiday, leave entry, key date, calendar feed (0162). |

Domain types are camelCase and SQL is snake_case; `src/data/supabase/rows.ts` converts between them. JSON columns keep their application shapes: column settings, typed values, rule JSON, tracker documents.

### Repository contracts

`Repositories` (`src/data/repositories/index.ts`) exposes:

| Area | Repositories |
| --- | --- |
| Identity and organisation | `users`, `workspaces`, `onboarding`, `teams` |
| Boards and tasks | `boards`, `items`, `links`, `itemAssets`, `itemReads` |
| Trackers and collaboration | `trackers`, `comments`, `messages`, `activities`, `notifications`, `notificationPreferences` |
| Lists, portal and booking | `workspaceLists`, `stakeholderPortals`, `bookingTemplates`, `bookingSavedBlocks` |
| Templates and sharing | `boardTemplates`, `boardShares`, `itemShares`, `dashboardShares` |
| Automations and admin | `automations`, `admin` |
| Later additions | the v0.91 and v0.153 lists below, then `calendar` and `tags` (v0.175, v0.179): 37 in all |

The Supabase provider keeps comments, activities, notifications, preferences and admin together in `misc-repositories.ts`. A contract change touches:

- the local and Supabase implementations;
- the memory adapter;
- service composition;
- test fixtures.

### Local database

IndexedDB `rmit-streamline`, **`DB_VERSION` 23** (`src/data/local/database.ts`). Each version added:

| Version | Added |
| --- | --- |
| 2 | Links |
| 3 | Trackers |
| 4 | Messages |
| 5 | Notification preferences |
| 6 | Onboarding and credentials |
| 7 | Read markers |
| 8 | Assets |
| 9 | Booking templates |
| 10 | Board shares |
| 11 | Dashboard shares |
| 12 | Workspace lists |
| 13 | Item shares |
| 14 | Four portal stores |
| 15 | Saved blocks |
| 16 | Automation stores: `automationRules`, `automationEvents`, `automationRuns`, `automationMarks`, `automationScheduleFires`; the heartbeat lives in `meta` |
| 17 | `boardTemplates` |
| 18 | `subscriptions` (follows) |
| 19 | `itemFavourites` |
| 20 | `savedViews` |
| 21 | `docs` |
| 22 | `bookingRequests` (key `itemId`) and `bookingSendBacks` (`byItem`, unique `byToken`): send back (v0.168) |
| 23 | `bookingSavedServices` (`byWorkspace`): stashed services (v0.203.0) |

Tickets, column roles, hidden-in-panel, link pairs and reactions are plain fields on existing stores; reactions and pins live on the comment record. The local demo keeps some things in browser storage rather than IndexedDB: recent visits, booking publications and form schedules. Upgrade callbacks log when another open tab blocks them.

### Supabase database

- **Size.** 45 public tables (43 in a snapshot: the migration ledger and the snapshots themselves stay out).
- **Build order.** Always build from `supabase/sequence.txt` order (§17), never from `0001` alone.
- **Triggers that matter:**

| Trigger | What it enforces |
| --- | --- |
| `enforce_value_same_board` | A value belongs to its item's board. `item_column_values.board_id` is denormalised and indexed (0036). |
| `workspace_keeps_an_owner` (0043) | A deferred constraint: every workspace keeps one active OWNER. With Owners seated everywhere it holds while any Owner exists. |
| `app_owner_guard`, `app_owner_sync`, `workspace_seats_owners`, `workspace_member_owner_guard`, `workspace_keeps_one` (0089) | Owners: who may be one, their seat in every workspace, that nobody else holds OWNER, and that the last Owner and the last workspace stay. |
| `notification_workspace` (0089) | Gives a notification its board's workspace. |
| `enforce_listed_department` (0074) | A STAKEHOLDER value must name an ACTIVE department. Values that don't change pass. Workspaces with no departments are skipped. |
| `automation_capture_*` (0052–0057) | Items, values and comments raise queue rows, but only when an enabled rule on the board listens. |
| `comments_set_updated_at` | Keeps `updated_at` current. |
| `rewrite_ticket_prefix`, `next_ticket_numbers` | SQL functions for the ticket counter and prefix changes. |

- **Snapshot restore** runs with `session_replication_role = replica`, which bypasses all of these triggers.
- **Response handling.** `src/data/supabase/client.ts` normalises PostgREST responses (`unwrap`, `unwrapList`, `unwrapMaybe`, `assertOk`).
  - Long id lists are chunked (`ID_CHUNK = 200`).
  - `unwrapAll()` pages past PostgREST's row limit.
  - Workspace-wide reads query by `workspace_id` or `board_id`. They must never build `or(in…)` URLs over many ids, because Node's fetch rejects headers over ~16 KB.

### Export, import and reset

- **Local mode.** `exportAll()`, `importAll()` and `resetToSeed()` still exist, but only **Reset demo data** has a control (the user menu). The Settings → Storage section that held Export and Import was removed in v0.47.3.
- **Supabase.** The admin repository refuses reset, export and import. Supabase uses Snapshots (§17) instead.
- **Spreadsheet files.** A spreadsheet's `.xlsx` interchange is separate from all of these.

### Added since v0.91

- **Repositories:** `itemVisits` (record, listRecent); `bookingPublications` (with `deleteMany`); booking schedules; `commentPins` (embedded with comments); `workspaces.getJoinApproval`/`setJoinApproval` and `accessTo`; `activities.deleteMany` and `listByActor`; `items.countLive`, `listValuesNamingUser`; `itemAssets.listAssignedTo`, `attachToSheet`, `detachFromSheet`; `links` used by `PortalService.links`. The followers wrapper on activities names its methods one by one: a new activity method must be passed through there.
- **New fields:** `items.booked_via`, `items.allocated_at`; `board_groups.role` ('INTAKE'); `teams.board_visibility`, `board_edit`; `boards.follows_team`, `edit_scope`; `workspaces.size_scale`, `description`, `join_needs_approval`, `booking_form_published_by`; `workspace_members.weekly_hours` (half-hour steps; no longer counted since v0.196.0, capacity comes from profile work hours); `department_portals.booking_closed_message`/`heading`; `TrackerAssetMapping.ignoreRows`, `nameValue`.
- **Form JSON (no migration):** services' `routing` (rules with `match` 'any' or 'exact', `groupId`, an otherwise) and `boardId`; `template.header`; `field.description`; `review.offerPdf`, `pdfLabel`, `showPastBookings`; block kinds `ack`, `allowOwn`, `rich`. A booking carries `formVersion`; `BookingForm.version`.
- **Domain helpers worth knowing:** `form-schedule.ts` (schedules, `liveBookingForm`), `routeBooking`, `intakeGroupOf`, `moveEnds` (reads both ITEM_MOVED shapes), `size-scale.ts`, `teamAccessFor`/`boardAccessOf`, `readDate`/`readQuantity` (`tracker-values.ts`).
- **Reads that must stay narrow.** Profile and My Work read one person's rows in the database (`listValuesNamingUser` by jsonb containment, `listAssignedTo` on the GIN index, `listByActor`), never the whole workspace.

### Added since v0.153

- **Repositories:** 35 in `Repositories` now. New: `bookingRequests` (the booking as last sent, one per task) and `bookingSendBacks` (`openFor`, `getByToken`, `openItemIds`, `claimResubmission`). `items.moveToBoard` takes `onlyFromBoardId`, a conditional claim: the Supabase update adds `.eq("board_id", …)` and throws `MOVED_MEANWHILE` when no row comes back (`src/domain/common/errors.ts`).
- **Tables:** `booking_requests` and `booking_sendbacks` (0158). Counting `create table` minus `drop table` across `supabase/`, migrations make 57 tables in `public`; the runner adds `schema_migrations`.
- **New fields:** `boards.landing_group_id` (0153). Form JSON (no migration): `review.shareTaskLink`.
- **Triggers added:** `private.board_landing_group_guard` (0153: own group, never a built-in board), `private.booking_brief_kept` (0152), and `private.intake_booked_tasks_only` redefined by 0159 (§10).
- **Activity types:** `BOOKING_SENT_BACK`, `BOOKING_RESUBMITTED`, `BOOKING_SEND_BACK_CANCELLED` (0158).

### Added since v0.170

- **Repositories:** 37 now. `calendar` (`CalendarRepository`: holidays, leave, key dates, feeds and `listTasks`; Supabase `calendar-repository.ts`, local `LocalCalendarRepository` in localStorage under `streamline.calendar.*`, memory returns empty lists and refuses writes) and `tags` (`TagRepository`: the lean reads behind the @ picker and tag names; `available` is false on shared and portal pages). `items.countLiveMany(boardIds)` (the `board_item_counts` RPC on Supabase) and `items.listValuesNamingUser` (now the `values_naming_user` RPC). `itemShares` gained `fromBooking`, `receiptLink` and `switchOffReceiptLinks` through `ItemShareService`.
- **Tables:** `workspace_holidays`, `leave_entries`, `calendar_key_dates`, `calendar_feeds` (0162): 61 tables in `public` from migrations, plus `schema_migrations`.
- **New fields:** `item_shares.from_booking`, `receipt_link` (0165). Enum value `START_DATE` (0163). In JSON, no migration: `TrackerRow.spans` (merged cells), formula strings in sheet cells (`=…`, stored with ids, §15), a LINK value's `target` (`{kind, id}`, an in-app link), comment bodies' `{#kind:id}` tags, and `BookingForm.closures` (computed, not stored).
- **Functions:** `values_naming_user(board_ids, user_id)` (0160, SECURITY DEFINER: the jsonb test first, then `private.can_view_item`; 1.4 s → milliseconds on live), `board_item_counts(board_ids)` (0161, SECURITY INVOKER, one read for every sidebar badge), `calendar_tasks(workspace, from, to)` (0162, replaced by 0164; SECURITY INVOKER). All three are revoked from `anon`.

### Added since v0.193

- **New field:** `workspaces.workload_levels` jsonb (0166; null means the defaults; a CHECK that it is an object; `grant select (workload_levels) … to authenticated`, since SELECT on `workspaces` is per column since 0149). Domain `Workspace.workloadLevels` (`WorkloadSettings`: `windowDays`, `team` and `person` bounds), always read through `normaliseWorkloadSettings`. Written by admins through `workspaces.update` from Settings → Workload.
- **Not dropped:** `workspace_members.weekly_hours` (0106) and `weeklyHoursOf` are still read and written by the repository, but nothing counts with them since v0.196.0: capacity is `weeklyWorkHours(user)` (`src/domain/user/user.ts`: `dailyWorkHours` × 5, from `profiles.work_hours_start`/`work_hours_end`, `DEFAULT_WORK_HOURS` 09:00–17:00 when either is missing or the end isn't after the start; `workHoursProblem` refuses an end not after the start).
- **Repository changes:** `items.listValuesNamingUser(boardIds, userId, { direct })`: `direct` reads `item_column_values` by jsonb containment instead of the `values_naming_user` RPC, for the server's service-role read where `can_view_item` has nobody to check (the result is trimmed per viewer afterwards). `itemAssets.listByItems` and `listByBoard` are paged with `.range()` (before, a read past a thousand lines came back short); `listAssignedTo` was already paged.
- **Domain added:** `src/domain/workload/workload-gauge.ts` (gauge, history, settings), `src/domain/board/deadline.ts` (the asset date rule, §11).
- **Tables:** none added (still 61 from migrations).

## 8. Authentication and onboarding

### Local authentication

`LocalAuthProvider` keeps its session in localStorage under `streamline.local-session`.

- It refuses missing and deactivated users, and anyone whose membership is pending.
- A password is checked only if local onboarding stored one.
- Storage events keep tabs in step.

It is a development convenience, not production authentication.

### Supabase authentication

`SupabaseAuthProvider` uses `signInWithPassword`, session retrieval, sign-out and auth-state events. Messages are normalised by `src/lib/auth/auth-messages.ts`. Workspace access additionally depends on membership and RLS.

Deactivation (audit F-001, 9 September) takes the active role away before ownership or explicit seats can grant anything. Policies 0014/0015 enforce this.

### Invitation lifecycle

1. An admin adds a person (Members → Add member). On Supabase, the server verifies the admin's session and creates:
   - an Auth account with no password;
   - an INVITED membership;
   - a 30-day invitation token.
2. The admin passes on the `/join/<token>` link. No email is sent.
3. The join page previews the invitation, sets the password (at least 8 characters) through the Auth Admin API, saves the profile, and activates the membership.

| Invitation state | Meaning |
| --- | --- |
| PENDING | Open and usable. |
| ACCEPTED | Onboarding is complete. |
| EXPIRED | The exact 30-day timestamp has passed. |
| REVOKED | The invitation was cancelled. |
| INVALID | The token is not recognised. |

- **Regenerate** replaces the credential; the old link stops working.
- **Reinitiate** is for someone already onboarded; you cannot reinitiate yourself.
- **Cancel** can remove membership and account state. Read `src/server/onboarding.ts` before treating it as "hide the link".

**Pending members from bookings (v0.48).** A public booking whose email the workspace does not know creates a pending member through the same `inviteMember` path. An admin can later pass that person a join link.

**People lists.**

- Pending and deactivated people stay resolvable for history.
- `activeUsers` feeds pickers, mentions and messages.
- Requester cells and hover cards show pending people too.

### Join approval (v0.115, v0.123)

- The workspace join link (`/invite/<key>`) flags its invitation `needs_approval` while `workspaces.join_needs_approval` is on (default on, admins switch it under the join link; read tolerantly, taken as on when unreadable).
- Finishing such a link sets the seat to **AWAITING_APPROVAL**. Every active admin gets a MEMBER_JOINED inbox item, which opens Members at `?status=AWAITING_APPROVAL`; Approve lets them in, Decline deactivates.
- A waiting person reads nothing in the workspace. The shell and the root page call `my_waiting_workspaces()` and show a waiting screen polling every 15 s, then reload once approved.
- Someone an admin added is let in on finishing, as before. A link issued while approval was off stays good after it is switched on.

### Your own account (v0.96 → v0.100)

- **Password:** Edit profile → Password, on your own profile only (never as an admin or while viewing as someone): 8–72 characters, different, entered twice; `POST /api/account/password`.
- **Email:** no session changes an email, the person's own included (0111); admins use `POST /api/people/<id>/email`.
- **Department at onboarding:** Add member and the join page offer the workspace's departments; only a listed one is accepted, and it never overwrites one already set.
- **Work hours** (v0.196.0) are required at onboarding and in Edit profile (finish after start, `workHoursProblem`), because capacity is worked out from them (§13b). `inviteMember` gives a new profile 09:00–17:00; `completeOnboarding` (`src/server/onboarding.ts`, `completeSchema.workHoursStart`/`workHoursEnd`) takes what the form sends, else what is set, else 9 to 5, so a page from before the field existed still finishes. The 17 live profiles without work hours were given 09:00–17:00 on release.
- **Avatar crop** (`AvatarCropDialog`): a 512 px PNG crop, stored as a 256 px WebP (JPEG where the browser can't encode WebP, 0115).
- **Re-onboard** (Reinitiate onboarding) is for an **active Owner** of the workspace only (v0.150.4), because the link sets the person's password.
- **Booking forms never name staff to visitors** (v0.149.6): `formNameFor()` fills a name only for someone who booked before as a pending member, and names a joined member only for a signed-in member on the in-app form.

## 9. Authorization

### Workspace and team roles

![Members](public/guide/members.webp)

| Kind | Values |
| --- | --- |
| Workspace roles | OWNER, ADMIN, MEMBER, GUEST |
| Membership states | ACTIVE, INVITED, DEACTIVATED |
| Team roles | LEAD, MEMBER |
| Board roles | OWNER, EDITOR, VIEWER |

`buildPermissionContext()` resolves the active role, team ids, explicit board roles and the user.

- **Owners are above every workspace** (v0.57, migration 0089). Who is an Owner lives in `app_owners`, not only in member roles, so no workspace admin can make or unmake one.
  - Every Owner holds an ACTIVE OWNER seat in every workspace. Triggers seat them when a workspace is created or an Owner is made, and turn the seat into MEMBER when they are unmade. Because the seat always means an app Owner, `isOwner(ctx)` is simply `workspaceRole === "OWNER"`.
  - Only Owners create and delete workspaces, make and remove Owners, and use snapshots. The last Owner and the last workspace cannot be removed. Only someone who has finished joining, and is not deactivated, can be made an Owner.
  - The OWNER role is refused to anyone who is not in `app_owners`, and an Owner's seat can't be demoted, deactivated or removed while they are one (trigger `workspace_member_owner_guard`). An admin sees Owners' rows with no actions, and cannot edit an Owner's profile.
- **An Admin runs one workspace**: the one their ADMIN seat is in. Inside it, admins and Owners have the same powers.
- Non-guest active members can create boards and edit spreadsheets. **Teams are workspace admins' since v0.150.1** (0148): creating, renaming and archiving one, choosing its people, and its access settings; deleting one too (`canDeleteTeam`, never the built-in Admin team). Anyone may leave a team.

### Several workspaces

- **Shared:** the people (one account and one profile per person across every workspace) and the departments. Everything else is a workspace's own: teams, boards and everything on them, spreadsheets, asset types, the calendar's holidays, leave and key dates, booking forms, the portal, the dashboard, automations, tickets, messages, notifications and settings.
- **Access is per workspace.** Each person has a seat, with its own role, in each workspace they are given. Deactivating removes one workspace; the account itself is switched off only when no active seat is left, and back on when a seat is given again.
- **The directory.** Anyone active in some workspace can read every profile (`profiles_select`), and `directory_people()` returns who has finished joining somewhere.
- **Members lists the whole pool (v0.63.0).** "Everyone" (the default) shows this workspace's members, then everyone else in `directory_people()` under "Not in {workspace}". An Other workspaces column shows the workspaces each person is in, but only the ones the reader is also in (read from `listMembers` of the reader's own workspaces): an Owner sees all, an admin sees the shared ones. "This workspace" shows members only. Admins give someone from the pool a seat with **Add to {workspace}** (role and teams, `addExistingMember`, no link). People not in this workspace have no profile link, because profiles are read inside a shared workspace. Status, role and team filters apply to members only; search covers both. The export adds them as "Not in this workspace". Hooks: `usePeoplePool` and `useAddToWorkspace`.
- **Adding someone who already has an account** (an ACTIVE or DEACTIVATED seat anywhere) lets them in at once, with no link and no new account (`InviteResult.invitation` is null); a pending seat they have here becomes access. Somebody pending elsewhere gets a pending seat and a link of their own here. A brand-new email still gets the personal link. The self-join link stays new emails only.
- **One password per person.** Finishing any link revokes every other live link that person has, in any workspace, and switches the account back on. Renewing a link is refused for somebody who has joined another workspace (they are added instead). **Reinitiate onboarding** is Owner-only for anyone with a non-pending seat in another workspace.
- **A booking never grants access.** The requester directory (`src/server/requesters.ts`, and its local twin) records a person only when they already have a seat in the booking's workspace. An email belonging to an account without one is left out (name and email stay in the description); only a brand-new email becomes a pending member, who can open nothing.
- **Only an active seat opens a workspace** (the workspace layout); a pending one does not.
- **Profiles are their owners'.** An admin edits a person's details only while that person has not joined anywhere; after that only the person does. Nobody else ever changes an email. An admin still switches an account off and on (`deactivated_at`) when deactivating. Enforced by `private.profile_edit_guard` and `profiles_update_admin` (the admin must also administer every workspace the person is active in), and in `ProfileService.updateProfile` for local mode.
- **Comments.** Deleted by their author, or by an admin or Owner who is a member of that board (its owner, or a seat on it); the admin role alone is not enough (`private.can_delete_comment`, `canDeleteComment`).
- **Removing a person completely** (Members → Remove completely, `POST /api/people/<id>/remove`, `removePerson` in `src/server/snapshots.ts`). An Owner removes anyone but an Owner; an admin only somebody whose every seat is in the admin's workspace. The name is typed back and a whole-database snapshot is taken first. Their history goes: updates (with the replies under them), reactions, activity, messages, notifications, seats, board places, the sign-in account. Their work stays, handed to the remover: tasks, boards, deliverables, spreadsheets, forms, templates, rules, share links, task links. They are taken off every people cell and deliverable (automations held off while that happens).
- **Departments.** One list for every workspace, edited by any admin. A save, rename or removal lands in every workspace: the list, the department registry and every Department cell. In Supabase this goes through `POST /api/departments/<workspaceId>`, because one workspace's admin cannot write another's cells. Usage counts every workspace. A new workspace takes the list as it stands (`WorkspaceListService.adoptShared`).
- **Kept apart:** notifications carry `workspace_id` (set from the board by trigger) and each inbox shows its own, with unread counts for the others in the switcher; an update can mention only people active in the task's workspace; a private share link opens only for members of its own workspace; a direct message, and a notification about a workspace's work, can only go to someone in that workspace.
- **Nothing moves between workspaces** (0089 triggers): a board never changes workspace and its team is its own workspace's; a task moves only between one workspace's boards; an automation rule sits in its board's workspace. Automations run with the service role, so the engine also refuses a `create_item` onto another workspace's board and assigns or notifies only people active in the rule's workspace; saving such a rule is refused too. A board template makes boards only in its own workspace. Team and board seats go only to people with a seat in that workspace.
- **Realtime with several workspaces.** Unfiltered bindings (dashboard, My Work, the link panel, board links) check each row's board or workspace before refetching (`RealtimeBinding.accept`, `useWorkspaceRowChecks`); deletions carry only an id and always pass. The board channel has a one-second floor between reads. "View as" ends when another workspace is opened.
- **Departments** changes that remove or rename take a `before_change` snapshot first (Supabase).
- **The switcher** is the account menu's Workspace submenu, and the phone's More page. Signing in opens the last workspace used (`streamline:last-workspace` in localStorage), otherwise the oldest one.
- **Settings is grouped by scope:** this workspace (headed with its name: Overview with the Portal and Booking menu switch, Tickets, Teams, Asset types, Holidays, Roles, Danger zone, Members), every workspace (Departments, Workspaces, Snapshots), you (Appearance), and help. Every section says whom it reaches ("Everyone in …", "Every workspace", "Only you, in this browser").
- **Owners' tools:** New workspace (name and address), and Settings → Workspaces (rename, delete with the name typed back, the Owners list). Deleting takes a whole-database snapshot first (`DELETE /api/workspaces/<id>`).

### Effective board role: exact precedence

`boardRoleFor()`, mirrored by `private.board_role_for()` (policy 0015):

Rewritten by policies 0028, 0030 and 0031 (v0.114 → v0.118); `boardRoleFor()` and `boardAccessOf()` mirror it:

1. No active workspace role → no access (ownership and seats included).
2. **Task Allocation:** an administrator → EDITOR; anyone else gets their seat (an OWNER seat counts as EDITOR), then the board's **own** visibility and `edit_scope` — never its team's. It is PRIVATE / ADDED (0125), so only people admins add get in. The App development board is members-only, even for admins (p0021).
3. Literal board owner → OWNER.
4. Explicit board membership → its role.
5. Workspace administrator → EDITOR.
6. **Who can see** — the team's settings when the board follows its team (`boards.follows_team`, the default except for private team boards), else the board's own: WORKSPACE (every non-guest), TEAM (the team's members) or PRIVATE (seats only). Guests reach only boards they are added to.
7. **Who can edit** — `teams.board_edit` or the board's `edit_scope`: ADDED (seats only), TEAM (the team's members) or VIEWERS (everyone who can see it). Editing is never wider than seeing.

- **Edit and manage.** `canEditBoard()` needs OWNER or EDITOR. `canManageBoard()` allows OWNER or a workspace administrator; on Task Allocation only administrators manage it and its seats.
- **Delete.** `canDeleteBoard()` needs literal ownership or administration, plus an active role. `BoardService` separately protects system boards.
- **Precedence surprises.** An explicit VIEWER seat beats an inherited EDITOR. Private is the one setting a team's board keeps for itself.

### Feature permissions (UI / service / database)

| Action | Who | Where it is enforced |
| --- | --- | --- |
| Create, edit, delete or toggle automation rules and quick runs | Board OWNER or workspace admin (`canManageBoard`) | UI + RLS 0017 |
| Run a quick run | Board editor (`canEditBoard`) | Server `run-now`. The Run button is shown to viewers, who get a 403 (F-172). |
| Read rules, runs, pending events | Anyone who can view the board | RLS 0017/0018 |
| Save a template | Any member (RLS 0019 allows guests too) | UI + RLS |
| Delete / overwrite a template | Its creator or an admin | UI + RLS 0019 |
| Snapshots, download, upload, restore | Owners (`requireSnapshotOwner`). A snapshot holds, and a restore puts back, every workspace | Server only. Settings → Every workspace, on Supabase |
| Wipe this workspace's boards (Danger zone) | The workspace's Owner (`requireSnapshotAdmin`, v0.150.4; the section is shown to Owners only) | Server only |
| Delete every snapshot | Owners, typing DELETE | Server only |
| Create, rename across, delete workspaces; make Owners | Owners | UI + service + RLS 0089 (`app_owners`, `workspaces_insert/delete`) |
| Change departments | Any workspace admin; applies to every workspace | Server `POST /api/departments/<ws>` |
| Ticket prefix | Workspace admin | UI + RLS (`workspaces_update`) + RPC check |
| Allocate and re-allocate | Admins and the allocators they seat on Task Allocation; target boards the caller can see | `/api/allocate`, `/api/reallocate` (service role after the checks); allocator seats follow the board (0126) |
| Create, rename, archive, delete teams; choose members; team access | Workspace admins (0148; `canManageTeam`, `canCreateTeam`, `canDeleteTeam`) | UI + RLS |
| Pin an update or reply | Anyone who can edit the task | UI + RLS (0150, p0039) |
| Tick a checklist line | The update's author, while they can edit the task | UI + `CommentService.setCheck` + RLS p0038 |
| Read share links (token, password hash) | Board managers; dashboard shares admins only | RLS p0033; `board_share_state()` / `item_share_state()` say whether one exists |
| Read join and booking keys | Admins and the server | `workspace_keys()` (0140); the columns are not granted to sessions (0149) |
| Portal and form editor | Admins | UI + RLS 0013 |
| Comment | Board editors (`comments_insert` = `can_edit_item`) | UI + RLS |
| Edit a comment | Its author, while they can edit its task | UI + RLS: policy 0020 needs edit rights, and migration 0079 freezes `item_id`, `author_id`, `shared_id` and `parent_id` (F-104) |
| Delete a comment | Its author, or an admin or Owner who is a member of that board | UI + RLS (0089 `can_delete_comment`) |
| React | UI: board editors. RLS 0070: anyone who can view the task ("viewers included") | Both |
| Write activity | Editors of the item's board, with the server's clock | RLS p0034 |
| Write a notification | Only as the app writes it: own actor, an editable board, the session's kinds, a recipient who can see the board | RLS p0036 + `NotificationService.deliver`, which drops non-viewers first (`board_viewers()` RPC) |
| Edit spreadsheets | Active non-guests | UI + RLS |
| Add or change holidays and key dates | Workspace admins | UI + RLS (0162, `private.is_workspace_admin`) |
| Add or change leave | The person for their own, admins for anyone (both, and any cover, seated in the workspace) | UI + RLS (0162) |
| Your calendar feed | Only you (`user_id = auth.uid()`); the feed route reads it with the service role | RLS + `/api/calendar/<token>` |
| Reset a booking | Editors of a booked task still on Task Allocation | `/api/booking-reset` (`requireEditor`, then the service role) |
| Take someone off a task's PIC while they hold asset lines on it | Nobody, until their lines move | `ItemService.setValue` (`guardPic`) |
| The portal without its password | Active non-guest members of the workspace | `admitPortal` reads the bearer (`portalViewer`) |

### Team access settings (v0.114 → v0.118)

- **Team:** `board_visibility` (WORKSPACE, TEAM) and `board_edit` (ADDED, TEAM, VIEWERS); **board:** `follows_team` and `edit_scope`. Set in Team settings → Access (admins, saved at once) and Board settings → Access ("Follow <team>'s settings", `AccessPickers`, `AccessGrid`; Task Allocation has no switch). Nobody's access changed when these arrived; a team without `board_edit` is read from the older `members_can_edit`.
- **A team kept to itself is hidden** (`teams_select`) from all but its members, admins and anyone who can open one of its boards (`has_board_in_team`). Its spreadsheets and docs follow `private.can_see_team`; a built-in team's stay with admins.
- **Every access change touches the workspace row** (`teams_visibility_touches_workspace`), because Realtime only delivers rows the reader may read: an update that hides a team would otherwise never reach the people it hides it from.
- **The Admin team is admins-only:** a trigger lets only owners and admins in (invited included) and removes anyone demoted or deactivated. Task Allocation never follows it.
- **"Missing" vs "not yours":** `public.access_to(kind, workspace, ref)` answers ok, `denied` or `missing` (always `missing` outside the workspace); the pages say "You don't have access to this …".
- **The board header** shows the reader's own access as an icon with a tooltip: Owner, Can manage, Can edit, View only (amber).
- **Mirror rule.** A change to RLS is mirrored in `boardRoleFor`, `boardAccessOf`, `teamAccessFor`, the local store and View as.

### The 22 November audit (v0.149 → v0.150)

Every fix was proven on the disposable stack, in rolled-back transactions where possible; live was only read. The rules it left:

- **Revoke from anon explicitly.** Supabase's default grants survive `revoke … from public`; five definer functions were anon-executable until 0138. `automation_sweep` is service-role only; counters move at most 1000 per call.
- **Coalesce helper results before NOT.** `private.is_workspace_admin` (and `can_edit_item`) return NULL for a non-member, so `not is_workspace_admin(…)` never fired (0139).
- **Keys are never read from `workspaces` by a session.** SELECT on `workspaces` is granted column by column without `join_key` and `booking_key` (0149); a new column there needs `grant select (<col>) on public.workspaces to authenticated` in its migration. The app reads keys through `workspace_keys()`; the revoke shipped one deploy after the code that stopped reading them.
- **Fixed for sessions** (0142): `boards.owner_id`, `created_by` on items, assets, rules and saved views, a group's or column's `board_id`, your own `deactivated_at`.
- **Task structure** (0143): a subitem's parent exists, is top-level and is on the same board; promotion into the intake group needs `booked_via`; no session move puts linked tasks on one board or a task onto a built-in board. Follows, baselines and favourites move with a task (0144).
- **Comments** (0145): the server's clock on create, `created_at` fixed, `shared_id` only new or already the same author's.
- **People cells** (0146): someone newly named in a PERSON/PEOPLE cell or on a deliverable must hold a seat (any status) in the task's workspace, or is dropped from the write; people already named stay.
- **Tickets** (0147): `ticket_taken()` answers across boards the caller can't read; `TicketService.setTicket` refuses a hidden holder and `assign` refuses before the counter moves when the caller can't edit. Uniqueness is still app-side, no unique index.
- **Storage** (p0032): the docs bucket follows the doc's team; covers and avatars are not listable.
- **Mentions:** whole names only, longest first, each `@` claimed once; replies and edits mention only active members of the task's workspace, and an edit notifies the newly mentioned.
- **Public dashboard:** boards a plain member can't open are counted with their names blanked ("Private board", "Private task"); timezones no longer travel. Share links leave out archived tasks, cross-board moves, seat changes and removed-column history.

### View as

An administrator can preview a colleague's visibility (`streamline.view-as` in sessionStorage). Displayed permissions change; the signed-in actor and writes do not. It is not a Supabase sign-in as that person.

### RLS and privileged endpoints

Browser operations run as the signed-in user. Service-role routes enforce their own token and role checks, and scope their own output. Keep `permissions.ts` and the SQL helpers aligned, and read the policies in sequence order.

## 10. Boards, columns, and views

### Board lifecycle

`BoardService` covers the board's whole life:

| Operation | Behaviour |
| --- | --- |
| Create | Unique slug. The creator becomes OWNER. Logs `BOARD_CREATED`. Ends with `ensureSpecialColumns`. |
| Update | A blank name is refused. A rename changes the slug and replaces the URL. System boards refuse team and visibility changes. |
| Archive / restore | Archive toasts with an undo. |
| Delete | You must type the board's name. |
| Duplicate | Creates "{name} (copy)". Copies groups, columns (including removed ones), live items and values, remapping dependencies. Does **not** copy rules, asset lines, covers, tickets, the booking brief, roles or hidden-in-panel. |
| Other | Favourites, members, groups, columns. |

**Board menu** (`board-menu.tsx`), top to bottom:

1. Open; Open as Kanban; **View archived items**; Add to / Remove from favourites.
2. Board settings; Automations; Manage members; Share by link…
3. Rename; Colour & icon; Move to team; Duplicate; **Save as template…**; Mute / Resume notifications.
4. Archive / Restore; Delete.

The built-in Admin team and Task Allocation board are recognised by `system`, not by name. `ensureSystemEntities()` repairs them on admin load.

### Column types (29)

Sources:

- `src/domain/board/column.ts`: types, labels, widths, defaults, purpose text;
- `src/domain/item/item.ts`: value shapes;
- `cells/cell-renderer.tsx`: cells;
- `board-filtering.ts`: sort keys.

| Type | Picker label | Stored value | Special | Notes |
| --- | --- | --- | --- | --- |
| TEXT | Text | `{text}` | — | Enter/blur saves, Esc cancels. |
| LONG_TEXT | Long text | `{text}` | — | http(s) links are live. |
| RICH_TEXT | Rich text | `{type:"RICH_TEXT",text}` (Markdown subset) | — | H1/H2, bold, italic, underline, lists, links (`safeHref`), `---`, up to 3 indents. Pop-up with Copy and **Download as Word**. |
| BRIEF | Brief | stored as RICH_TEXT | yes | The booking's brief. Compact (just "Brief") under 160 px. Filled from `items.booking_brief` when added. |
| STATUS | Status | `{labelId}` | yes | Labels with done/stuck/progress roles. Stuck labels striped; the chip is tinted by deliverable progress. |
| DROPDOWN | Dropdown | `{labelId}` | — | Labels without meanings. Kanban lanes and chart dimensions. |
| PERSON | **PIC** | `{userIds}` | yes | The person in charge. Feeds workload, My Work and the person filter. |
| REQUESTER | Requester | `{type:"REQUESTER",userIds}` (one) | yes | Filled by bookings. Pending people shown with a hover card. |
| PEOPLE | People | `{userIds}` | — | People with no bearing on the work. Never in workload or My Work. |
| DATE | **Due date** | `{date}` | yes | The deadline. Overdue (red) only when not done. No Format menu. |
| START_DATE | **Start day** | `{type:"START_DATE",date}` | yes | The day the team begins (0163, v0.177). Kept in step with the Timeline; set to today on the first move into progress; production time counts from it. Never overdue; not carried to the portal. |
| TIMELINE | Timeline | `{start,end}` | yes | Gantt and Timeline placement. |
| NUMBER | Number | `{number}` | — | Shows the unit if set. Zero is a value. There is no UI for unit or decimals. |
| PLAIN_DATE | **Date** | `{date}` | — | A day with no deadline meaning. Format: short "Sep 16", medium "16 Sep 2026", numeric "16/09/2026", iso. |
| TIME | Time | `{time:"HH:MM"}` | — | 24h "19:06" or 12h "7:06 PM". |
| DATETIME | Date + Time | `{at:ISO}` | — | Compact "Sep 16, 19:06". Picking a day keeps the time (default 09:00). Shown in the viewer's zone. |
| COUNTDOWN | Countdown | `{at:ISO, from?:ISO}` | — | Time left to a moment, redrawn every 15 s. Typed as `45m`, `3d 4h`, `2mo`, `in 45m` (v0.49.1); "m" is minutes, "mo" months. Quick picks 15m/1h/1d/1w/1mo. A small ring shows the share of time left since `from` (when it was set; the task's creation for values without it): green, amber in the warning window, red once over (v0.58.0). Format: style, units, what it says when time is up, when it turns amber, and Show (ring and time, time only, ring only; ring only puts the time in the tooltip). |
| PRIORITY | Priority | `{labelId}` | yes | Four fixed steps (critical/high/medium/low) on every board. |
| CHECKBOX | Checkbox | `{checked}` | — | Unchecked counts as empty. |
| LINK | Link | `{url,text,target?}` | — | Web link or, since v0.181.0, In the app: `target` `{kind,id}` names a task, board, team, spreadsheet, sheet, asset or asset block (`url` blank), picked with `TagTargetPicker` and drawn as a `TagChip` under the reader's access. The icon opens only http(s)/mailto, with a bare domain read as https. Clicking the cell edits it. |
| TAGS | Tags | `{tags}` (names) | — | Palette on the column; a rename remaps values. |
| STAKEHOLDER | **Department** | `{group}` | yes | Only listed ACTIVE departments (UI; trigger 0074 on Supabase). |
| SIZE | Size | `{size}` XS–XL | yes | T-shirt sizing. |
| ASSETS_RECAP | Assets recap | cached recap | yes | Read-only. Computed from live lines, shared ones included. Click opens Assets. |
| BOOKED_AT | **Booking time** | nothing stored; reads `item.createdAt` | system (Task Allocation only) | Never editable. `addColumn` refuses it elsewhere; Duplicate and templates can still carry it (F-134). |
| DEPENDENCY | Dependency | `{itemIds}` | — | Same-board, top-level tasks. "Blocked" while any is not done. Never synced. |

PROGRESS (a special column: assets done), LAST_UPDATED and BUTTON are described under their own headings below and in §11.

`emptyValueFor()` and `isEmptyValue()` define emptiness. An in-app LINK is empty only when it has neither a URL nor a target. Zero is a value; an unchecked box is empty. Check with these helpers, not with truthiness.

### Special columns

- **`SYSTEM_COLUMN_TYPES`** — STATUS, PERSON, REQUESTER, DATE, START_DATE, TIMELINE, PRIORITY, STAKEHOLDER, SIZE, ASSETS_RECAP, PROGRESS, BRIEF, BOOKED_AT.
  - **`SPECIAL_BOARD_COLUMN_TYPES`** is the same list minus BOOKED_AT.
  - **`ONE_PER_BOARD_COLUMN_TYPES`** is all of them.
- **Every board holds one of each.**
  - `BoardService.ensureSpecialColumns` adds missing ones to new boards. It names each after its type label, or "{Label} (special)" if that name is taken.
  - `npm run db:special-columns [-- --dry]` backfills existing boards.
  - It is not called by `duplicateBoard` or for Task Allocation's creation.
- **Deleting a special column only removes it from the board.**
  - It sets `board_columns.removed` (0075) and asks "Remove “X” from the board? Nothing is lost. Add it back any time and its values return."
  - Re-adding the type restores the same column id and its values. The optimistic update appends it, then it jumps back to its old place (F-144).
  - Plain columns are deleted with their values after a confirmation. Board settings → Columns deletes them *without* one (F-133).
- **Removed columns are hidden** from the board model, views, filters, sort, the task panel, the Hide menu, board settings, automation pickers, board and task shares, and templates saved without the layout part.
- **Removed columns are still read** by the dashboard, the portal, My Work (removed PIC columns), booking and allocation mapping, link sync, and the default status on create.
- **The column type picker** has two groups:
  - "This board's own, as many as you like" (green-free);
  - "One each, read by the dashboard and portal" (green icons).
  - A type the board already has shows "Already added. Click to move “{name}” here."; a removed one shows "Removed from this board. Click to put it back."
- **Only roles are unique in the database.** Special types are unique per board by convention. Two tabs adding the same type at once can duplicate it (F-145).

### Column roles

`board_columns.role` (0048) gives 13 known roles, one holder per role per board (unique index). `setColumnRole` releases the previous holder first.

`resolveColumnRoles()` is the only way to find a board's status, due date, requester and so on:

1. an explicit role;
2. otherwise the first column of the implied type;
3. otherwise a hinted type whose name matches (requester: "requester, requested by, stakeholder, client, booked by"; department: "department, school, faculty…").

"Used as" lives only in the column header's chevron menu. "Nothing in particular" can't clear a role the type implies, because the guess picks it again (F-138).

### Formats and layout

- **Format menu.** In the header and right-click menus: Date (PLAIN_DATE, DATETIME, BOOKED_AT), Time (TIME, DATETIME, BOOKED_AT), Countdown (style, units, ending, amber, show). It applies to the whole column.
- **Column widths.** Drag 80–600 px, saved on release.
- **Item column.** Drag 320–800 px; double-click resets. Stored per browser per board in `streamline.ui.itemColumnWidths`. Not resizable on the phone grid.
- **Hidden columns.**
  - `hidden` works board-wide (header menu, toolbar Hide, "+" menu → Hidden columns).
  - `hiddenInPanel` (0044) is independent. It is set from a panel row's menu: On the board / On this panel / Both. The panel menu offers restore items.
  - The Ticket slot (92 px) is a per-person view setting (`toggle-ticket-column`).
- **Name cell.**
  - The name uses the whole cell at rest; row actions take room only on hover or focus.
  - A clipped name fades rather than ending in "…", and shows its full text in a tooltip.
  - Renaming spans the cell, and nothing drags while you rename (items, columns, groups).
  - Done tasks are muted, not struck through.
- **Folded group.** One summary row (`group-summary`):
  - label bars for Status/Dropdown/Priority;
  - avatars for people columns;
  - a date span and "N late" for Due date; a span for Timeline;
  - the sum for Number; ticked x/y for Checkbox; the top tags; sizes; departments;
  - "filled" for text types.
  - Date/time types, Countdown, Assets recap, Booking time and Dependency get blank summaries.
  - An editor's fold is stored for everyone; a reader's lasts the visit.
- **Alignment.** Long text, rich text, Brief and Dependency are left-aligned; everything else is centred.

### Board templates (v0.47)

- **Storage:** `board_templates` (0077), unique on (workspace, lower(trim(name))). Policy 0019: members read and insert as themselves; the creator or an admin updates or deletes. The local store is `boardTemplates` (v17), with no name uniqueness.
- **Spec** (`src/domain/board/board-template.ts`, version 1):
  - Columns, with name, type and role, always travel.
  - Optional `TEMPLATE_PARTS`: groups, columnSettings, layout (widths, hidden, hiddenInPanel, removed), automations, tasks (names and subitems only — never values or tickets), look (colour, icon, description).
  - `normaliseTemplateParts` drops automations unless groups and columnSettings are both chosen.
  - Groups and columns keep their source ids as `key`; `remapTemplateIds` rewrites every UUID in the rules through the new board's id map.
- **`BoardTemplateService.createBoard`** runs in this order:
  1. groups (or one "Group 1") and columns;
  2. special columns;
  3. **tasks**;
  4. **automations** — last since v0.49.1, so a template's own tasks do not wake its creation rules.

  Rules arrive enabled, as saved, and are not re-validated.
- **Names:** trimmed, required, ≤80 characters. A case-insensitive match saves over the existing template.
- **UI:**
  - One `SaveBoardTemplateHost` lives in the app shell, opened with `useSaveTemplateDialog.show(boardId)` from the board menu or from Create board ("Save a board as a template…").
  - Create board's template dropdown: "Built in" (Blank only) and "Saved". A delete button appears for the creator or an admin.
  - Picking a saved template also picks its colour and icon.

### Last updated and Button columns (v0.77)

- **Neither stores a value.** Both enum values come from 0101.
- **LAST_UPDATED:** `useLastUpdatedValues` asks `activities.listLastByBoard` (the RPC `board_last_activity`, security invoker, one row a task) for the activity events the column counts (`LAST_UPDATED_SOURCE_EVENTS`).
  - It merges the answers into the snapshot's values on the board page, so sorting, filters and the panel read them like stored values. A task with nothing counted falls back on its own creation when "created" counts.
  - Refreshed when the board mutations settle and when assets or updates change.
  - `withFollowers` in subscription-service forwards activity methods one by one, so a new repository method must be added there too.
- **BUTTON:** settings (`src/domain/board/button.ts`) hold the label, colour, style, ask-first and up to 6 steps.
  - `useButtonPress` runs the steps in order as the person pressing, through the board's own mutations and the assets and comments services. A step that can't apply is skipped and named in the toast.
  - The cell is empty for readers. `ButtonSettingsHost` lives on the board page and opens from the column's menu, or by itself when the column is added.
- **Kept out of** automation column pickers, link syncing (`UNSYNCED_COLUMN_TYPES`) and portal columns (`NOT_CARRIED`).

### Saved views (v0.74)

- **Storage:** `board_saved_views` (0099): board, name (≤60), `shared`, `config` jsonb, `created_by` (cascades with the profile; `removePerson` hands shared ones over first). Policy 0023: anyone who can see the board reads the shared views and their own and saves private ones; shared ones need `can_edit_board` to create, change, delete or keep shared. The local store is `savedViews` (v20).
- **Config** (`src/domain/board/saved-view.ts`): view kind, search, filters, sort, `hiddenColumnIds`, and each view kind's settings as `useViewSettings` stores them. Read back through `normaliseViewConfig`; `sameViewConfig` compares id lists as sets and settings over the defaults each view registers.
- **Open view:** `useSavedViewStore` holds its working settings and hidden columns. While one is open, `useViewSettingsFor` reads and writes it instead of the person's own, the board page lays its hidden columns over the snapshot, and `updateColumn({ hidden })` goes to the view rather than the board. Search, filters and sort stay in the board UI store. `?sv=<id>` and a per-person, per-board browser copy reopen it.
- **Default view (v0.75):** `is_default` (0100), one per board, always shared, so only board editors save it. The board opens on it when no other view is asked for or remembered, and it stays out of the URL. The app never renames, unshares or deletes it. Until it is saved, Default view is the person's own settings on a clean board in Main Table (`cleanBoard` in `src/features/boards/saved-views/saved-views.ts` has `view: "table"` since v0.199.5), and "Edited" means a search, filter or sort is set, or another view is on screen.
- **UI:** `SavedViewsMenu` at the head of the toolbar's right-hand group (first chip after the view on a phone). Edited shows a dot and a Save button for whoever may save.
- **Toolbar room (v0.75):** `useToolbarDensity` measures the bar. When it overflows, Person and Tags fold into the Filter panel (`PersonChoices`, `TagChoices`); if it still overflows, the buttons drop their words. It steps back up once the bar is as wide as it needed, and starts again from the top when what the bar holds changes.

### Task Allocation

The admin-only intake board:

- Red, inbox icon, TEAM visibility in the Admin team.
- Groups: Incoming, Allocated, Closed.
- Columns (`taskAllocationColumns`): Requester (REQUESTER), Email, Department (STAKEHOLDER), Service and Asset type (TAGS), Brief (BRIEF), Assets & specs, Status, Priority, Due Date, Reference (LINK), Assets recap, **Booking time** (BOOKED_AT), PIC, Timeline, Size.

v0.47.4 dropped Requester department, Requested team and Allocated to. The top-up (`workspace-service.ts`) restores only special types, and doesn't delete old columns on existing boards.

### Six views

<img src="public/guide/board-table.webp" width="420" alt="Main table"> <img src="public/guide/board-kanban.webp" width="420" alt="Kanban">

<img src="public/guide/board-timeline.webp" width="420" alt="Timeline"> <img src="public/guide/board-workload.webp" width="420" alt="Workload">

| View | Main use | Reads |
| --- | --- | --- |
| Main Table | Grouped rows, subitems, typed editing, bulk actions | Every visible column |
| Kanban | Lanes and cards | Lanes by Status, Priority, PIC (first PIC column), Group or any Dropdown. Person lanes include pending and deactivated owners (v0.49.1). Since v0.193.0 lanes are lightly shaded and cards have a clear border and a soft shadow (`kanban-view.tsx`). |
| Timeline | Spans on a date axis | Timeline role, else Due date |
| Calendar | Month/week | Timeline, else Due date |
| Gantt | Hierarchy, dependencies, milestones | Timeline / Due date, Dependency |
| Workload | Per person per week | PIC only. By hours, a person's available hours are `weeklyWorkHours` from their profile's work hours since v0.196.0 (was the seat's `weekly_hours`); the "h/wk" figure and "Hours a week" detail are gone. |

The Chart view was removed in v0.76.0; a remembered, linked or portal default of "chart" opens the table.

**View choice** is resolved in this order:

1. `?view=`;
2. localStorage `streamline.board-view` (`{user}:{board}`);
3. the board visit.

**Per-view settings** live in `streamline.view-settings` (`{user}:{board}:{view}`) and sync to the server after 600 ms.

Search, filter, sort and Hide sit on the table toolbar, but filters apply to every view.

### Filtering and sorting

- **Board UI state** (Zustand, transient): search, person/status/priority/group/tag/date filters, sort, selection, expanded items, Kanban lane.
- **How filters combine.** Filter dimensions AND together. Person and tag filters match any of the chosen values.
- **What they read.**
  - The person filter reads PIC columns only.
  - Status and priority come from the resolved role columns.
  - Date buckets use `primaryDueDate`: the Due-date role, falling back to the Timeline end.
  - "This week" includes today.
- **Search** (`matchesSearch`) matches name and ticket. The board's box does not fold accents; the palette does (F-129).
- **Sorting** uses typed keys:
  - labels by the board's label order; people by display name;
  - rich text by its plain text; date/time types by epoch; SIZE XS→XL; recap by quantity; dependency by count; Booking time by `createdAt`;
  - empty cells last from the header. The toolbar's descending Priority/Status sort puts them first (F-131).

### Large tables and the archive

- `GroupRows` virtualises groups with more than 25 rows and renders them in full while you drag.
- The archive has its own route, not an eighth view.
  - `loadArchivePage()` pages 10/25/50 (default 50), newest-archived first or by name, with an exact filtered count.
  - Group, person, status, priority and tag filters run over the whole archive.
  - Search is a plain substring on name and ticket, so "cp14" does not find CP_014 here (F-129).
  - Editors can restore or delete permanently.
- **Linked items.** Archiving selected linked items offers `cascade` (archive direct counterparts too) or `break` (unlink first). The panel's "Archive task" skips that question (F-149).

### Task Allocation's intake group (v0.139 → v0.169.1)

- **Booked by Form** is the group with `board_groups.role = 'INTAKE'` (0132; one per board, Task Allocation only, set on its "New" group or first group). It can be renamed, not deleted (trigger and service), except when the whole board or workspace goes. It stays first and has no drag handle (`pinIntakeFirst`), and is drawn framed with a `?` popover.
- **New bookings only** (v0.168.1, 0159). `createItem`/`duplicateItem` refuse hand-made tasks there and 0133 refuses them from a session. Nothing moves into it, booked or not: `moveTargetsFor` returns `addableGroups` (which leave the intake group out) for Move to group, the phone and the bulk bar; the table opens no drop slot there and kanban drops nothing into it; `ItemService` throws `INTAKE_MOVE_MESSAGE` ("Booked by Form takes new bookings only. Nothing moves back into it."). Automations' Create a task never lands there.
- **The database holds the rule too** (0159, v0.169.1). `private.intake_booked_tasks_only()` refuses, from an `authenticated` or `anon` session, a change of `group_id` into an INTAKE group and a subitem promoted to a task there. Reordering inside the group, moving out, a booking's insert and the server's own writes pass. 0136's earlier rule let booked tasks back in; 0159 replaced it.
- **Book via form.** Task Allocation's New item opens the booking wizard in a dialog, signed in as the member, while the workspace takes bookings (`usePortalOverview`); otherwise it is plain New item.
- **Leaving asks first** (v0.171.1). `askLeaveIntake({kind: "allocate" | "move", count, to})` (`src/features/booking/leave-intake-confirm.tsx`, a zustand store answered by one `LeaveIntakeConfirm` mounted in `MemberProviders`) asks before a drag, Move to group, the selection bar or any allocation takes a task out of Booked by Form, saying it can't come back. A newer question answers the old one false. There is no Undo after such a move (0159 would refuse it).
- **Re-allocate** sends a booked task (`booked_via` set) back (§11). The dashboard counts the intake group's requests as Incoming.

### Counts, sizes and other board additions

- **Task counts** (v0.103): `BoardItemCount` (a head-only `items.countLive`) beside boards in the sidebar, team pages and phone Browse; `TeamItemCount` sums them in the team's colour. Switches in Settings → Appearance → Board lists (`showBoardCounts`, `showTeamCounts`; off means no request). Counts follow the `board-counts:<workspace>` channel (activity inserts of created/moved/archived/restored/deleted, at most one recount per 2 s) and refresh in the same tab after Allocate, Move to board, Re-allocate and an in-app booking.
- **T-shirt sizes** (v0.95, 0110 `workspaces.size_scale`): each size is a span of working time (week = 5 × 8 h, month = 21 working days), a scope and examples; Settings → Sizes (admins). The picker shows the assets' hours at the output rates and the fitting size; Follow assets (`auto: true`) is applied client-side by `SizeAutoAdjust` wherever an editor has the board open.
- **Assets recap format** (v0.142): tickable parts — asset count, quantity, PIC, effort hours, next due/overdue, done (3/5); settings kind `assetsRecap`.
- **Clear archive** (v0.141.3, editors): `ItemService.clearArchive` deletes every archived task on the board with what hangs off it, whatever the page filter, logging `ITEM_DELETED`. The Delete group dialog counts the archived tasks its cascade takes too.
- **Board and team settings** are tabbed dialogs (`SettingsDialogFrame`). Board: General, Access, Members, Share, Columns, Assets, Permissions, Archive, Danger Zone. Team: General, Access, Members, Bookings (a built-in team shows General and Members). Both read the live object (`ws.teamById`), not a stale copy.
- **Adding and removing people shows progress** (v0.199.6). A team's members (team page and Edit team, `team-members-editor.tsx`) and a board's Members tab (`board-settings-dialog.tsx`) use `usePendingPeople(present)` (`src/features/members/pending-people.tsx`): someone being added shows at once as a faded `PendingPersonRow` with a spinner and "Adding…" until their real row arrives; someone being removed fades with `RemovingSpinner` in place of the remove button. A failed save drops the pending row; the board's add and remove (`use-board-actions.ts`) now report failures instead of failing silently.
- **Sidebar** (`src/components/layout/sidebar.tsx`). The primary menu (with Calendar between Dashboard and Automations) ends in a hairline (`sidebar-main-rule`). Under it the Admin team (`AdminNode`) is drawn like a team row: icon tile, name, an outlined Admins tag (`sidebar-admin-tag`, fades on hover for the "…") and a fold chevron (`sidebar-admin-toggle`); its boards, Task Allocation among them, are indented under a line in its colour. Admin's fold reuses `expandedTeamIds` inverted, so it starts open. Team rows: the icon on a tile of the team's colour, the fold chevron after the name, the open list under a 1px line in the team's colour; boards under a team show `SquareKanban`. Since v0.193.4 **Add new** (`sidebar-add-new`, the `AddNewMenu`: Team, Board, Spreadsheet, Doc, as permissions allow; `canAddNew`) sits right under the hairline, above Admin; there is no Teams heading (its hover + `sidebar-teams-add` went with it) and no Favourites section (the code stays behind `SHOW_FAVOURITES = false`; favourite boards are on Home). The online outline is thinner. "Show in sidebar" per team hides spreadsheets or docs (`teamHiddenKinds`, per device).
- **Header toggles** share one accent style: star, follow, share (while on), automations. The automation button shows only while a rule that runs by itself is on, or something is running (v0.193.0): `runsByItself(rules)` in `src/features/automations/hooks.ts` is true for an enabled rule whose trigger isn't `manual`, so quick runs alone don't light it (`tests/unit/automation-icon.test.ts`). Automations is always in the board menu (`board-menu-automations`).

### Landing groups (v0.156 → v0.156.1)

- **What.** `boards.landing_group_id` (0153, on delete set null) is where tasks from other boards land: allocated, moved, or booked straight onto the board. `landingGroupOf()` (`src/domain/board/board.ts`) picks it, else the board's first open group, never an intake group. Every board therefore has one, marked beside the group's name.
- **Where it is set.** Board settings → General lists the groups with the effective one selected; a group's menu offers "Land tasks here" on the others (managers). There is no "Stop landing".
- **Guard.** `private.board_landing_group_guard`: the board's own group only; built-in boards (Task Allocation, App development) have none.
- **Allocation picks a board only** (v0.156.1): row menu, phone menu, bulk bar and panel; no `groupId` on `BookingService.allocate` or `/api/allocate`. Move to board keeps its group choice and opens on the landing group. Bookings routed straight to a board land in it.

### Order, views and the toolbar (v0.166 → v0.169)

- **One order everywhere** (v0.169.0). `byPosition` in `board-filtering.ts` breaks position ties by `createdAt`, then id; `sortItems` uses it with and without a sort. Two people dropping tasks into a group at once can leave equal positions, and each screen used to order them its own way.
- **Open tasks in** (v0.166). The table's view settings (`src/features/boards/table-view-settings.ts`) carry `openIn` (`panel` | `popup`), so a saved view keeps it. Timeline, calendar, Gantt and workload follow it; kanban keeps its own Open cards in. Set from a toolbar menu after Hide (not on kanban, not below 1024 px) or the task menu (`rememberOpenMode`).
- **Pop-up feed options** live in the same settings: `feedActivity`, `feedUpdatesOnTop`, `feedFade` (§11).
- **Sort / Filter** is one toolbar button (`SlidersHorizontal`); the sort is the panel's first row, a field picked again turns round. The Sort dropdown is gone.
- **The unsaved Default view** (v0.167.1) has a working copy of the person's own settings and hidden columns: Hide and Open in show the Edited dot, still kept per person (`board_visits.view_settings`, hidden columns under `columns`). Since v0.199.5 switching away from Main Table (to Workload or any other view) shows it too; before, the clean board took whatever view was on screen, so a switch never counted. Discard resets to clean and returns to Main Table, Save makes it the Default view for everyone. Saved views already compared the view kind. Personal view-setting writes for a board run one after another.
- **New-tasks dot** (v0.163.0, 0155) was removed in v0.165.0 and its function dropped by 0156. 0155 stays in the repository because it was applied.

### Special statuses (v0.172.0)

- **What.** `useItemSpecialStatus(item)` (`src/features/boards/board-context.tsx`) returns `archived` (the task is archived, or in `archivedItemIds`), else `sent_back` (`sentBackItemIds`), else `waiting_allocation` (a top-level task in the intake group, or in the portal's `waitingItemIds`). `SPECIAL_STATUSES` in `src/features/booking/sent-back-pill.tsx` gives each its label, hint, icon and test id (`archived-chip`, `sent-back-chip`, `waiting-allocation-chip`); `SpecialStatusPill` draws it.
- **Where.** In place of the status in the table and panel (`StatusOrSentBack` → `SpecialStatusCell`, not editable, `data-special-status`), kanban cards, phone cards, the portal boards and the shared task page.
- **Display only.** The Status column keeps the real value, frozen underneath, and it shows again when the special status ends. The dashboard and automations read the real status; archived work counts by the status it had.
- **Kanban.** A sent-back card can't be dragged; on lanes by status, no card with a special status can, so it stays in its lane.

### Start day and dates in step (v0.177 → v0.178)

- **The trio.** `src/domain/board/date-sync.ts`: `dateTrio`/`readDateState` read the board's Start day, Due date (only a DATE column counts) and Timeline; `planDateSync(trio, now, changed)` returns `{fills, conflicts}`. A Start day or Due date change, with both set and start ≤ due, proposes Timeline = start–due (a fill when empty, a conflict otherwise; a start after the deadline proposes nothing). A Timeline change proposes its start for Start day and its end for Due date.
- **On the board** (`followDates` in `use-board-mutations.ts`): only Start day and Due date edits ask, fills and conflicts in one question (`askDateSync`, `DateSyncConfirm` in `src/features/boards/date-sync-confirm.tsx`, mounted in `MemberProviders`: Fill / Leave empty, or Update / Keep). Timeline edits ask nothing; instead the pickers offer the task's other dates (`DateSuggestion` in `pickers/date-picker.tsx`: "Timeline end" for Due date, "Timeline start" for Start day, "Start day → Due date" for the Timeline). The board writes with `dateSync: false`.
- **Everywhere else** (`ItemService.followDates`): automations, the API and other writes only fill empty dates, never overwrite (`SetValueContext.dateSync`).
- **Auto-start.** A write to the board's status column whose label role is progress sets an empty Start day to today, Vietnam time (`ItemService.followDates`, with an optimistic copy on the board). From the board nothing is asked and the Timeline is not filled.
- **Existing boards** get the column from `npm run db:special-columns`.

## 11. Items, tickets, links, and assets

### Item identity and lifecycle

An item has an id, board, group, optional parent, name, description, position, creator, timestamps, archive marker, optional cover, optional ticket and, for bookings, `booking_brief`.

- **Operations.** `ItemService` does create, rename, move, archive/restore, delete, duplicate and value writes.
- **Board snapshots.** `loadBoardSnapshot()` reads the board, groups, columns, items, values and links. Comments and assets have their own queries.

### Tickets (v0.20 → v0.46)

- **Format.**
  - `PREFIX_NNN`: the prefix matches `^[A-Z0-9]{1,8}$` and defaults to `CP`.
  - Numbers have at least 3 digits and never truncate (CP_1000).
  - `TICKET_MAX` 18 characters; stored shape `^([A-Z0-9]{1,8})_(\d{1,9})$`; the number is ≥ 1.
- **Issuing.**
  - `next_ticket_numbers(workspace, count)` bumps `workspaces.ticket_counter` in one statement under a row lock. The local provider does the same inside one transaction.
  - A number that is taken is spent even if the write then fails. Gaps are by design.
  - Bookings take a ticket before the task is written. "Add a ticket" in the panel takes the next one.
  - Duplicates, template tasks and duplicated boards get none.
- **Typing a ticket.**
  - Double-clicking the panel chip opens the input.
  - Spaces and dashes become "_", so "cp-14" is accepted and becomes CP_014. "cp14" is refused.
  - `TicketService.setTicket` refuses a code held by any other task in the workspace, except across links that carry the ticket.
  - **Only `setTicket` checks uniqueness** (F-123), and there is no unique index.
- **Links.** Writing a ticket propagates it along ticket-carrying links. Linking takes the seed side's ticket. **Unlinking splits it** (v0.173.3–v0.173.5): `ItemLinkService.unlink` lets the older task (by `createdAt`) keep the ticket and gives the newer side, with anything still linked to it on that ticket (`ticketChainIds`), the next one (the BUG prefix on App development). `splitTicket` skips when the tickets differ, when the two are still joined another way, or when any holder isn't editable by the caller (all or nothing); a failed split is logged and never fails the unlink.
- **Prefix change** (Settings → Tickets, admins):
  - "Rewrite N" or "Use for new tickets".
  - The rewrite is one statement, `rewrite_ticket_prefix`. Since 0081 it pads to the number's own length, so CP_1234 becomes PROD_1234 rather than PROD_123 (F-107).
- **Counter resets.** A wipe can restart the series at `001` (`resetTickets`); a restore brings the counter back with everything else.
- **`npm run tickets:dedupe [-- --apply]`** renumbers shared tickets outside link chains. It groups across workspaces (F-125).
- **Display.**
  - The ticket slot sits in front of the name; click it to copy.
  - It also shows on mobile cards, palette results, the journey header and the portal.

### The task panel

![Task side panel](public/guide/task-panel.webp)

- **Header** (`panel-header`), top to bottom:
  1. cover;
  2. breadcrumb (board, or Archived, then group and parent) with the icon row: journey, share (managers), menu, close;
  3. the name;
  4. the facts line: ticket, archived/shared badges, creator · time;
  5. the assets recap strip.
- **Widths.** Compact 300 / default 520 / wide 880. Drag the edge (snaps), double-click to reset, or use the arrow keys. Stored in `streamline.ui.itemPanelSize`.
- **Panes.**
  - Wide view and pop-up: Overview/Updates on the left (opening on Updates), Assets/Activity on the right.
  - Single pane: Overview, Updates, Assets, Activity.
- **Overview.** Description, send back and Allocation (when they apply), **Linked spreadsheets** (§15), "Columns" (every shown column as a draggable row with its own menu: Insert, Hide on board / in panel / both, Remove), Linked items, Subitems.
- **Description** (`DescriptionSection` in `item-detail-panel.tsx`). An empty one is just its heading with Add (v0.188.0). While editing it has Save (Ctrl/⌘+Enter, `panel-description-save`) and Discard (`panel-description-discard`); leaving the box still saves. It takes the @ picker: `ItemService.updateDescription` notifies (MENTION) only people in the new text's audience who weren't in the old one's, so each hears once; Reset booking writes with `notify: false` (v0.171.0).
- **Linked spreadsheets** (`ItemTrackersSection`, `src/features/items/item-trackers-section.tsx`, v0.188.0 → v0.193.0): when a sheet holds the task's assets, one line "Spreadsheet › Sheet" with "N assets · M done · edited <when>", opening the sheet. Nothing on shared or portal pages.
- **Pop-up mode.**
  - Opens the task over the board, up to 1320 × 1040 px, when the board's Open tasks in says Pop-up (§10) or from the task menu.
  - Only one task is open at a time. Below 1024 px it falls back to the full-screen panel.
  - Its layout since v0.166 is below.
- **Opening.** The panel is answered on the click and revealed once its comments, assets, links and share state have all loaded. On a board, resting the pointer on a name cell or kanban card for 120 ms (or pressing on it) prefetches those reads (`useTaskPrefetch`, `src/features/items/task-prefetch.ts`, v0.174.0).
  - `?item=` deep-links to a task.
  - An archived task redirects to its board's archive.
  - Escape closes the panel unless focus is in a field or a menu.

### The task pop-up (v0.166 → v0.167)

![Task pop-up](public/guide/task-popup.webp)

- **Card layout** (`PopupCard` in `item-detail-panel.tsx`). Left, one scroll: the tab bar (Updates | Assets), the composer pinned under it, then one feed. Right, a column of 3/8 of the width (never under 420 px): description, columns (values centred, labels left, cells through `PanelSizeProvider` "wide"), allocation, links, subitems.
- **One feed.** `mergeFeed` (`src/features/items/item-feed.ts`) weaves updates and history lines newest first; pinned conversations stay on top; "update posted" lines are dropped because the update is there. There is no Activity tab in the pop-up.
- **Feed options** (a button beside the tabs, `feed-options-panel`): Activity, Keep Updates on top, Fade activity. Saved with the board's view settings (`feedActivity`, `feedUpdatesOnTop`, `feedFade`; defaults on, off, on). Collapse all is an icon. The pop-up has no Pin to overview and no pinned copy above the feed; the side panel keeps both.
- **Description** opens only on a click and closes and saves on a press outside or Tab away. Focus moving to the dialog's own frame doesn't count as leaving. Escape inside a field doesn't close the pop-up.
- **Allocation on Task Allocation** sits right under the description as one row: board picker and Allocate (v0.167).
- **Portals** use the same pop-up: the Portal for guests, shared board links, and the members' Requests and All work (`TaskPanelHost` as a pop-up).

![Activity with clickable names](public/guide/task-activity.webp)

### Activity links (v0.168.1, v0.170)

- **Names lead where they say.** Task, board and linked-task names in activity are links that look like links at rest. Link events record the other task's id (v0.168.1).
- **Parts of a task** (v0.170.0): `MentionLinks.part` (`src/features/workspace/mention-link.tsx`) builds `?item=<id>&tab=assets` for an asset's name and `?item=<id>&field=<columnId>` for a column's name; the requester's name opens their profile.
- **Moved tasks.** `useMentionLinksHere(boardId, itemIds)` sends a task that has moved board since to where it is now.
- **On the board.** `board-page.tsx` reads `tab` and `field` once, sets `requestedItemTab` or `requestedField` in the board UI store (`src/stores/board-ui-store.ts`), then clears them from the address so it is a plain task link again.

### Task journey (v0.34 → v0.189)

![Task journey](public/guide/task-journey.webp)

- **Opening.** The panel's icon (`open-task-journey`) opens the `task-journey` dialog (`src/features/journey/task-journey-dialog.tsx`); shared task pages open it from their ⋮ menu (v0.188.1).
- **Contents** (compact since v0.189.0):
  - a slim one-line header: who booked or made it, for whom, when, and the total time;
  - **time in each status** as one thin bar, a segment per status, longest first, with names and times under it. Hovering a status opens a card (`journey-status-tip`: how long, what share, when entered) and lights up the steps that moved the task into it (`statusVisits`);
  - the steps, one line each, newest at the top, under a "Still going" or "Journey complete" row. Hovering a step gives the exact moment, who, how long the task then stayed in that status (`stayAfter`) and the time from the start; unrelated steps dim. "Now" refreshes every 30 s.
- **How it's built** (`src/features/journey/journey.ts`), from activities only:
  - Booked or created.
  - Allocated: the first move away from the queue.
  - Moves, stages and statuses. "Done" comes from the board's done labels.
  - Deliverables:
    - lines added within 2 minutes of creation arrive with the task;
    - adds within 10 minutes merge into one step;
    - completions in a row within 10 minutes become one step, counted against the booking's lines ("5 of 8 delivered").
  - Archived, restored.
- **Portal.** `/api/portal/[token]/tasks/[itemId]/journey` returns 9 event types with whitelisted metadata, `requesterName` among it (F-153).
- **Limits.** Activity is read unpaged, newest first, so a very long history loses its oldest rows on Supabase (F-151).

### Undo (v0.26)

One app-wide offer (`src/stores/undo-store.ts`, `UndoBar`).

| Action | Undo does |
| --- | --- |
| Rename | Rename back |
| Add | **Hard delete** |
| Move to a group, one or many | Move back |
| Archive | Restore |
| Duplicate | Delete the copy |

- **Not offered for:** cell edits (since v0.37.2), delete, drag moves, descriptions, tickets, covers, columns, groups, links, assets, comments, allocation.
- **Lifetime.**
  - A new offer replaces the old one.
  - Any board mutation clears it; so does a path change (query changes don't).
  - Deliverable, comment, link and allocation actions do **not** clear it. Undoing "Added X" after adding deliverables deletes those too (F-116).

### Item linking

- **What it is.** A link joins items on different boards of one workspace. The endpoints are stored as a sorted pair.
- **Refused links:**
  - self, or a task's own subitem;
  - the same board, or another workspace;
  - Task Allocation;
  - an existing link;
  - a chain that would hold two items from one board — enforced in the database too (0143), and a move onto a board holding a task in the chain is refused.
- **What syncs** (`src/services/item-link-sync.ts`, `mapColumns`):
  - Excluded first: DEPENDENCY, ASSETS_RECAP and BOOKED_AT.
  - Then pairs are made, in order:
    1. hand-made pairs (`item_links.pairs`, 0045);
    2. special types, when each side has exactly one — Status, PIC, Requester, Due date, Timeline, Priority, Department, Size, Brief — hidden and removed columns included;
    3. same name with a compatible type (the text family TEXT/LONG_TEXT/RICH_TEXT/BRIEF counts as compatible);
    4. a lone Status/Priority/PIC/Date/Timeline on each side.
- **How values translate.**
  - Labels translate by name. Since v0.165.0 a status or dropdown label the other board lacks is added there with the same name and colour, and the value lands (`ItemLinkService.translateCarryingLabel`).
  - Single-person targets keep the first person.
  - Rich text is flattened into plain columns.
- **Exclusions** (`item_links.excluded`): `name`, `description`, `ticket`, `updates`, column ids. The "Choose what syncs" dialog sets them; assets are always shared.
- **Propagation** walks links breadth-first and stops at a link that excludes the field. Since v0.153.0 each write to a linked task is tried on its own: one the person may not make (a board they only view) is skipped, their own change stands, and `ItemLinkService.onSyncSkipped` tells the page, which says "Not updated on <board>" (`DataProviderContext`). History entries for linked writes are best-effort. Before, the person got an error after the save but before history and notifications.
- **Unlinking** needs edit rights on both tasks; a refused delete throws `RefusedError` ("Only someone who can edit both tasks can unlink them.").
- **New task to link to** (v0.153.0): the link dialog's first row makes a task on a linkable board outside the chain (any group but Booked by Form), links it and fills it from this task; if the link fails the new task is deleted.
- **Updates.** "Post to linked task(s)", on by default, copies an update across the chain with a shared id, to the linked tasks the person may write to (the rest are reported as above). Pins and ticks on each copy are that copy's own; a tick shows on every copy (`comment_checks` by words).
- **Updates and replies in sync** (v0.165.0): "What stays in sync" has Updates and replies (`excluded` holds `updates` when it is off). New updates go to every task still sharing updates; a reply is mirrored under each copy of its update with one `shared_id`, so edit and delete reach every copy. Updates written before are never copied (0145's author rule).
- **Deliverables are shared across links.** A line lives on the task it was added to and shows on every linked task. `ItemAssetService.loadBoard()` returns `lines` (stored here, for totals) and `byItem` (shown, links included).

### Assets (deliverables)

![Assets tab](public/guide/task-assets.webp)

- **Shape.** An `ItemAsset` has name, asset type, quantity (null counts as 1), several assignees, due date, completion, notes (the spec), `links`, `blockId`/`blockName`/`blockLinks` and position.
- **Links** (migration 0087) are a list of `{ id, label, url, icon }`, ordered, at most 20. The old `preview_url`/`artwork_url` columns were copied in and are no longer read; a later migration drops them. They live in the row's "…" menu (open, copy, copy all). Since v0.199.2 a line with links also shows its first two (its own, then its block's) while the pointer is on it, in place of its type, people and date and in the row's flow, so the name shortens rather than being covered (`AssetLinksPeek`/`PeekLink` in `src/features/assets/asset-links.tsx`, used by `asset-composer.tsx`): the chip opens the link in a new tab, with Open and Copy beside it (a tick for 1.5 s once copied). Not on narrow lists or touch, where the menu keeps them. `assetLinkHref()` opens only http(s) and mailto. Booking rows carry no links.
- **Asset blocks** (0087, 0088; "Asset block" everywhere on screen since v0.181.1) group lines under one name, one person in charge and their own links. Each line stays an ordinary line with its own type, quantity, due date and tick, so the recap, board, portal and dashboard count them as before. The block exists only through its lines (`block_id` shared, name and links copied on each); it goes with its last line. The Block button and the block's name open one dialog for everything (`ItemAssetService.saveBlock`).
- **The line itself** (v0.199.2). A click anywhere on a line opens it, except on its own controls (the tick, the menu, a link); done lines are faded, no longer struck through.
- **Changes.** Each change logs `ASSET_*` activity and recomputes the cached recap of every task sharing the line.
- **Recap strip.**
  - Folded: "X of Y items done" with the bar across the line.
  - Expanded: quantity, overdue, next due, faces, types.
  - Progress counts lines, not units.
- **Booking deliverables** are one-line rows: name ≤160, type, quantity 1–9999, spec ≤500. A booking holds at most 50.
- **Portal and dashboard** projections drop notes and links.

### Move to board, re-allocate and booked tasks (v0.140 → v0.143)

- **Move to board** (task menu, not on built-in boards; `ItemMoveService.preview/planMove`): the workspace's other open boards the reader can edit, by team; a preview of the columns that come across (paired as links pair them), values left behind and why, subitems; a landing group. The move re-plans from the boards as they are, writes values and the brief first, then re-points links' column pairs (a link the mover can't rewrite no longer aborts it), recomputes the recap and logs `ITEM_MOVED` ("Moved to X from Y", `moveEnds`). Moving needs edit rights on both boards (`items_update`).
- **`booked_via`** ('booking' or 'portal', 0134) marks a task the form or portal made; it stays wherever the task goes and is never set from a session. The task panel shows a **Via booking form** chip (one wording for both doors since v0.156.0; the stored value is unchanged) whose card gives the booked time, who asked, the department and when it reached a team.
- **`allocated_at`** (0135) is when a booked task reached a team: set by a direct booking onto a team board and by `allocate`, kept across team boards, cleared by re-allocate; server-only, fires no automation.
- **Re-allocate** (`ReallocationService`, booked tasks, people who can edit Task Allocation): the task goes back to a Task Allocation group (never Booked by Form) or a new one. Kept: booking time and first log entry, ticket, description, deliverables, values Task Allocation has columns for. Dropped: people, status, updates, the rest of the log, subitems, links (`ITEM_UNLINKED` on the other side), follows, deliverables' people and ticks. A linked tracker sheet is unlinked with its assets kept.
- **Allocation** refuses subitems and archived requests; bulk allocation runs one after another. The task lands in the target board's landing group (§10); a board with no group refuses. A booking routed to a board whose rule names a group that has since gone (or a board with no groups) still falls back to a group called "Allocated", made once at the top and reused.
- **Two allocators at once** (v0.169.0). `BookingService` moves the task with `moveToBoard(…, { onlyFromBoardId: source.id })`: the loser's conditional update finds no row and gets 409 `MOVED_MEANWHILE` ("Someone moved this task a moment ago. Reload to see where it is.") before anything of theirs is written.

### Task assets, more

- **Task panel.** The description is rich text (the updates' editor, with the @ picker since v0.171.0; Save and Discard, and saved on leaving). The header wash takes the status colour (`itemAccent`); no outline. The Assets tab's Block, Spreadsheet and To-do are icon buttons; it shows a skeleton until the assets (and a linked sheet's lines) are read.
- **Pickers** offer "Task's PIC" and "Task's due" (`taskDefaults`, read through `resolveColumnRoles`).
- **A PIC with assets stays** (v0.190.1). `ItemService.setValue` calls `guardPic` before writing the board's resolved PIC column: removing or swapping out someone who still has asset lines on the task throws `PicHoldsAssetsError` ("Emily has assets on this task. Move them first."; `lockedPicHolders`, `picRemovalsRefused` in `src/domain/board/pic-guard.ts`). Being in the write itself, it covers the board, panel, paste and automations. Adding people is unchanged, a plain People column is free, and nobody is forced onto the PIC. The picker shows a lock with an instant tooltip on such a person (`PersonPicker` `locked`, `person-chip-locked`).
- **Right-click** on an asset or asset block opens the same menu as its ⋮ (v0.182.0).
- **Links on lines** must be http(s) or mailto; a schemeless link becomes https.
- **Sheets as a task's assets** are covered in §15.

### A task is never due before its assets (v0.197.0 → v0.198.0)

- **The rule** (`src/domain/board/deadline.ts`). A task's deadline is its Due date, else its Timeline's end on a board without a Due date column; where both are set, neither may be earlier than the latest due date among its asset lines (`latestAssetDue`, `taskDeadline`, `keepsAssetDeadlines`). Done lines count; lines without a date and tasks without a deadline have nothing to keep; clearing a deadline is allowed. Linked copies share their lines, so the rule holds on every copy.
- **Asset later than its task.** Setting a line's due date after its task's on the Assets tab asks **Due after its task** ("Move task to <date>" / "Don't save", `item-assets-tab.tsx`); Move brings the task's deadline out to it.
- **Task earlier than its assets** (v0.197.1). In the board's `setValue` (`use-board-mutations.ts`), `earlierDeadlineOf(trio, columnId, value, before)` spots a write that brings the deadline in; if some lines are due after the new date, **Assets due later** (`askAssetsDueBefore`, `src/features/boards/asset-due-confirm.tsx`, mounted once in `member-providers.tsx`) asks before the cell changes: "Move them to <date>" updates those lines first, "Don't save" leaves everything. The dialogs keep their wording while they fade out.
- **Paths that can't ask** (v0.198.0). `ItemAssetService.keepDeadline` runs after `add`, `addMany`, `saveBlock`, `update` (when the due date changed), `syncFromSheet` and `copyTo`: it reads the lines of every linked copy, and for each live copy writes `deadlineWritesTo(trio, state, latest)` (Due date and/or Timeline end, out only, Timeline start kept) through `ItemService.setValue` with `dateSync: false`, so it is logged and reaches linked copies. `ItemService.setValue` calls `heldAtAssets` before writing a Due date or Timeline: an earlier date written without the prompt (paste, automation, another client) stops at the latest asset.
- **Tested:** `tests/unit/task-deadline.test.ts`, `task-deadline-services.test.ts`, `tests/e2e/task-deadline.spec.ts` (both prompts, Don't save); on the stack six people writing at once kept the rule on every task, with RLS refusals where someone couldn't edit.

### Covers and avatars

| Media | Processing | Supabase | Local |
| --- | --- | --- | --- |
| Cover | ≤3 MiB source → WebP q0.85, ≤1600 px | public bucket `item-covers`, `<itemId>/cover.webp` | data URL |
| Avatar | ≤10 MiB → square WebP q0.82, ≤256 px | public bucket `avatars`, `<userId>/avatar.webp` | data URL |

Public bucket URLs don't inherit a private board's visibility.

**Upload retry** (v0.193.3, `src/lib/image-encode.ts`). `encodeCanvas` writes WebP, or JPEG where the browser can't. When the upload fails before any answer (`isNetworkFailure`: Firefox's "NetworkError when attempting to fetch resource", Chrome's "Failed to fetch" and the like), `uploadWithFallback` sends it again as JPEG (`encodeCanvasAsJpeg`, over white); if that fails too, the message says the upload couldn't reach the server. A refusal from the server is passed on as it was. The note after a new photo names the stored format. Used by `cover-upload.ts` and `avatar-upload.ts`; tested in `tests/unit/upload-fallback.test.ts` and, with the WebP request dropped, `tests/e2e/avatar-upload-supabase.spec.ts` (stack only).

## 12. Booking and allocation

### Ways in

![Booking form, Essentials step](public/guide/booking-essentials.webp)

Since v0.156.0 there are two forms, both one `BookingWizard`:

- **Inside the app**, every "Book a task" (`BookViaFormButton`) opens the form in a pop-up, signed in as the member.
- **Outside**, one form at the workspace's short address `/<ws>/booking` (`WorkspacePortalPage` with `startOnBooking`), behind the portal's gate: the Booking card's switch and the password decide. `/<ws>/portal` is the Portal at the same gate (members get more there, §13c).
- **The preview page** (v0.200.0), `/<ws>/booking/preview`: the external form run in preview (`PortalBookingScreen` with `preview`), for stakeholders to look at before they book. A green barrier-tape strip ("Preview · nothing is sent or saved"), always the guest view, no sign-in offer, no email lookup, no remembered answers, and a made-up receipt from `pretendReceipt` (`src/features/booking/pretend-receipt.ts`, shared with the editor's preview: where the request would go and the shape of a ticket, no number taken). `?form=draft` shows the workspace's saved draft (`BookingService.buildForm(workspaceId, { draft: true })`, the live form when there is no draft). Same gate as the booking link, so the draft is readable by anyone who can open the form (§6). The booking link and the preview load in the form's own frame (`BookingScreenSkeleton`), not the portal board's skeleton.
- **Old addresses** redirect: `/book/<slug>` and `/book/<slug>/<key>` to `/<slug>/booking`; `/portal/<token>(/book)` to the short address while the token is current (`GET /api/portal/<token>/where`). Every link the app makes is short; New link is gone. The members' booking page and the keyed public link (`BookingScreen`) were removed.

`/workspace/<slug>/book` is Portal and Booking.

How `/api/book/[slug]` decides (`src/server/booking.ts`; the in-app form calls it with the member's session, the external form goes through the portal routes):

| Request | Result |
| --- | --- |
| Unknown slug | 404 |
| Wrong key, even with a session | 403 |
| No key and no session | 401 |
| A session that isn't an ACTIVE member | 403 |
| A valid key plus an active member's session | Records that member as the booker |

The local provider checks the key only when one is passed.

### The four steps

![Confirm step](public/guide/booking-confirm.webp)

Essentials → Brief → Assets → Confirm (renamed from Details and Deliverables in v0.105). Assets is dropped when `assets.enabled` is false. The form's own header (`template.header`, else the page's name and "Task booking") and a "Published <date>" footnote frame it; the receipt offers **Download PDF** (`booking-pdf.ts`, jsPDF loaded on click, the Geist font for Vietnamese; `review.offerPdf`, `pdfLabel`; fonts, text layout and page breaks shared with the form's own PDF in `pdf-writer.ts` since v0.200.0) and, when the form switches it on, the email's **past bookings** (≤20, with portal links while the portal is on).

- **Progress bar** (`booking-progress`) reads "Step i of n". You can jump only to steps already reached. It and the button row (`booking-foot`) stick to the top and foot of the scroll area; both are solid, and while actually pinned (`useStuck(edge)` in `src/lib/use-stuck.ts`: a sentinel beside each bar moves away from it once it sticks; `data-stuck="true"`) their background reaches over the scroll area's padding, so questions scrolling past don't show through the gap (v0.200.1). At rest they cover only themselves. Every booking form gets this, the editor's preview and the preview page included.
- **Details:**
  - requester name, email and department (all required);
  - title (required);
  - needed by (the form refuses a day that has passed, v0.173.2; the schema accepts past dates). A day on which the workspace is closed or a weekend gets a warning, not a block (`BookingForm.closures`, filled by `BookingService.buildForm` from holidays ending today or later, at most 40; `booking-due-closed`);
  - priority;
  - the **service** (Brand/Design/Production by default) and its sub-services (at least one when offered).
  - The routing note says where it goes: "our allocation queue", "straight to {team}", or "marked for {team}".
- **Department** is a select over the ACTIVE departments only, tinted with the department's colour. It shows "No departments set up yet" when there are none.
- **Identity:**
  - signed-in visitors see an account card (`booking-known-requester`) with "Booking for someone else?";
  - typing over the account offers "Fill these in from my account";
  - a visitor this browser remembers sees "Filled in from what this browser remembers";
  - otherwise the form offers sign-in.
- **Email check and name fill** (v0.48.1/v0.49):
  - After a 350 ms debounce the wizard asks who the email is. A spinner shows while it checks.
  - It then says "Used before. Name filled in." or "Used before as {name}. Use this name".
  - The name is replaced only if it hasn't changed since the email last did.
  - It runs signed in too, whenever the details aren't exactly the account's.
- **Work types** are the workspace's (Settings → Asset & Work types): a service offers a subset (`WorkTypeToggles`, `syncFormWorkTypes`), and a lone one is picked and locked.
- **Brief:**
  - the chosen service's questions only;
  - kinds Short, Long, Link, Single and Multiple choice (switchable within their group, `convertBlock`), Date (v0.201.0, below; converts only to itself), Acknowledgement (always required), Multiple choice with "Add your own" (`allowOwn`, ≤5 own values of ≤60 characters), formatted answers (`rich`); new questions are required by default; `usableAnswer` drops an answer whose shape no longer fits;
  - **Date** (`BookingDateBlock` in `src/domain/booking/booking-template.ts`: `range?`, `time?`; new ones are labelled "When?"). The editor's card has One date / Date range (`Segmented`) and an Include a time switch (`brief-builder.tsx`); the form shows native date or `datetime-local` boxes, From and To for a range (`booking-fields.tsx`). The answer is `{ kind: "date", start, end }`, each `"YYYY-MM-DD"` or `"YYYY-MM-DDTHH:mm"`, `end` empty for one day; the server's zod (`answerDate` in `src/services/booking.ts`) takes only those shapes. `dateAnswerProblem` asks for both ends of a range, a time where one is wanted, and refuses an end before the start (in `validateBookingStep`); `formatAnswerDate`/`formatDateAnswer` give "12 Dec 2026", "12 Dec 2026, 9:00 am" or a span for the brief and the recap. The form PDF says "A date", "A date range", ", with times";
  - single-choice follow-ups one level deep (≤12 per option, numbered 4a, 4b);
  - chips or a dropdown;
  - only visible blocks are validated.
- **Deliverables:** rows, type picker (types already named are shown fixed), skip, reference link.
- **Confirm:** re-validates every step. The receipt shows the **ticket** (issued by the server), the task, where it went, "Book another task", and, when the form offers it, **the task link** (below).

![Booking receipt with the task link](public/guide/booking-receipt.webp)

### Browser memory

`booking-remember.ts` keeps, in localStorage `streamline.booking` (scoped `book:<slug>` or `portal:<token>`, never used while signed in):

- the requester;
- the last 5 bookings;
- an unfinished draft, saved on every successful Next.

Restoring a draft or repeating a past booking keeps each deliverable's type (v0.49.1).

### Who is the requester

In `booking-service.ts`:

1. **A signed-in ACTIVE member** booking with a blank or their own email → that member, never renamed.
2. **Otherwise** `RequesterDirectory.ensure()` looks the email up, exactly and lowercased, by `.eq` since v0.49.1:
   - **A person this workspace has** is the requester, pending or joined, and **keeps their name**. Only someone new takes the typed name. v0.48.0 renamed anyone; v0.49.1 stopped it, on the owner's rule, because the form is public (F-102).
   - **An account from outside the workspace** is invited as pending and never renamed.
   - **A new email** becomes a pending MEMBER through `inviteMember`: a confirmed Auth user without a password, an INVITED membership and a 30-day join link.
3. **If the directory fails**, the booking still goes through, and "Requester: …" lands in the description.

**Who the booking is recorded as** (v0.199.4). `actorId = signedIn ?? requesterId ?? inviterId`: the signed-in member, else the person the form names (found by email, or the pending member just added), and only when nobody could be recorded the inviter (`actorFor`: the workspace owner, then the board's owner), who is also who adds a new requester. The task's author, its ITEM_CREATED activity, the admins' TASK_BOOKED alerts and the task's share are that person's; before, a public booking was the owner's. A task with `via` booking or portal reads "… booked …" in activity, not "created" (`describeActivity`, `describeActivityText` in `src/features/activity/format-activity.tsx`).

The lookup endpoints (`/api/book/[slug]/requester`, `/api/portal/[token]/requester`) return `{name}` for any person the workspace has, INVITED and deactivated included.

### Destination and what is written

1. The service comes from the **live** form. An unknown service is refused.
2. `routeBooking()` picks the board, the same for the server, the requester's note and the recap (v0.121 → v0.148):
   1. Auto-allocation rules, when on: work types → board, first match wins; `match` 'any' (includes) or 'exact' (same set); a rule or the otherwise may name a group (`groupId`).
   2. A direct `boardId` on the service, then the team's nominated booking board, then the queue (Task Allocation, into Booked by Form).
   3. A gone or archived board falls back to the team's board, then the queue. Publishing, routing and resetting never change the booking key.
3. The server validates the request:
   - answers are filtered to the service's questions, and sub-services to those offered;
   - the department is checked against the ACTIVE list and stored in the list's spelling;
   - the brief is recomposed on the server — the caller's brief and team are never trusted.
4. The server writes:
   - **One task** with its ticket.
   - Its deliverable lines: each line keeps its own type, or takes the request's single type; its due date is the booking's.
   - Values through `mapBookingToColumns`:
     - Requester → REQUESTER;
     - Department → STAKEHOLDER;
     - Brief → the BRIEF column, and `items.booking_brief` (0068);
     - anything that found no column → a "Request details" block in the description.
5. TASK_BOOKED notifies the active admins, subject to their preferences, and `count_form_booking` bumps the published form's counter. Since v0.202.5 the alert says what happened (`bookingAlert` in `booking-service.ts`, from `BookingAlertFacts`): "…: auto-allocated to <board> (<team>)" with the service's rule and the work types that matched it and the group it landed in; "No <service> rule matched …"; the board a rule or the service named being gone (fell back); "waiting on Task Allocation"; or "sends its bookings straight to" with routing off; then the due date. The Inbox shows a body over two lines (`line-clamp-2`, the whole of it on hover).

These are several writes, not one transaction.

### Allocation

![Task menu with Allocate to and Send back](public/guide/allocation-menu.webp)

- **Where.** Allocation is offered in three places:
  - the panel's Allocation section (`allocation-target`, `allocation-submit`), right under the description on Task Allocation (v0.167);
  - the row menu ("Allocate to" → a submenu per team, always opening to its boards, plus "No team"); boards only, no groups (v0.156.1);
  - the bulk bar.
- **Emphasis** (v0.170.0). On a booked task's menu, Allocate to and Send back sit at the top in semibold full-contrast text with a brand-red icon: `MenuAction.accent` → `ACCENT_ITEM` in `src/components/layout/row-menu.tsx` (`data-testid="menu-accent"` on the submenu trigger).
- **Board pickers** that group boards by team (allocation, a service's routing) show teams and boards at one size, each board stepped in under its team (v0.167).
- **Asking first.** Allocating from Booked by Form confirms the board and that the task leaves the queue for good (`askLeaveIntake`, v0.171.1).
- **While it runs.** The row shows "Moving…" and a sweep until the task has left. Then a toast says "Allocated to <board>" with Open, to the task, or to the board when several went (`use-allocation.ts`, `allocation-section.tsx`, v0.187.1).
- **What it does.** `BookingService.allocate()` **moves the original task**, keeping its id, ticket, assets, subitems and portal provenance.
  - Values map as links do: hand-made pairs, then special types by type, then names.
  - The brief travels as a value. It goes into the description only when the target has no Brief column.
  - Then the recap is recomputed and `ITEM_MOVED` is logged.
- **Caveats:**
  - Trigger 0074 can refuse a department after the move (F-161).
  - Target boards are listed by view rights (F-160).
  - Concurrent allocation of one task: one wins, the other gets 409 `MOVED_MEANWHILE` (§11).

### The form editor, saved forms and schedules

![Booking form editor](public/guide/form-editor.webp)

- **The page.** Portal and Booking shows two cards, Portal and Booking form; "Edit form" opens the editor on its own page (`/workspace/<slug>/book/form`), guarded against leaving with unsaved work. Members see the cards read-only (§13c).
- **Editing.** The editor writes `booking_form_draft`. A step bar of four steps; services in a "Brief for" picker; "Bookings go to" at the bottom of each service (Task Allocation, Auto-allocation… which opens `RoutingDialog` with a group picker per board, or any board by team); fixed questions have editable descriptions. The preview is a barrier-tape strip naming the form it shows, and sends nothing.
- **Saved forms** (`booking_templates`, called Templates before v0.152): save (name ≤80, description ≤280; a same name replaces), load, Save as new; **auto-save** for the loaded one (switch kept per browser; writes 1.5 s after the last edit; "Saved <time>" only once the stored copy reads back equal).
- **Publish** makes a saved form the **default** (the draft stays) and stores its name, time and publisher (0059, 0119); the published card shows questions, services, the allocation recap ("2 auto-allocated · 1 to a team …") and requests since. Every publish and reset is recorded in `booking_form_publications` (0127, admins only): **Past forms** lists them, re-publishes one, adds one to saved forms, deletes or cleans up (never the live one, 0129).
- **Schedule** (v0.152, 0151 `booking_form_schedules`): a saved form goes live for a run of Vietnam days (both included), then the default returns. Each window keeps its own copy of the form (`template_id` set null when the saved form goes); overlaps are refused by a trigger; admins only, realtime. Windows can be moved, ended early or refreshed with the saved form's newer copy. The editor shows "Currently published" and a "Next scheduled" box with a countdown in days.
- **No job switches forms.** `liveBookingForm()` resolves the live form at read time (Asia/Ho_Chi_Minh): `buildForm`, validation, routing, the past-bookings switch and the portal's brief all go through it. A booking's `formVersion` is checked against the form it was made on with a 6-hour grace either side (`formForSubmission`).
- **Saved blocks** (`booking_saved_blocks`, 0039/0016) insert as copies with fresh ids, follow-ups included. The Saved blocks menu at the foot of the brief (`SavedBlocksMenu` in `brief-builder.tsx`) opens upward (`side="top"`, v0.202.0), and each row has Edit, Duplicate and Delete; a row's full-name tooltip is anchored to the whole row so it never covers the buttons.
  - **Edit** closes the menu and opens the block in a pop-up (`saved-block-edit-dialog`, v0.202.3; in the menu itself in v0.202.0) with `SavedBlockEditor`: name, kind, Required and the block's own card body, with Save and Discard. While there are unsaved changes Escape or a click outside keeps it open ("Save or discard the changes first"); Save or Discard reopens the menu. `BookingService.updateSavedBlock(workspaceId, id, { name, block })` changes it where it is: it refuses another saved block's name (case-insensitive), its own name in another case is fine.
  - **Duplicate** (`duplicateSavedBlock(workspaceId, id, actorId)`) names the copy "<name> (copy)", else the next free "(copy N)", cut to `MAX_BOOKING_SAVED_BLOCK_NAME`, with new ids (`copyBlockWithNewIds`).
- **For stakeholders to look at** (v0.200.0). Under Preview the form sit Open the preview page and Copy preview link (`booking-editor-open-preview`, `booking-editor-copy-preview`), then **Download PDF** (`booking-editor-pdf`): the whole form on A4 in Geist, every step, every service with its work types, every question with its kind of answer and the questions a choice opens, the RMIT and Streamline logos heading the first and last pages and a running header between (`downloadBookingFormPdf`, `buildBookingFormPdf`, `bookingFormFileName` in `src/features/booking/booking-form-pdf.ts`; `PdfWriter` in `pdf-writer.ts`). When the editor's form isn't the published one, each asks **Which form?** (Form in the editor / Published form); sharing the editor's form first saves it as the workspace draft (`onSaveDraft` → `BookingService.saveDraft`), which the `?form=draft` link shows.
- **Legacy forms.** `migrateLegacyTemplate()` reads version-1 forms as a General service.
- **A running schedule leads the panel** (v0.155.2): `ScheduledFormCard` shows the scheduled form as the published one (name, questions, routing recap, its days, who scheduled it, "Scheduled · N days left"); the default form waits under it in a quieter card that says when it is back.
- **Live badge** (v0.162.0): `LiveBadge` (`src/components/shared/live-badge.tsx`) on the Booking form card, the editor's Published/Scheduled cards and the Saved forms dialog, only while booking is on (`useBookingFormLive`).
- **Formatting** (v0.155): hints, help lines, descriptions, text blocks, notes and question labels take bold, italic, underline and a link from a bubble over the selection (`FormattingTextBox`, Tiptap BubbleMenu, `inlineTextToDoc`/`docToInlineText`). The form renders them with `InlineRichText`. Choices, dropdown items and names stay plain; wherever a label is used as words (the brief, errors, the duplicate check, aria-labels, the PDF) it goes through `plainLabel`.
- **Save over a saved form** (v0.170.1). With no saved form loaded, each row of the saved forms list (`src/features/booking/editor/templates-menu.tsx`) has a save icon (`template-overwrite-<id>`, "Save the editor over …") that replaces that form with what is in the editor, after a warning. The form in use and scheduled days are not affected.
- **Task link switch** (v0.169.0): the last step's "Link to the task" sets `review.shareTaskLink` (`editor-share-task-link`); since v0.191.0 it decides whether new bookings get a shared task, and switching it off asks about links already given (below).

![Saved forms with save icons](public/guide/saved-forms-overwrite.webp)

### The brief as booked (v0.154 → v0.165)

![The Brief step](public/guide/booking-brief.webp)

- **Kept.** `items.booking_brief` is the brief the booking wrote. 0152's `private.booking_brief_kept` (before update) lets a member's session write it the first time but never change or clear it; the booking routes write with the service role and a restore runs with triggers off.
- **Edited and Revert.** `briefMatchesSource`/`lastBriefEdit` (`src/domain/booking/brief-source.ts`) compare the Brief column with it; when they differ the panel shows Edited, who and when, "not original brief", and Revert writes the booked brief back (logged as put back). A Brief column added later is filled with `briefSourceText`.
- **What a new brief opens with** (v0.165.0). The service as a heading, then Work types, Booked by and Booked as bold-label lines (Vietnam time), all ordinary editor content: view and edit draw the same document, and the Word export matches. The portal drops the Booked by line. Saving from the editor escapes `* _ # [ ]` so a requester's words stay words; a brief saved unchanged is not marked Edited.

### Send back (v0.168 → v0.170)

![Send back dialog](public/guide/send-back-dialog.webp)

A booked task nobody has started goes back to its requester for what is missing. The team copies a link; the app sends no email.

- **Code.** Domain `src/domain/booking/send-back.ts`; service `src/services/booking-send-back-service.ts` (`BookingSendBackService`); server `src/server/send-back.ts`; UI `src/features/booking/send-back-section.tsx` (`SendBackSection`, `useSendBackOffer`), `send-back-hooks.ts` (`useSentBackItems`, `useSendBackMutations`), `sent-back-pill.tsx`, `resubmit-screen.tsx`. Routes in §6.
- **Who and when.** Anyone who can edit the task, from the panel (under the description) or the task menu (Send back, and Recall send back while it waits; a locked row keeps its menu). `sendBackRefusal` allows only a task booked through the form, top-level, not archived, whose status is neither done nor in progress.
- **Sending.** A note of 1–2,000 characters. The link is `/<ws>/booking/r/<token>`, 32 random `[a-z0-9]`, works once and runs out after 14 days (`SEND_BACK_DAYS`). The status moves to the board's Waiting label when it has one. **No update is posted** (v0.170.0): the activity `BOOKING_SENT_BACK` carries the note in `metadata.summary` (first 280 characters), and the journey shows every round. If that activity can't be written the send-back is cancelled again. Recall logs `BOOKING_SEND_BACK_CANCELLED`, also without an update, and restores the status.
- **One at a time.** The partial unique index `booking_sendbacks_one_open` keeps one open per task. The service checks first (`ALREADY_WAITING`); a race that loses at the index gets Postgres 23505, which the Supabase repository maps to `RefusedError(ALREADY_WAITING)`: 409 (v0.169.0).
- **While it waits.** The task is locked (`ItemEditScope`, `useItemSentBack`) except for updates and Recall. Board, cards and every Portal view show a **Sent back** chip (`sent-back-chip`) in place of the status. A send-back bumps the workspace revision (0158 adds `booking_sendbacks` to `note_dashboard_statement`).
- **The requester's side.** `open(token)` returns today's form, the stored request as prefill (a service the form no longer offers is cleared), the note, who asked and the expiry. A booking made before v0.168 has no stored request and opens empty.
- **Resubmitting.** The form must change: `changedParts(before, after)` empty throws `NOTHING_CHANGED` (409), and the wizard checks the same before sending (v0.170.0). The send-back is claimed first (`claimResubmission`, a second press gets "already answered"); then only values whose answer moved are rewritten (`sameJson` ignores jsonb key order), the brief always, the title and the description only while it is still the booking's, new asset lines are added by name (dropped ones stay), `booking_requests` is replaced, and one update says what changed and mentions the sender. `BOOKING_RESUBMITTED` is logged and the status put back. A failure releases the claim. The requester's reply is posted with every "@" quieted by a word joiner (`quietMentions`), so it mentions nobody, `@all` included (v0.173.5); a passed Needed by is kept unless the requester changes it.
- **Data.** `booking_requests` (service role only: it holds the requester's email) and `booking_sendbacks` (0158). Policy 0040: send-backs readable by people who can edit the task (`coalesce(private.can_edit_item(item_id), false)`); nobody's session writes either table.

![Sent back chip on the board](public/guide/sent-back-row.webp)

![The requester's form with the team's note](public/guide/resubmit-form.webp)

### Reset booking (v0.173)

- **What.** A booked task still on Task Allocation is put back exactly as booked: name (the request's title), description (`describeBooking`, written with `notify: false`), the brief, every column (the booked value from `mapBookingToColumns`, else empty; a status falls back to the board's default label), and its asset lines (removed and re-added unless untouched). Subitems are deleted; updates and history stay. It cannot be undone.
- **Where.** Reset booking above Archive in the row menu and the panel's menu (`useResetBooking`, `src/features/booking/reset-booking.tsx`), offered to editors of a booked, top-level, unarchived task on Task Allocation that isn't sent back; a destructive confirm first.
- **How.** `POST /api/booking-reset` (§6), because the stored request (`booking_requests`) is service-role only. `BookingSendBackService.reset` refuses a task not booked through the form or a subitem, one off Task Allocation, an archived one, one waiting on its requester, and one booked before answers were kept (v0.168). `withExclusiveLock` (`src/server/advisory-lock.ts`: `pg_try_advisory_xact_lock(hashtext(name))` in a transaction on `SUPABASE_DB_URL`) makes a second reset meanwhile a 409.

### Task link on the receipt (v0.169.0 → v0.191.0)

Since v0.191.0 the receipt's task link is a second address for the task's own share (`item_shares`): one setting per task.

- **The address.** `/<ws>/booking/t/<itemId>.<signature>`: 40 hex characters of HMAC-SHA256 of the task id (`src/domain/booking/task-link.ts`, `hmacHex`), signed by `serverTaskLinkSigner()` (`src/server/task-link-signer.ts`): `BOOKING_LINK_SECRET` when set, else one derived from `SUPABASE_SERVICE_ROLE_KEY`; without both the route answers 503. The local demo signs with its own constant. The signature only proves the address was made by the app; the share decides whether it opens.
- **Made by the booking.** When the live form's `review.shareTaskLink` is on, `BookingService` calls `taskLinks.shareForBooking` → `ItemShareService.shareForBooking` after the task is written: an existing share takes `receipt_link = true` and keeps its settings; otherwise a share is made on, PUBLIC, no end date, no password, with `from_booking` and `receipt_link` set (0165). If that fails the booking still stands and the receipt has no link. The form switch is read **only at booking time**.
- **Opening** (`BookingTaskLinkService.admit`, `src/services/booking-task-link-service.ts`), in order: the signature in constant time; a task that exists, was booked (`bookedVia`) and is top-level (archived still opens); a share exists ("Sharing is switched off for this request."); `receiptLink` is still set, else "This link has been replaced. Ask the team for the new one."; the share is enabled and not past its end date; a Workspace-only (PRIVATE) share or one with a password answers `{handover: /share/item/<token>}`, and `TaskLinkScreen` replaces the address with the share's own page, which asks for the sign-in or password. Otherwise `readPublicItem` serves the task (§13).
- **The team's side.** The task's Share dialog shows the receipt's address as the link (`ShareItemDialog`, one panel since v0.191.0, note `share-receipt-note`), read through `GET /api/booking-link-for/<id>` (`staffTaskLink`, editors only). **New link** gives the share a new token and clears `receipt_link`, retiring the receipt address. **Stop sharing** on a receipt share only switches it off (`enabled: false`), so switching it on reopens the requester's link; other shares are deleted. The panel shows a booked task as Shared like any other.
- **Turning the form's switch off** (`ReviewPane`, `editor-share-task-link`) affects new bookings. It asks "Switch off links already given?" (`ReceiptLinksOffPrompt`, `src/features/booking/editor/receipt-links-prompt.tsx`): "Switch them off" runs at once, before publishing, and disables every enabled receipt share on the workspace's booked top-level tasks the admin's session may change (`ItemShareService.switchOffReceiptLinks`); "Keep them" leaves them.
- **Backfill.** 0165 gave every booked top-level task in a workspace whose live form had the switch on a share (on, PUBLIC) or marked its existing share `receipt_link`, so no link already handed out stopped working.
- **Where it shows.** The receipt and the send-back receipt (`BookingService.taskLinkFor`, null once the receipt address is retired; `booking-task-link-*` test ids). Some doc comments in `booking-service.ts`, `src/server/task-link.ts` and `src/domain/booking/task-link.ts` still describe the pre-v0.191 rule that the form switch decides at open time; the code above is what runs.

### Limits and retry boundaries

- **`bookingRequestSchema` limits:**
  - name 2–120; email ≤200; title 3–200; brief ≤20k;
  - ≤50 deliverables; quantity 1–9999; spec ≤500; ≤20 asset types;
  - text answers ≤10k; choices ≤40.
- **Portal submissions** use a key (8–100 characters, unique per portal). The flow is claim → book → complete:
  - the same key with the same content replays the receipt;
  - different content, or a claim still pending, gives 409;
  - a failure releases the claim, but does not roll back a task already created.
  - Department isn't part of the content hash (F-162).
- **Retries are idempotent** (v0.149.6): the same item id within an hour, already booked in the workspace, returns the first receipt; the submission hash covers the requester, department, service, work types, link, every answer and each asset line, so a reused key with a different booking is refused. Due dates must be real days. If the asset lines fail, the new task is deleted so a retry makes one whole booking (was F-158).
- **Refusals** from `BookingService` (unlisted department, removed service, missing answer) are `RefusedError` and reach callers as 409 with their message (was F-113).
- **Anonymous booking has no rate limit.**

## 13. Board and task sharing

- **Board shares.**
  - A board has at most one share: a 22-character token, enabled flag, PUBLIC/PRIVATE access, optional expiry date and salted password (`salt:hash`, one SHA-256 round).
  - New links default to PRIVATE, which means a signed-in active member of the workspace.
  - Expiry is inclusive (`expiresAt < today` refuses). Disabling keeps the token; regenerating replaces it.
- **The board payload:**
  - metadata, groups, **columns that aren't removed** (their values filtered on the server too), active items, values, scoped assets and comments;
  - up to 200 board activities (the journey uses them);
  - referenced people as `toPublicUser()` (id, name, avatar; everything else blank).
  - It doesn't redact what people type into descriptions, cells or Updates.
- **Task shares** (`/share/item/<token>`) carry (`readPublicItem`, `src/services/item-share-service.ts`):
  - the task, its direct subitems and their values;
  - scoped assets and comments, and up to 100 activities (`ITEM_ACTIVITY_LIMIT`). Since v0.188.1 these are the task's whole history, moves between boards included (`publicActivities(…, { boardMoves: true })` in `board-share-service.ts`); a board's link still leaves other boards out;
  - only the people an update names by name: each comment's `mentionUserIds` is cut to `extractMentions` of its body, so a stored `@all` audience doesn't travel (v0.173.5);
  - the board's metadata, groups and columns — no links and no siblings.
  - An archived task can't be opened this way (its task link can).
- **A booked task's share** (0165): `item_shares.from_booking` marks a share the booking made; `receipt_link` says the receipt's address opens it too, until New link clears it (§12).
- **Refresh.** Share pages poll every 4 s (`SHARE_REFRESH_MS`) while visible, and on focus. Since v0.103.8 each poll is admitted first (link live, expiry, password, private-link sign-in, task not archived) and then answered `{ unchanged, revision }` when the workspace revision plus the link's own state hasn't moved; `HttpShareTransport`/`HttpItemShareTransport` hold the last payload (latest 8). Admission runs on every poll.
- **Who sees the link rows.** Share rows (token, password hash) are readable by board managers only; dashboard shares by admins (p0033). The dialog's switch reads "Link is on/off"; there is no address row before the first link.
- **What is left out** (v0.149.3): archived tasks and their deliverables, cross-board moves, seat changes and removed-column history. An archived board, or a subitem whose task is archived, refuses its link.

### The shared task page (v0.170.0)

![Shared task page with its menu open](public/guide/task-link-page.webp)

- **One page for both links.** Share by link (`/share/item/<token>`, `shared-item-page.tsx`) and a booking's task link (`/<ws>/booking/t/<token>`, `TaskLinkScreen`) both render `SharedItemScreen` (`src/features/share/shared-item-screen.tsx`) in the pop-up's layout: the card on the left, the columns on the right. Share by link still refuses an archived task; the task link opens one.
- **Its … menu** (`src/features/items/shared-panel-menu.tsx`, `SharedTaskMenuProvider`): Copy link; Task journey (v0.188.1, from the payload's activities); Open in its board (its archive once archived); Open in the portal; Show hidden columns, on that page only. Nothing there is saved back to the board.
- **Where it opens** is worked out once per visit, on the server, by `ItemOpeningsService.for` (`src/services/item-openings-service.ts`) through `/api/share/item/<token>/openings` (POST, password in the body) or `/api/booking-link/<token>/openings` (GET):
  - **board**: only when the caller sends a bearer and their own session can read the board. `boardSightOf(jwt)` in `src/server/share.ts` builds an anon-key client carrying that JWT, so RLS answers, not the service role. Never for an archived board.
  - **portal**: while the portal is open and shows the task (`StakeholderPortalService.showsItem`); live top-level tasks only.
  - The local demo answers for its one user (`async () => true`).
- **Readers see less.** No allocation hint and no empty Linked items section on this page, nor for read-only viewers of a board. A switched-off task link says so in plain words.

## 13b. Workspace dashboard

![Dashboard](public/guide/dashboard.webp)

Two tabs since v0.194.0, Overview and **Workload** (remembered in `streamline.dashboard.tab`; Workload is described under "Current workload" below). Overview is one scrolling report (`DashboardBody`): headline figures, the year comparison and mix, current operations (a 2×2 grid beside Asset types) and asset types, named workload, then flow. Every panel has a ? explaining what it shows and what it means for the team (`help.ts`). Requests in, the team/department comparison and Per-person figures were removed on 2026-09-27.

### Snapshot and reporting contracts

`DashboardService.loadSnapshot()` reads the active boards the reader can see, with groups, columns (removed ones included), items (archived ones included), values and assets, plus output rates, teams, users, departments and links. `analytics.ts` builds the facts and `metrics.ts` the reporting contracts. The rules that decide what counts:

- **What counts as delivery.** A delivery task is top-level work outside Task Allocation. Intake items are requests, not delivery. Linked copies count once.
- **Archiving.** Archived items count in history; archived boards drop out entirely.
- **Asset units.** A line with no quantity counts as 1.
- **Departments.** Work is attributed from the STAKEHOLDER cell through the department registry, then requester hints, else Unknown.
- **Periods** are matched day ranges. The default is created-date year to date against the same span last year.
- **Comparisons.**
  - Missing history reads "Unavailable".
  - A base under 5 shows the difference but no percentage (`MIN_PERCENT_BASE`, v0.46.1).
  - A zero base shows "no % comparison".
- **Not reportable.** Nothing records an original deadline: on time is measured against the due date as it stands.

### Flow (v0.59.0)

The bottom of the page: Turnaround, On time and Sent back stacked in a column to the left of In and out (`views/flow-section.tsx`, `flow.ts`). Time in each status was removed on 2026-09-27; the stretches (`flow.spans`) are still built.

- **Source.** The snapshot carries `statusChanges`: every ITEM_COLUMN_VALUE_UPDATED on a STATUS column, trimmed to item, time, column name, from and to labels (`activities.listStatusChanges`, paged; about 1,100 rows, ~120 KB, on 2026-09-27). The public payload lists the fields one by one.
- **Per task** (`TaskFact.flow`): `finishedAt` is the last move into a done label, else the old `completedAt`; `spans` are the stretches in each status, read against the board's labels by name; `sentBack` is each move out of Done into an open status, or from a review-like label (review, approval, feedback, proof, sign-off) back to progress or the default label. Only the board's status role column is read.
- **Dating.** Everything is dated by `finishedAt`, not by the page's basis. The team filter applies. `completedAt`, and every figure above the flow section, is unchanged.
- **Figures.** Turnaround is the median of made to done. On time is the share of finished work with a due date done by it. Sent back is the share of finished work that went back at least once. In and out counts tasks made against tasks finished, by week for a period of 100 days or less, otherwise by month.

### Effort, workload and rates

- **Measures.** The page measures Tasks, Asset units or Effort. Effort appears only when output rates exist.
- **Rates** live in `workspaces.asset_rates` and are edited in Settings → Asset types as `{qty, every, per}`, with an 8-hour day and a 5-day week.
- **Workload** (the Overview's named workload panel, not the gauge) shows each person split by department, over 2, 4 or 8 weeks. A task with several people counts once for each of them. Names in it hover and open profiles (`PersonName`).

### Presentation (v0.32–v0.46)

- **Motion.** Motion waits for load and a visible tab (`DashboardReveal`): shapes grow in and big figures count up. Reduced motion shows everything at rest.
- **Thin data.** Every panel says when there's nothing yet ("No {unit} in {period} yet.").
- **Scales.** Chart scales count in whole numbers.
- **Links.** On the signed-in page, names open profiles and team pages, and a department narrows the workload panel.
- **Preferences** are stored in `streamline.dashboard.v2`, keyed `<user>:<workspace>`. The settings menu hides panels (`PANEL_IDS`).

### PDF export (v0.62.0)

Export PDF in the dashboard header (`export-button.tsx`, `export-pdf.ts`). It draws every panel again with jsPDF as vector shapes and text from the same view props and analytics calls, not screenshots, so the report cannot disagree with the screen and ignores the reader's theme. It uses A4 landscape in RMIT navy `#000054` and red `#e61e2a`.

- **Cover:** the period, measure, basis, teams, a timestamp in the business timezone and who generated it, a contents list with page numbers, and five at-a-glance figures.
- **Panels:** each is drawn beside its four-part explanation from `help.ts`. Wide panels (asset types, workload, the matrix, in and out) sit across the page with the explanation in four columns.
- **Footer:** on every page, with the timestamp and page n of N.
- **File name:** `dashboard-<slug>-YYYY-MM-DD-HHmm.pdf`.
- **Font:** Helvetica is WinAnsi only, so `pdfSafe` turns arrows and minus signs into ASCII and strips accents it cannot print.
- **RMIT logo:** not in the repo. It is drawn from `public/brand/rmit-logo.png` if that file exists.
- **Tests:** `tests/unit/dashboard-export.test.ts` builds the report from the seeded workspace; set `EXPORT_PDF=<path>` to write it out.
- **Screenshot export dropped:** a first version captured the page with html-to-image. It was dropped because that library copies no computed styles into SVG children, so Tailwind fill classes came out black, and it waits on animation frames, so it hangs in a background tab.

### Freshness and the public link

| Surface | Refresh | Notes |
| --- | --- | --- |
| In-app dashboard | Every 60 s, **visible only**; on focus | Realtime on 10 tables, coalesced over 2 s, at most once every 20 s. Tag-gated since v0.199.0 (below) |
| Profile and team page workload (v0.197.0) | Every 60 s while visible; on focus; at once after an asset edit | Own focused read (`?person=` / `?team=`), trimmed by `workloadOnly`; a Live badge; tag-gated |
| Hover card's small gauge | Read once when the card opens, kept 60 s | Same person read, no polling; tag-gated |
| Public link `/dashboard/<token>` | Every 60 s, **including background tabs** | Revision-gated since v0.94.3: `{ unchanged }` (85 B) unless the workspace changed, else the full snapshot (MBs) |

The public link is one per workspace, managed by admins, with an optional password and expiry. `publicDashboardSnapshot()` strips from what it sends:

- descriptions and covers;
- asset notes and links;
- emails and job titles;
- every TEXT value except department-like columns;
- LONG_TEXT, LINK and DEPENDENCY values.

Named workload stays.

**Tag-gated signed-in reads** (v0.199.0). The four signed-in reads above send `?rev=<tag>` of the snapshot they hold (§6). The server's tag (`dashboardTag` in `src/server/workspace-dashboard.ts`) is the workspace revision (0109) plus a hash of what the revision does not see: team membership, the reader's role and board seats, the focus and the build. When it matches, the answer is `{ unchanged, revision }` (86 B in about 35 ms on the stack, against 3.9 MB for the whole dashboard) and `DashboardService.loadForViewer({ …, previous })` hands back the snapshot it already had, the same object, so nothing downstream is worked out again; an `unchanged` for a tag it did not send throws. The hooks (`useDashboardSnapshot` in `src/features/dashboard/hooks.ts`, `usePersonWorkload`/`useTeamWorkload` in `src/features/workload/hooks.ts`) go through `readWithKeptCopy` (`src/features/dashboard/snapshot-cache.ts`): the copy in the query cache, else the one kept in IndexedDB `streamline-snapshots` under `<viewer>|<workspace>|all`, `|person:<id>` or `|team:<id>`, so a reload or a new tab only asks for the tag. Only reads that carry a tag are kept (the local provider always reads in full); copies older than 7 days are ignored; `clearKeptSnapshots` runs on sign-out (`auth-context.tsx`). Every call is best-effort: blocked storage only means a full read. Tested in `tests/unit/dashboard-revision-read.test.ts`.

### Workspace revisions (0109, 0116, 0117, 0150)

- `public.workspace_revisions` holds one counter per workspace. Statement-level triggers on every table the dashboard, portal and shares read note the touched workspaces in `private.workspace_revision_pending`; a deferred constraint trigger bumps them at commit, in id order (no deadlocks). The function is `private.note_dashboard_statement`, re-created whenever a table joins (portal tables and comments 0116, every board activity 0117, `comment_pins` 0150, `booking_sendbacks` 0158, the three calendar tables 0162).
- **Rule:** a new table any of those snapshots reads needs a revision trigger, or pages stay stale.
- Snapshot restore (triggers off) calls `private.bump_all_workspace_revisions()`; the rehearsal expects that table to change.

### Drill amounts (v0.145)

A drill can carry a `DrillAmount` (unit plus a per-task map): the task list gains an Hours or Units column after Task, totals it and opens sorted by it. `amountOfLines` sums a figure's own deliverable lines; `amountOfTasks` takes whole tasks at the page's `valueOf`.

### Since v0.153

- **Per person, per department** (v0.158.1): every figure in the matrix is a button (Enter or Space) that opens the tasks behind it through `useDrill`; a dash opens nothing, and the shared dashboard keeps plain cells.
- **Opening a task** from a drill list: an "Open in new tab" switch after Sort, remembered per browser (v0.161.0). On, `window.open` with `noopener` on its board with `?item=`; off, the same tab.
- **The year day by day** (v0.159): under the month chart, one panel "<measure> by month and day"; each month a block of week columns lined up from the chart's own geometry. Since v0.159.1 days count tasks started only, on the red scale (`activityThresholds`, `src/features/dashboard/activity.ts`). Hover a month to light its days; click a day for its tasks. The PDF has it too.
- **T-shirt sizes** (`sizeMix`, with No size) join By team, By department and Priority, on screen and in the PDF.
- **Removed:** Aging work and Departments (v0.159.0).
- **Days in the reader's timezone** (v0.159.2): `localDateOf` (`src/features/dashboard/local-date.ts`, which also holds `BUSINESS_TIMEZONE`) turns every stored timestamp into a day in the page's timezone; plain dates are left alone. Before, work made between midnight and 7 am in Vietnam counted on the day before.
- **A board with no columns** no longer breaks the dashboard (v0.156.1).

### Production time and Waiting (v0.177)

- **Beside Turnaround** (`flow-section.tsx`, `dashboard-production`; the PDF too): Production time is the median of start → done, Waiting the median of booked (or made) → start, over tasks finished in the period, with a comparison and splits by team and department (`productionDays`, `waitingDays`, `medianProduction`, `medianWaiting` in `src/features/dashboard/flow.ts`).
- **The start** is `productionStart()` (`src/domain/board/date-sync.ts`): the Timeline's start, else Start day, else the day the task reached a team (`allocated_at`), else the day it was booked or made. `analytics.ts` puts it on `TaskFact.productionStart`.
- **Whole days.** `dayGap` counts calendar days, never below 0; `formatWholeDays` shows under a day as "0 d" (v0.177.1). Help topics `production` and `waiting` in `help.ts`.

### Current workload (v0.194 → v0.199)

How full a team or a person is right now: the hours of open work falling in the next working days against the hours their people have in them, as a fill (a percentage) and a level. The domain is pure (`src/domain/workload/workload-gauge.ts`); the inputs are built from the dashboard's own facts (`src/features/workload/workload-data.ts`), so every surface gives the same figure.

- **Where it shows.** The dashboard's Workload tab (`CurrentWorkloadPanel`, `src/features/workload/workload-panel.tsx`): one chart of every team (its icon) or member (`WorkloadCompare`), Teams / Members switch, fullest first (it takes a `teamIds` filter, passed as null, so every team shows); a row opens its gauge card in `WorkloadSubjectDialog` with the team's members or the person's teams (v0.215.0); signed-in only, never on the public link. Under it, `WorkloadSection` (Who is carrying what, Per person, per department). Team pages (`TeamWorkload`, `team-workload.tsx`, v0.196.0). Profiles (`ProfileWorkload` in `profile-page.tsx`, active non-guest members). Hover cards (`PersonCardWorkload` in `person-card.tsx`: `MiniGauge`, level, fill and task count). Cards are `WorkloadGaugeCard` (`workload-gauge-view.tsx`): `GaugeArc`, the percentage above the level (Busy in yellow), `WorkloadBreakdown` by bucket, and the history line (`workload-history-line.tsx`). The Hours available row and the card subtitles (team pages, the Workload tab by team and by member) show hours left against hours available in whole hours, "55/148 h", and "−38/120 h" in red when the load is over (`HoursLeft`, `hoursLeftText`, the exact figure on hover; v0.199.1). The arc fills, figures count up (`use-rise.ts`) and the bars and line draw in, except with reduced motion. Loading is `WorkloadGaugeSkeleton`.
- **Levels.** `idle`, `light`, `steady`, `busy`, `stretched`, `overloaded` (`WORKLOAD_LEVELS`). `WorkloadBounds` holds five starts (Light → Overloaded) as percentages; `workloadLevelOf` picks the highest start reached. Defaults (`DEFAULT_WORKLOAD_SETTINGS`): teams 10/50/80/100/115, people 10/40/75/95/120, window 10 working days (choices 5, 10, 15, 20). Also `away` (no hours available) and `unknown` (work in the window but none with an estimate).
- **Settings → Workload** (`WorkloadSettingsSection`, `src/features/workspace/workload-section.tsx`; admins edit, `canManageWorkspace`; others read). One bar per group, dragged or typed (1–500 %, each above the one before, `workloadBoundsProblem`), the window, Reset. Stored in `workspaces.workload_levels` (0166) and read with `normaliseWorkloadSettings`: anything missing or out of order falls back to the defaults, and four starts saved before Idle existed keep their places with the default Idle below.
- **Hours of a task** (`workloadTasksFrom`). A task with any asset lines is counted by its lines: each open line whose type has a rate is a `WorkloadPart` with its own hours (units × the type's hours a unit from `workspaces.asset_rates`), its own due date (else the task's) and its own people (else the task's owners). All lines done: 0 h. Open lines but none rated: one "No rates" part with no estimate. Only a task with **no asset lines at all** is sized from its Size (the middle of the size's span, `spanHours`), as one part (v0.198.0; before, a Size stood in for unrated assets). Otherwise "No estimate". Done, intake (Task Allocation) and archived tasks are left out; subtasks are part of their task's work.
- **The window and spreading** (v0.195.0). `windowEnd(calendar, today, days)` counts working days (holidays skipped). For each part: no due date → **No date**, listed but not counted; due before today → **Overdue**, counted in full; otherwise its hours are spread evenly over the working days from its start to its due date and the window takes its share (`inWindow`). The start is today when the task is under way (In progress or Stuck) or its start is past or after the part's due date, else the task's start (Timeline start, else Start day); a part that starts after the window is left out. Buckets: Overdue, In progress, Scheduled, No date, No estimate (`WORKLOAD_BUCKET_LABELS`).
- **Whose share.** A person's part is split equally among its owners who are members (`personShare`: guests and people gone take nothing). A team's part follows the people doing it (`teamShareOf`, v0.197.0): someone in the board's team counts for it; someone outside counts for their own teams, split across them by their weights; no owner, or only people in no team, stays with the board's team. On a team's own boards, hours that go to other teams are summed in `gauge.elsewhere` and shown as one line in the list. Leave days on a team card take the same share as the hours.
- **Capacity** (v0.196.0). `workloadPeopleFrom`: active, non-guest, not deactivated members, with their teams (archived teams and the built-in Admin team left out, `workloadTeams`). Each person's week is `weeklyWorkHours(user)`: five days of the span of their profile's work hours, 9 to 5 when unset, the same in every workspace. Per day `dayCapacity` (`src/domain/calendar/calendar.ts`) takes off weekends, holidays, closures and their leave (`workingShare`, so half days count half). A person in more than one team gives each the hours they spend on its work (their counted work on its boards, plus its part of their work elsewhere) and an equal share of their spare hours; past full, their hours follow their work (`teamWeightsOf`, `weightOf`, `TeamWeights.hours`; equal with no work), so a team is about as full as the people doing its work; the history does the same period by period (v0.215.2). Before v0.215.2 the split was equal, which let a team read Stretched while every member read Steady.
- **Linked sets.** The facts fold a linked set into one task: its earliest live copy on a team board stands for it (an intake copy only when there is no other; a live copy before an archived one, v0.195.1), and the people on every team copy are its owners (`collapseLinked` in `src/features/dashboard/analytics.ts`).
- **History.** `workloadHistory` over `workloadPeriods(today, "week" | "month", 12)`: the last 12 weeks (Monday to Sunday) or 12 months, the current one last. Every task, done or not (archived too), each part's hours spread from the start to its due date; work without a due date or estimate has no place in the past. Status history isn't read: it is what was planned for each period. The Weekly / Monthly choice is kept in `streamline.workload.history`.
- **The list behind a card** (`WorkloadDetailDialog`). Every figure opens it. Since v0.198.1 it has the dashboard task list's layout, reusing `AMOUNT_CELL`, `AMOUNT_HOVER` and `Segmented` from `src/features/dashboard/drill/task-list-dialog.tsx`: a header with the totals, a Tasks / People switch, a search, one filter per bucket and a sort, a table with the hours in the tinted column and the gauge's own total at the foot. Tasks show ticket, task and where its hours come from (`sourceText`), hours, how they were worked out ("48 h × 1/2 × 77% in window"), bucket, people and dates; a row opens the task. People show hours, the full window, and leave and closures.
- **Reads.** The dashboard tab works from the dashboard's whole snapshot (§13b above). Profiles, hover cards and team pages read only what they need: `usePersonWorkload(userId, { live })` and `useTeamWorkload(teamId)` (`src/features/workload/hooks.ts`) call `DashboardService.loadForViewer(…, focus)` under the dashboard's query key plus `"person"`/`"team"`, so whatever refreshes the dashboard refreshes them. On Supabase that is `/api/workspace-dashboard/<slug>?person=` / `?team=` (§6) → `loadViewerDashboard` → `loadPersonDashboardSnapshot` (cells naming the person, read with `listValuesNamingUser(…, { direct: true })` because `values_naming_user` finds nothing for the service role, plus their asset lines through `listAssignedTo`) or `loadTeamDashboardSnapshot` (every task on the team's boards and everything its people are on). Both pass through `loadItemsDashboardSnapshot`, which adds every linked copy (`linkedClosure`) so sets fold exactly as in the whole read, then `workloadOnly` (`src/services/workload-snapshot.ts`, v0.198.2) trims it: no subtasks; no done tasks whose every date (and every line's) is older than 13 months, a linked set only as a whole; only STATUS, DATE, TIMELINE, START_DATE, SIZE and PERSON cells; asset lines without notes, links, block names or sheet ids, tasks without descriptions or covers. A team read went from 1,321 KB to 741 KB on the stack. The profile and team cards refresh every minute while visible (`LIVE_QUERY`) and show Live; `asset-hooks.ts` invalidates the person and team reads after an asset edit (not the whole dashboard). Since v0.199.0 each of these reads, like the dashboard's, sends its tag and is answered `unchanged` when nothing it depends on has moved (Freshness above).
- **Checked.** A read-only audit recomputed every gauge, history point and focused read from raw rows (0 problems on the stack and on live Contents). Tests: `tests/unit/workload-gauge.test.ts`, `workload-data.test.ts`, `workload-snapshot.test.ts` (the gauge and history equal with and without the trim), `work-hours-capacity.test.ts`; `tests/e2e/workload-gauge.spec.ts` (profile, dashboard and hover card agree; every list adds up; Settings refuses bad ranges and saves); `tests/e2e/workload-live-supabase.spec.ts` (stack only: one person has a team page open, another moves one of the team's asset lines into the window, and the gauge changes without a reload; the task's deadline held).

## 13c. The Portal

![The Portal as guests see it](public/guide/guest-portal.webp)

Called the **Portal** in the UI since v0.190.0 (it was the Guest portal from v0.159, the stakeholder portal before); the code keeps `StakeholderPortalService`, `department_portals` and `src/features/portal/*`. Its address is `/<ws>/portal` since v0.156 (§12). Guests (anyone not an active non-guest member of the workspace) see what this section describes from "Gate" on; members get the views under "Members: Requests and All work".

### One workspace link

![Portal and Booking settings](public/guide/portal-booking.webp)

- One `department_portals` row per workspace with `department_id` null (0037), created switched off, with a 32-character token.
- Old per-department links answer "This link has been replaced". Portal pages set noindex and no-referrer.
- **Portal and Booking** (v0.102 onward) is two cards side by side, **Portal** and **Booking form**, each with its own on/off switch (independent since v0.144: a closed portal can still take bookings, and an open one can show "Booking turned off"), a gear, Open and Copy link. "New link" sits in each card's settings and changes both links (one address). An existing password can be removed from the Portal card; there is no setter on the page any more. The Booking card shows the current published form.
- **Members** see the cards read-only (Open, Copy link, settings listed as words, Book a task) through `portal_link_for_member()` (0118), which never returns the password hash; guests see "managed by workspace admins". The Portal card's Open goes to All work for those who have it (`routes.portalAllWork`).
- **Settings dialogs** (`portal-portal-settings`, `portal-booking-settings`) edit a draft. Save writes every change in one call; Discard resets; closing with unsaved changes asks first.
- **Portal settings:**
  - team name (≤60), opening view, **default range** (1w/2w/1m/3m/6m, 0058), default theme and whether visitors may switch it;
  - the columns shown; figures; the boards' own groups (`show_item_groups`, off by default).
- **Booking settings:**
  - accept bookings; theme and switch;
  - headline (≤80) and lead (≤240) for the portal booking page;
  - the sign-in offer;
  - **interface size 80–150%** and whether visitors may change it (0060/0061).
- The portal `description` field is stored but has no UI (F-166).

### Gate

`StakeholderPortalService.resolve()` checks, in order:

1. the token's shape;
2. that it is the unified row;
3. that the link is enabled;
4. the credential version (password changes and New link bump it);
5. the password: PBKDF2-SHA256, 210,000 iterations, 16-byte salt, verified on every call.

A wrong password is 401; other refusals are 404; submission conflicts are 409.

### Departments and publication scope

- `stakeholder_departments` keeps durable ids through renames, via `reconcileDepartments` and the editor's rename map.
  - A removed department is disabled, never deleted. Re-adding its name makes a new one.
  - Settings → Departments is the only editing surface: ≤60 entries, names ≤40 characters.
- `scopeWithItems()` publishes unarchived top-level tasks that either:
  - carry a STAKEHOLDER value (read by column type; the label wins for attribution); or
  - have portal provenance.

  Linked candidates collapse to one.
- Department and range choices filter; they are not authorisation.

### Board presentation

- The portal renders as the app's own read-only board, with all 6 views. Its columns:
  - Requested; Department (only with All and more than one department);
  - Status, Priority, PIC, Due date;
  - then Timeline, Assets recap, Asset type and Brief where there is data.
  - The Brief row keeps its headings (`portalBriefMarkdown`).
- **Always withheld:** descriptions, requester contacts and profile details, asset notes and links.
- **Published:** update threads (without mention metadata) and the task journey.
- **Awaiting banner:** "Waiting for allocation · With {team}".
- **Header and toolbar:**
  - department picker (lists only departments with work, plus All); range picker (with an all-time warning); group by board/status/department; status order (`streamline.portal-status-order:<token>`);
  - Book a task; theme; staff sign-in.

### Ranges, search, refresh and theme

- **URL parameters:**
  - `?range` defaults to the link's own default, then 3 months;
  - search widens the range to all time;
  - `?task` opens a task from the current payload only, so a request outside the range shows "Item not found" (F-163).
- **Refresh.** The board polls every 4 s while visible and refetches on focus. It also polls on the booking page, because it supplies the department list. Since v0.103.7 the route reads the workspace revision after the gate and answers `{ unchanged, revision, servedAt }` when it matches (hour, viewer, scope and credential version folded in); the gate still runs every time. This took an open portal from ~21,600 full reads a day to near nothing.
- **Theme.**
  - The link's theme beats the visitor's app theme.
  - A visitor's own choice is stored per token and page (`streamline.portal-theme:<token>:<board|booking>` as `{theme, over}`) and lapses when the team changes the link's setting.
  - The theme is applied to `<html>` while the page is mounted; the app theme returns on leaving.
- **Booking size.** A visitor's size is stored in `streamline.portal-scale:<token>` as `{scale, over}`.

### Booking from the portal

1. The wizard offers every ACTIVE department on the list.
2. On submit, the page sends the department's id when its filters have one.
3. **Since v0.49.1** it sends null otherwise, and the service finds the department on the list by the request's name (`departmentNamed`).
   - Before that, every department with no work yet — so every department after a wipe — failed with "Pick which department this is for." (F-101).
4. Either way the server checks the department is ACTIVE and writes its name over whatever the body said.
5. When the workspace isn't taking requests, `/portal/<token>/book` shows **BookingClosed** before any password: the team's heading (≤80) and rich-text message (≤2000 characters of markup, 0130/0131), edited in Booking form settings → "When not taking requests", with "See requests in the portal" while the portal is open. The service still refuses a submission.

### Portal additions since v0.101

- **Columns:** every column switched on in Portal settings is drawn; the brief comes from the task's Brief column, else the booking's public brief; people carry a public avatar link and a name only.
- **Team filter** (`?team=<uuid>`, in the scope and revision key): teams whose boards hold the portal's requests, with counts; the Admin team is not offered.
- **`ViewControls`** (`src/components/shared/view-controls.tsx`): a Light/Dark pill and a − size + control on the portal, booking pages, shares and the shared dashboard; the size is kept per browser (`useVisitorScale`), zoom through `data-page-zoom` on `<html>`. The link's theme still beats the app's on portal pages.
- **Branding:** RMIT's logo leads the portal top bar and the shared pages (`SharedHeaderEnd`); the Streamline mark is small.
- **Settings words:** "Left panel heading" and "Left panel text" are the words beside the portal's booking form.

### Portal additions since v0.153

- **Short links** (v0.156): `/<ws>/portal` finds the token through `GET /api/portal-link/<slug>` (making the portal row on a first visit) and opens the existing portal screens. "New link" is gone from the cards.
- **Group by team** (v0.158): each row's team travels as `teamOfItem` (from the scope entries; null while on Task Allocation); a hidden Team list column built in the browser (`withTeamColumn`, `portal-grouping.ts`) gives Kanban lanes by team.
- **Loading** shows a skeleton in the board's shape (`PortalBoardSkeleton`).
- **Sent back** shows in place of a task's status while it waits on its requester (§12).
- **Pop-up and Sort / Filter** as on boards (v0.166, §11).
- **Home** has one Portal card and the Booking form card since v0.190.0 (`PortalLinks`, `src/features/portal/portal-links.tsx`): "Requests and all work." opening All work for admins and allocators, else "Departments see their work." opening Requests; Copy link copies the guests' link. It shows while the portal serves someone (`allWork` or the guest switch on).

### Members: Requests and All work (v0.190.0 → v0.190.2)

![All work](public/guide/internal-portal.webp)

- **Who is a member here.** `WorkspacePortalPage` (`short-links.tsx`) asks `usePortalAudience(slug, asGuest)` (`src/features/portal/portal-audience.ts`): "member" only for an ACTIVE seat in this workspace whose role isn't GUEST; "guest" when signed out, for a guest or inactive seat, on a failed read, with `?as=guest`, and always on `/<ws>/booking`. It shows a skeleton until both the token and the audience are known, so a member never sees the guest view first. This only picks the screen; the server and RLS decide what is read.
- **The member screen.** `MemberPortal` (`src/features/portal/member-portal.tsx`) inside `MemberProviders` (`src/features/workspace/member-providers.tsx`: the workspace, person cards and the leave-intake and date-sync confirms; the app shell uses it too), with no app shell around it. `MemberPortalBar` (`portal-member-bar`): back to the workspace, the Requests / All work switch (instant tooltips "Booked tasks only, as guests see them" / "Every task on the boards you can see, booked or not"), and **View as guest** (opens `?as=guest` in a new tab).
- **Requests** (`scope` absent): the guests' `PortalPage` with a `member` prop. A task (`?task=`) on a live board the member can view opens in the app's own `TaskPanelHost`, editable where they can edit; otherwise the portal's read-only panel. Book a task opens the in-app form (`BookViaFormDialog`), whatever the link's booking switch says. Members refresh every 30 s (`MEMBER_REFRESH_MS`) plus Realtime on items, values and groups (at most every 15 s); guests poll every 4 s.
- **All work** (`?scope=all`, `routes.portalAllWork`): admins and allocators, `canUseInternalPortal` (a workspace admin, or whoever can edit Task Allocation); anyone else asking for it gets Requests. It renders `InternalPortalPage` (`src/features/portal/internal-portal-page.tsx`, header "All work"): every open top-level task on the team boards the reader can see, linked copies once, with the portal's views, groupings (board, status, department, team), filters, 3-month default range and figures. `StakeholderPortalService.internalBoard` reads through the reader's own session, board by board; no comments, no visitor trimming. It follows none of the guest settings.
- **Waiting allocation** (v0.190.2): All work also reads Task Allocation for those who can view it. Those tasks have no team yet (`teamOfItem` null), are listed as Waiting allocation with the team holding them (the `awaiting` ids and Task Allocation's team), and open in `TaskPanelHost`, where they can be allocated.
- **Tasks in All work** open the app's `ItemDetailPanel` over a board context for their board (`TaskPanelHost`, `src/features/items/task-panel-host.tsx`), as a pop-up when the page's setting says so. The row menu is Open and "Open task's board". Sent back is read under the reader's session; Realtime listens to the tasks, values, links, groups and columns.
- **No password for members.** `admitPortal(services, token, grant, scope, request)` (`src/server/portal.ts`) passes a waiver to `StakeholderPortalService.resolve`: `portalViewer(request, workspaceId)` verifies the bearer JWT (`admin.auth.getUser`) and finds an ACTIVE non-guest seat (`isStaff`), memoised per request. The client sends the bearer from `src/data/supabase/portal-transport.ts`. Only the board, tasks, task and journey routes pass the request; booking and requester routes don't, so the waiver never applies to the guests' booking form. On the local provider the grant's `viewer.isStaff` is trusted. The board revision key folds in the viewer.
- **Closed to guests.** With the portal switched off, a member sees the bar and "Closed to guests" (admins: "Turn it on in Portal and Booking."), and admins and allocators an All work button (`portal-closed-all-work`); guests see the closed page.
- **Old links.** `/workspace/<ws>/internal-portal` redirects to `/<ws>/portal?scope=all` with its other parameters; `routes.internalPortal` is gone.

## 13d. The phone experience

<img src="public/guide/mobile-board.webp" width="280" alt="Board on a phone"> <img src="public/guide/mobile-task.webp" width="280" alt="Task on a phone">

**The boundary and the shell.**

- Below 768 CSS px `useIsMobile()` (the only place 767 appears; `useSyncExternalStore`, server snapshot `false`) switches `AppShell` to the phone shell: a top bar (brand, title, search) and five destinations — Home, My Work, Browse, Inbox, More. The desktop frame is not mounted at all.
- `browse` and `more` carry what the sidebar holds on desktop. Calendar (between Dashboard and Automations) and Automations sit under More's Work group, with a running mark on the More tab for automations. On a phone the Calendar opens on the week.
- **Overlays (v0.50).** `DialogContent` and `AlertDialogContent` carry phone classes (`max-md:`): a bottom sheet, full width, up to 92dvh, a grabber, a 44 px close button, the safe area below. Every dialog took that shape at once, with no per-caller change. Search (`command.tsx`) is full screen with Cancel. Popovers and dropdown menus are capped to the space Radix reports (`--radix-popover-content-available-height`) and to the screen's width.
- **App-like (v0.50).** `src/app/manifest.ts` (standalone, start `/`, 192/512/maskable icons from the logo), an Apple touch icon, `viewport.themeColor` for light and dark, and `appleWebApp` metadata. An offline bar showed in both shells until v0.90, when the connection guard replaced it (see Connection guard). On an iPhone or iPad outside the installed app, Notification settings says to add Streamline to the Home Screen (`homeScreenNeeded` in `browser-notifications.ts`). The restore and wipe screens hold a screen wake lock.
- `Test_prompts/audits/2026-09-26-full-e2e/MOBILE_AUDIT.md` has the page-by-page audit, what v0.50 built, and what is left.

**The phone board.**

- **Header:** back, name, favourite, a menu sheet (members, invite, activity, the whole board menu, a rename sheet).
- **Tools strip:** views, search, filter, sort, columns, plus Cards/Grid and Select.
- **Cards** (`mobile-item-card`), each its own box edged in its group's colour:
  - the name, then status and date chips that open bottom sheets; the priority chip only for a high priority on unfinished work; the owners at the end. The ticket and link count are in the task;
  - the date sheet's Today, Tomorrow and Next week use the phone's own day since v0.49.1 (F-111);
  - a floating **New item** button (`mobile-new-item`), a bulk bar in select mode, and a subitems toggle.
- **The grid** lazy-loads the desktop table in a compact layout.
- **Kanban** shows one lane at a time, with "Move to".
- The other views reuse their desktop implementations.
- **Tasks** open full screen. Cell editors open as sheets (`cell-shell.tsx`), and automation dialogs become bottom sheets. The status is a pill in the task panel on every screen size (`useCellStretchMode()`); only the board's table draws it as a band.
- The Columns sheet hides and shows columns for the whole board (managers only). It has no Ticket switch: the phone grid has no ticket slot.

**The phone pages (v0.50).**

- **Home and My Work** list your tasks as cards: the name, the status as a pill, the due date (red when late) and the board.
- **My Work** has a search box and a Filters sheet with the desktop's filters (search in, due, status, priority, board, shared with, type), a count and Clear.
- **Settings** is a grouped list; each section opens as its own page with Back (`settings-row-*`, `settings-back`).
- **Browse** has New board. The **form editor** keeps its save and publish panel above the form.

**Preferences and spreadsheets.**

- Phone-only choices are stored in `streamline.mobile-view`. The sidebar's narrow-screen fold is derived, never persisted.
- Spreadsheets get a row editor; phone Browse lists them under Spreadsheets.

**Known gaps** (details in `MOBILE_AUDIT.md`):

- the dashboard has no phone order yet, and its workload tables scroll inside their own box;
- a month calendar's chips are smaller than 44 px;
- the portal can show its own sign-in hint and the wizard's offer together (M-17);
- not yet checked on a real iPhone and Android.

### Phone additions since v0.101

- **`KeyboardInset`** (in `AppProviders`) measures the on-screen keyboard from `visualViewport` and publishes `--keyboard-inset` and `data-keyboard` on `<html>`; phone dialogs and sheets sit above it, and a focused field is centred once the resizes settle.
- **Parity with desktop** (v0.143–v0.146): the task sheet and group menus come from the shared `useItemMenuActions`/`useGroupMenuActions` (Booked by Form says why not); bulk Allocate; the board header shows the description, team link and access, with Follow and Edit description; field rows have a column menu (Insert, Move, Hide, Remove); compact cards with a group-colour line; kanban lane menus (Rename, Move left/right); Browse carries the sidebar's menus (`SidebarActionsHost`, `useTeamMenuActions`), New, and folded Archived boards.

## 13e. Automations

![Board automations](public/guide/automations.webp)

### Model

`src/domain/automation/automation.ts` defines a rule: `{name, enabled, trigger, conditionMatch: all|any, conditions[], actions[]}` plus `lastRunAt`, `runCount` and `lastError`. Rules are stored as jsonb.

| Timing | Trigger kinds |
| --- | --- |
| Event (17) | `item_created` (optional group), `subitem_created`, `item_renamed`, `name_contains`, `comment_contains`, `column_contains`, `column_changed`, `column_set_to` (label / tick / text), `column_cleared`, `number_crosses` (above/below a threshold), `person_assigned`, `person_unassigned`, `item_moved_to_group`, `item_moved_from_group`, `comment_added` (replies too), `item_archived`, `item_restored` |
| Schedule (3) | `date_arrives` (column, offset days, hour), `column_unchanged_for` (column, 1–365 days, hour), `recurring` (daily/weekdays/weekly/monthly, hour) |
| Manual (1) | `manual`: a quick run |

**Conditions.** Column, group, actor and item kind (task/subitem) take one of eleven operations: is, is_not, is_empty, is_not_empty, contains, not_contains, greater_than, less_than, before, after, is_overdue. A fifth kind, **the time** (v0.170.0), is below.

**The time condition** (`kind: "time"`, `src/domain/automation/automation.ts`):

- `{ op: before | after | between | outside, scope: day | week, from, to? }`; a point is `{ time: "HH:MM", day? }` with day 0 Monday … 6 Sunday on a weekly check.
- `timeConditionHolds(condition, instant, timezone)`: `day` reads the time of day, `week` minutes from Monday 00:00. Between runs from `from` up to, not including, `to`; a span that wraps (22:00 to 06:00, Friday 17:00 to Monday 09:00) runs across midnight or the weekend. `outside` is its negation. `wallClockIn` reads the instant in the workspace's zone via `Intl`.
- The engine evaluates it at the **event's `createdAt`** (the moment of the change, not when the queue drains), else now, in `AUTOMATION_TIMEZONE` (`automation-engine.ts`).
- `describeTimeCondition` words it for the builder and "Reads as": "it is before Sunday 17:00", "it is not between Friday 17:00 and Monday 09:00".

![Rule builder with the time condition](public/guide/automation-time.webp)

**Actions (23)**

| Category | Actions |
| --- | --- |
| Set or clear values | set_value, clear_value, copy_value, adjust_number, add_tags, remove_tags |
| Groups and people | move_to_group, assign_person, unassign_person |
| Dates | shift_date, set_date_relative (both may count working days: `working: true`, "Counting: working days", skipping weekends and workspace holidays, not leave, through `addWorkingDays`; both take Start day columns) |
| Names and descriptions | set_name, set_description |
| Parent and subitems | set_parent_value, set_subitems_value |
| Messages | notify, add_comment |
| Create | create_item, create_subitem, duplicate_item |
| Lifecycle | archive_item, restore_item |
| External | send_webhook |

**Notify audiences.**

- The audiences are people_on_item (PIC and People columns, not Requester), column, creator, actor, board_owners, board_members and specific.
- The actor is removed from every audience except actor and specific, so a rule you test on yourself logs "Nobody to tell". Delivery is type ASSIGNED, subject to each person's preferences.

**Working days and Start day** (v0.175, v0.177). Date actions can count working days (above), and automations that touch the Start day, Due date or Timeline only fill empty dates, never overwrite (§10).

**Placeholders.**

- `{item} {board} {group} {ticket} {actor} {today} {column:Name}`.
- Unknown placeholders stay as typed.
- Since v0.167.0 the builder inserts them from a row of chips (Task name, Board, Group, Ticket, Who did it, Today, a column) instead of showing braces.

**Validation** (`automation-service.ts`):

- **Limits.**
  - A rule has 1–10 actions and at most 10 conditions.
  - Hours are integers 0–23; weekly rules need a weekday 0–6 and monthly rules a day 1–28.
  - Rules that only run on the clock may use only notify, create_item and send_webhook.
- **Webhooks** must be https, with no credentials in the URL and no private host or IP range.
- **Loop guards.**
  - A creation or name trigger can't create tasks on its own board.
  - A value trigger can't write its own column.
  - Chains stop at depth 3 (`MAX_EVENT_DEPTH`). The depth mark is `automation_marks` on Supabase (120 s).
  - Tasks *created* by actions carry no mark, so a duplicate-on-Done rule can loop (F-114).
- **Names.**
  - A rule with no name is saved as its auto-generated sentence.
  - Names are cut to 200 characters on create, and on edit since v0.49.1 (F-168).

### The runner

1. **Raising events (Supabase).** SECURITY DEFINER triggers insert `automation_events` rows, but only when an enabled rule on the board listens (`private.automation_board_listens`):
   - items raise `item_created`, archived, restored, moved or renamed;
   - values raise `value_changed` with `{before, after}`, passed through `jsonb_strip_nulls`;
   - comments raise `comment_added`.
2. **Draining.** `/api/automations/run` drains the queue with `AutomationEngine.drain()`:
   - It claims up to 200 events and splits them into lanes, one per task, up to 8 at a time.
   - For each event it reads the board's rules once, then builds the context, checks depth and conditions, and acts.
   - Actions write through the ordinary services, attributed to the actor, else the board owner. Each action logs one `automation_runs` row.
3. **Stripped payloads.** The engine reads a payload value as `wholeValue()` — `{...emptyValueFor(type), ...value}` — since v0.49.1. Before that, `column_cleared` never fired on Supabase for null-emptied types (F-106).
4. **Re-draining.** While a pass fires something (up to 3 more passes, within half the 50 s budget), the runner drains again, so chains finish in one tick.
5. **Schedules.** `recurring` rules fire in their hour, `column_unchanged_for` per quiet value, and `date_arrives` per task whose date matches. The clock reads `AUTOMATION_TIMEZONE` through `Intl`, so 9 am stays 9 am across daylight saving. String hours in jsonb are coerced to numbers.
6. **Receipts.** `automation_schedule_fires` stops the same firing twice. Since 0080 its uniqueness is two partial unique indexes, one each side of a null `item_id`, so a recurring rule's receipt (no task) can be written; before, `item_id` sat in the primary key and every recurring rule failed (F-105).
7. **Heartbeat and sweep.** The runner writes `automation_heartbeat` on scheduler ticks only. `automation_sweep(30)` clears old queue rows, runs and receipts, once a day since v0.165.2 (`isSweepTick`: 19:00–19:14 UTC). The workspace page and the board dialog flag a runner that has been silent for 20 minutes (`HEARTBEAT_STALE_MINUTES`).
8. **Member nudges.** Board and comment mutations nudge the runner 150 ms after they settle (POST `?sweep=0` with the member's session), so rules fire within about a second without waiting for the clock.
9. **Drivers.**
   - The production driver is `pg_cron` in the database: job `streamline-automations`, every minute, via `pg_net` (`supabase/optional/automations_pg_cron.sql`, set up by hand on 20 September).
   - **The tick gate** (0157, v0.165.2): the job's command posts only when an event is waiting (`processed_at` and `claimed_at` null, on `automation_events_pending_idx`) or on the quarter hour. Scheduled rules fire on the first tick in their hour, so :00 covers them, and four ticks an hour keep the heartbeat fresh. 0157 reads the command from `cron.job`, so the secret never enters the repository; it is idempotent and skips without pg_cron, without the job, or on a command it doesn't recognise. The idle job had been about 44% of all log lines.
   - `.github/workflows/automations.yml` (every 5 minutes) is kept but has never run on schedule.
   - `vercel.json` deliberately has no `crons` block.
10. **Local provider.** It queues events but nothing drains them: only quick runs execute, in the browser, with no permission check (F-181).

### Quick runs

- **What they are.** A quick run is a `manual` rule: a saved group of actions fired from a board dialog's Quick runs tab against up to 50 chosen tasks (`/api/automations/run-now`).
- **How it runs.** It runs under the caller's own session, which needs `canEditBoard`. Conditions are ignored.
- **Refusals:**
  - "That quick run no longer exists."
  - "Only a quick run can be started by hand."
  - A switched-off run reaches the UI as a generic 500 (F-172).

### Screens

| Screen | Contents |
| --- | --- |
| Workspace page (`/workspace/<slug>/automations`) | **Runner strip:** "The runner is live" / "Nothing is running these", with running / ran-today / with-errors figures. **Tabs:** Board automations (search, board filter, cards with toggle, open and remove — remove doesn't confirm, F-173), Recipes (10, managers only), Activity (refreshes every 30 s) |
| Board dialog | Rules ("When something changes" / "On the clock"), Quick runs, Activity (refreshes every 15 s). Runner pill, stale banner |
| Builder (`useRuleEditor`, `automation-rule-dialog.tsx`, `rule-builder.tsx`) | Since v0.167: When / Only if / Then as three coloured steps on a line, a live "Reads as" sentence above, "Every time" with a button when there are no conditions, numbered actions, insert chips, an optional name. A new rule shows on the Automations page without a reload |
| Running indicator (Supabase only) | Realtime on `automation_events` keeps a busy board lit for ≥1.5 s: a ring on the board's Zap button, an orbit on the sidebar tile for other boards. On phones, a ring on the board menu and the More tab |
| Board header icon | Shown only while a rule that runs by itself is on (`runsByItself`; quick runs don't count) or something is running; Automations stays in the board menu (v0.193.0) |

**The 10 recipes:** notify-on-done, deadline-reminder, overdue-chase, stuck-escalation, welcome-new-task, assign-on-create, weekly-review, stale-flag, subitems-follow-parent, archive-done.

### Persistence

**Tables** (0052–0057):

| Table | Holds |
| --- | --- |
| `automation_rules` | Rules. `trigger_kind` and `trigger_column_id` are generated columns |
| `automation_events` | The queue: bigint identity, payload, depth, claimed/processed stamps, attempts, error |
| `automation_marks` | Depth marks |
| `automation_schedule_fires` | Schedule receipts |
| `automation_runs` | The run log |
| `automation_heartbeat` | One row |

**Policies:**

- 0017: rules readable by board viewers, writable by board managers; runs readable by viewers.
- 0018: board viewers can read pending events.
- Marks and receipts have RLS on and no policies.

### Board moves (0137, v0.149)

- A task whose `board_id` changes raises `item_created` on the board it reached (arrived, `fromBoardId`) and `item_moved` on the board it left (left, `fromGroupId`, `toBoardId`). Plain group moves are unchanged; the local store raises the same pair.
- On a departure the engine runs only notify, `create_item` and `send_webhook`, logging the rest as skipped ("The task has left this board"); queued rules skip a task that has since moved board. A subitem's own pair is ignored.
- Create a task never lands in Booked by Form: the engine falls back to the first group that takes new tasks, and saving a rule that names it is refused.

## 14. Personal work and collaboration

<img src="public/guide/home.webp" width="420" alt="Home"> <img src="public/guide/my-work.webp" width="420" alt="My Work">

### Home, My Work and search

- **Home** (v0.117): on desktop the Portal and Booking cards (admins and members, while the portal menu is on), Favourites as board cards, **Recently visited** (the 6 latest tasks still open to you, from `item_visits`, 0124, recorded when a task's panel opens), then My work; Recent activity (40 entries) is a sticky column of its own. The phone keeps one Portal and Booking card. Since v0.190.0 the quick links are one Portal card (Requests, or All work for admins and allocators, even while the portal is closed to guests) and the Booking form (§13c). **Who's away** (`AwayToday`, `src/features/calendar/away-today.tsx`) shows today's holiday or "N away today", linking to the Calendar, and nothing when everyone is in.
- **My Work** (`MyWorkService.listAssigned`) reads every PIC column, removed ones included.
  - **Sections:** Overdue / Today / This week / Later / No date / Completed. Linked copies collapse.
  - **Filters** (`src/features/my-work/filters.ts`): search by kind (Items / People / Boards), PIC, board, status, priority by name, due bucket, type.
  - **Refresh:** every 30 s while visible.
- **Palette** (Ctrl/⌘ K or F, or the phone's search button):
  - **Kinds and scope.** Kinds are All, Items, Boards, Teams, People. "Search in" [this board] / Everywhere; an Archived chip.
  - **Matching.** `SearchService` folds accents (and đ). Every word typed must appear.
  - **Ranking** (lower is better):

    | Match | Score |
    | --- | --- |
    | Exact | 0 |
    | Ticket quoted in full | 0 |
    | Prefix | 1 |
    | Every word starts a word | 2 |
    | Contains, or a ticket that merely contains it | 3 |
    | Board description | 4 |
    | Person by email or title | name score + 3 |
    | Archived | +0.5 |

  - **Tickets.** Since v0.49.1 a query needs a digit to match a ticket at all, so typing "c" or "cp" no longer returns every ticketed task (F-112). "CP_014", "cp14", "cp-14", "14" and "014" all find CP_014.
  - **Results.** Groups of 6, items 12. Pending people are marked "Pending onboarding". People open their profile; archived tasks open in the board archive.

### Notifications

![Inbox](public/guide/inbox.webp)

| Event | Default delivery |
| --- | --- |
| MENTION, ASSIGNED, COMMENT (a reply to your update), BOARD_INVITE, TASK_BOOKED | NOTIFICATION |
| STATUS_CHANGED, DUE_DATE_CHANGED, ITEM_LINKED | UPDATE |

Automation notify actions deliver as ASSIGNED.

- **Delivery classes.**
  - NOTIFICATION is the prominent class and can raise an OS notification: browser delivery must be switched on, the browser must allow it, and a tab must be open.
  - UPDATE is quiet.
  - OFF writes nothing.
- **Muting a board** turns its events off; it doesn't change access.
- **Inbox.**
  - Tabs: All / Notifications / Updates. Controls: unread only, Mark all read, Clear (per tab, with a confirmation).
  - The Notification settings dialog holds the delivery choices, board subscriptions, browser notifications and a test.
  - The bell moves on the workspace channel; the Inbox also polls every 120 s, background included.
  - The tab title carries the loud count (`99+` cap).
- **Mismatch.** The COMMENT preference is worded "Comments on my items", but only replies emit it (F-185).

### Updates: threads, replies, reactions (v0.35 → v0.41)

- **Composer.**
  - It rests as one line and opens into the full editor. Ctrl/⌘+Enter posts. The toolbar is one row, with headings, lists and the rest in small menus (v0.180.1).
  - `@` mentions active people and notifies MENTION, and tags things (below).
  - "Post to linked task(s)" is on by default.
- **Order.** Updates are newest first; replies oldest first.
- **Threads.**
  - `comments.parent_id` (0062) keeps threads one level deep: a reply to a reply is filed under the root.
  - Only the latest 3 replies show, behind "Show N earlier replies".
  - Replies start as a plain "Write a reply…" box that opens into the full editor.
  - The root's author is told of a reply (COMMENT), unless they wrote it or were mentioned. Replies are not copied to linked tasks.
- **Collapsing.**
  - A chevron or a click on the header folds one update; "Collapse all" / "Expand all" folds them all (for the visit only).
  - A collapsed card shows the author and time, the reaction tally, "N replies" and two lines of text.
- **Delete** turns the bin into a red "Delete?" badge; a second click deletes. Blur, Escape or 4 s stands it down. Replies and shared copies go too.
- **Edit.** Only the author can edit. Edited updates show "(edited)"; since v0.149.5 an edit notifies only the people it newly mentions.
- **Checklists** (`- [ ]` lines; ticks in `comment_checks`, keyed by the line's words): only the update's author ticks, while they can edit the task (p0038, v0.151.1); everyone who sees the task sees the ticks and who made them.
- **Pins** (v0.151, `comment_pins`, 0150): anyone who can edit the task pins an update or a reply to the top of Updates; one per task can be pinned to the **overview**, above the description, clamped to about six lines with Show more and the same live checklist. A pinned reply lifts its conversation (`threadPinOf`). Pins have their own table because touching the comment row would mark it "(edited)" and only the author may update it.
- **Reactions** (0070, `comment_reactions`):
  - 16 emoji: 👍 👎 ❤️ 🎉 😄 😂 😮 😢 😡 🤔 👀 🙏 👏 🔥 🚀 ✅.
  - One per person per emoji; click a chip to toggle it; the tooltip names who reacted. They are live for everyone.
  - The add button is revealed on hover for replies (F-120).
- **Read markers.** Item read markers drive the updates badge, which is separate from the Inbox.
- **Right-click** on an update opens the same menu as its ⋮ (v0.182.0).

### Group mentions, tags and the @ picker (v0.171 → v0.192)

- **Group mentions** (`src/domain/comment/group-mentions.ts`, `src/services/mention-audience.ts`). `@all` (every active member of the workspace), `@task` (the people in the task's PIC and People cells plus every asset line's people in charge) and `@board` (the board's members) are stored as plain text and turned into people when notifying, always cut to active members of the board's workspace. People's names are matched first, longest first, and taken out of the text before the group words are read, so "@Task Force" stays a person. `extractMentions` lives in `mention-audience.ts`; `mentionAudience(repos, body, users, item, board)` is used by `CommentService` (post, reply, edit) and the description.
- **Tags** (v0.179.0). An update, reply or edit can tag a task, board, team, spreadsheet, sheet, asset or asset block. Stored as `{#kind:id}` (`TAG_TOKEN`, `tagToken`, `tagRefs` in `src/lib/rich-text.ts`), never by name, so the body leaks nothing to a reader or a portal; a typed `{#board:x}` is escaped. In plain text (notifications, previews) a tag reads `#task`, `#board` and so on.
- **Reading a tag.** `resolveTag` (`src/features/comments/tag-model.ts`) names it at read time by what the reader may open, with the same checks as RLS and the sidebar (`canViewBoard`, `canSeeTeam`): a task on a readable board; a spreadsheet or sheet not filed under a team kept from them; an asset or block on this task opens in place (scrolled into view and highlighted, v0.179.1), on another task it needs a readable board. Anything else is a locked chip showing only its kind, with an instant tooltip "You don't have access to this …, or it was deleted." (`TagChip`, `src/components/shared/tag-chip.tsx`). On shared and portal pages tags are plain (`repos.tags.available` false). Hooks: `useTagResolver`, `useTagPicker`, `useTagTarget` (`src/features/comments/tags.tsx`); spreadsheets and sheets are read only while tags are in use.
- **One @ picker** (v0.180.0, `src/components/shared/rich-text-editor.tsx`). With nothing typed it lists four people, a People category, then the tag categories (`TAG_KIND_ORDER`: asset, block, task, board, team, spreadsheet, sheet; 5 per kind, 50 when browsing one); typing searches people first, then tags (tasks are searched on the server, debounced). `@all`, `@task` and `@board` appear once something is typed. Backspace on an empty query leaves a category; `#` opens nothing.
- **Its own layer** (v0.192.0). The picker is a Radix `Popover` in a portal anchored to the editor (`mention-layer`), so no panel clips it; it never takes focus, takes the roomier side, follows the arrow keys, and Escape closes only the picker, never the dialog around it.
- **Link cells** use the same categories and rules through `TagTargetPicker` (§10).

### Direct messages, profiles and hover cards

- **Messages** are one-to-one workspace threads (`?to=`) with read state, between active people.
- **Profile** (`/people/<id>`):
  - **Header:** role, pending/deactivated badges, department chip, teams, Message, Edit (yourself or an admin). **Deactivated** (`profile-deactivated`) shows, with no role, when the person's seat in this workspace is DEACTIVATED, not only when their whole account is (`deactivatedAt`), so someone turned off here but active elsewhere no longer reads as a Member (v0.199.7). A seat **AWAITING_APPROVAL** shows an "Awaiting approval" badge (`profile-awaiting-approval`) instead of the role, and the profile shows one line, "Waiting for an admin to approve them." (`profile-awaiting-note`), in place of the Work figures, gauge and lists (v0.199.3).
  - **Work** (v0.194.0): under a small Work heading (its Live marker, there since v0.193.5, was removed in v0.199.3; the workload card's own Live badge is the one), the person's workload gauge with its breakdown and history (active non-guest members, §13b), beside two figures: Overdue tasks (due today, open) and Assets overdue (to do). The eight figures of before (open, due this week, in progress, assets done, units…) are gone. Task figures and lists leave out subtasks, as the dashboard and gauge do (My Work still lists them), and a linked set counts by its earliest live team copy (v0.195.1); Assets overdue counts by the reader's local date, like its list.
  - **Tabs:** tasks (open/done), assets, boards, activity (from the workspace's latest 300 events).
  - **Figures open their lists** (v0.168.1): Overdue tasks opens Tasks on Overdue, Assets overdue opens Assets on Overdue, and so on; each deliverable opens its task. The profile reads every asset line assigned to the person.

![Profile](public/guide/profile.webp)
- **Person card** (`person-card.tsx`, `PersonName`): avatars and names open a card after 350 ms almost everywhere a person is named (update authors, mentions, cells, inbox, members, kanban, dashboard, assets, spreadsheets); pickers' own lists don't.
  - It shows the name (linking to the profile), title, status, email, department, teams (linking), local time, View profile and Message, with a × close; for an active non-guest member, a small workload gauge with the level, fill and task count (`PersonCardWorkload`, read only once the card opens, v0.194.0).
  - **`PersonName`** (`src/features/members/person-chip.tsx`, v0.197.0): a name that opens the same card on hover and the profile on click, keeping the text's own look (underline on hover). `link={false}` inside a button or link (card only); plain text outside the workspace or for someone not in it. Used across the app (activity, updates, dashboard tables, messages, docs, journey, kanban and more).
  - It stays shut inside a popper, menu or list, and while any popover is open. Outside the workspace layout (shares, portal) it falls back to a name tooltip.
- **Profiles update live** (v0.136.1): `useProfileRealtime` listens to the person's work on the workspace's boards, coalesced (1.5 s, at most every 5 s); `useProfileWork` also refetches every 60 s while visible. The profile's gauge has its own read (`usePersonWorkload(userId, { live: true })`), refreshed on the same minute.
- **Team pages** (v0.196.0) show the team's gauge above its boards (`TeamWorkload`): members and hours left / available in the subtitle (`HoursLeft`, v0.199.1), breakdown and history, from a team-only read that equals the team's dashboard card (§13b).
- **Presence** (v0.108; per workspace since p0037): Supabase Realtime Presence on private channels `presence:<workspaceId>`, for active members of that workspace only; no database writes. A tab tracks on join and reconnect and untracks after a minute hidden; the `track()` payload stays empty and there is no "last seen". `UserAvatar` draws a thin green outline, with a gap, around a slightly smaller picture (`ONLINE_RING`, `ONLINE_INSET`, `avatar-online`; a dot before v0.192.0), from `useIsOnline`. Realtime doesn't bind the presence key to the JWT, so a member of a shared workspace could claim to be another member.
- **Your profile from the account menu.** The name and email at the top of the account menu open your profile (`menu-profile-header`, v0.191.0). Profiles also have a **Leave** tab (below).
- **Right-click menus** (v0.182.0). `ContextActions` (`src/components/layout/row-menu.tsx`) wraps an element in a Radix context menu built from the same `MenuAction` list as its ⋮ (`renderContext` / `renderDropdown`): assets and asset blocks, updates, the board name, a doc's title, published and saved forms, automation rules, and teams and workspaces in Settings; `RowMenu` already did this for sidebar rows, board rows, kanban and the archive.
- **Notifications added:** MEMBER_JOINED (entity USER) for join-link sign-ups; SUBSCRIPTION for follows. Notification settings are two tabs, Delivery and Following and boards. Other workspaces' unread counts count only unread Notifications whose task still exists and is readable (`useOtherWorkspacesUnread`).

### Calendar, holidays and leave (v0.175 → v0.178)

- **The page** (`/workspace/<ws>/calendar`, `src/features/calendar/calendar-page.tsx`). Two views since v0.178.0 (`CalendarView = "year" | "week"`, `src/features/calendar/model.ts`): the year as twelve heat-map months (`HeatYear`) or one week (`HeatWeek`), each day shaded by the tasks active on it (`taskCountByDay`, `densityLevel`), holidays marked by kind (PUBLIC and CAMPUS a corner each, CLOSURE dashed), no text on the days. Year on desktop, week on a phone; older `?view=` values fall back. Hovering a day reads it into the day panel (`DayPanel`, through `createFocusStore`/`useFocus` in `focus.ts`, so only the panel re-renders); a click pins it. The panel lists the day's tasks, holidays, key dates, who is away and clashes; tasks open in `TaskPanelHost` (`?task=&board=`). Filters (layers, Only mine, Count done work) are kept per browser (`streamline.calendar.filters.<workspaceId>`). The month, agenda, roster, density, lines and mini-month views of v0.175–v0.176, and dragging a task to move its deadline, were removed in v0.178.0.
- **Tasks** come from `calendar_tasks(workspace, from, to)` (SECURITY INVOKER, so the reader's RLS applies): live tasks on live team boards with a Due date, Timeline or Start day → Due date span meeting the range, with their values and asset lines (0162, 0164). `buildTaskEvents` spans a task by its Timeline, else Start day → Due date, else the deadline alone. On the local provider `listTasks` returns null and `CalendarService` builds rows from the boards (it reads Due date and Timeline only).
- **Holidays, leave, key dates** (`workspace_holidays`, `leave_entries`, `calendar_key_dates`; `src/domain/calendar/calendar.ts`, `src/services/calendar-service.ts`). Holidays are PUBLIC, CLOSURE or CAMPUS, optionally a half day; Vietnam's 2026 and 2027 public holidays were inserted into every workspace once (0162), and Settings → Holidays (`HolidaysSection`, admins) adds a Vietnam year or copies a year forward (lunar ones skipped). Leave is ANNUAL, SICK, TRAINING, CONFERENCE or OTHER, with half days, an optional cover and PLANNED/CANCELLED, no approval step: a person adds their own, admins anyone's (profile **Leave** tab, `ProfileLeave`; the Calendar's Add). Key dates are named, coloured spans. All three are read by every member, are in Realtime and bump the workspace revision. Helpers: `isWorkingDay`, `addWorkingDays`, `workingDayOnOrBefore`, `workingDaysBetween`, `dueDateConflicts`.
- **The feed** (`calendar_feeds`, one live token per person per workspace, 40 `[a-z0-9]`). Subscribe (`FeedDialog`) makes or shows `<origin>/api/calendar/<token>.ics`; New address revokes and replaces it, Stop revokes it. `calendarFeedIcs` (`src/server/calendar-feed.ts`, service role) answers only while the person's seat is ACTIVE: holidays, key dates, everyone's planned leave, and the not-done dated tasks the person is on (PIC, People or an asset line), from 60 days back to a year ahead, in Asia/Ho_Chi_Minh.
- **Elsewhere.** Who's away on Home; closures under the booking form's Needed by (§12); working days in date automations (§13e).

## 15. Spreadsheets and Excel interchange

![A spreadsheet](public/guide/trackers.webp)

**Naming.** Called **Spreadsheets** on screen since v0.193.0 (sidebar, palette, team pages, phone Browse, dialogs, the danger zone, tags), at `/workspace/<ws>/spreadsheets` (`routes.trackers`/`routes.tracker`; `/trackers` addresses redirect with their query). The tabs inside one are still **Sheets**. Everything in the code still says tracker: `src/features/trackers/*`, `TrackerService`, `tracker-xlsx.ts`, `Tracker*` types, `useTrackers`, `canEditTrackers`, the tag kind `tracker`, the tables `trackers` and `tracker_sheets`, and the test ids (`sidebar-add-tracker`, `new-tracker`, `tracker-grid`, `item-tracker-*`…).

- **What a spreadsheet is.** A workbook of ordered sheets, each holding its columns, rows and a frozen-column count. Row kinds (`TrackerRowKind`): `data` (**Data row**, an asset when the sheet holds a task's assets), `section` (**Sheet/asset header**: a band with a label and no cells that names the group of rows under it in the task's Assets tab) and `subsection` (**Sheet header**: keeps its cells, typed as text and styled as a header, shown in the sheet only; the rows under it stay in the current group). The names were Heading and Subheading in v0.185–v0.186; `ROW_KIND_LABELS` and `ROW_KIND_HINTS` in `tracker-grid.tsx`.
- **Column types:** text, longText, list (options with colours), date, url, number (plain, integer, decimal, currency, percent), checkbox, person (v0.91). A person cell stores user ids comma-separated (`personIds`/`personValue`); `tracker-people.ts` holds the workspace directory the grid sets (`useTrackerPeopleDirectory`) so formatting, search, sort, CSV and the workbook show names, and typed or pasted names become ids (`coercePeople`). Switching a column into or out of person converts its cells.
- **Summaries:** filled, empty, sum, average, min, max, checked and percent checked.
- **Saving.** `useSheetEditor()` (`src/features/trackers/hooks.ts`) saves after 2 s idle (`SAVE_IDLE_MS`), at most every 10 s in a long run (`SAVE_MAX_WAIT_MS`; 600 ms before v0.160.0), and flushes on unmount and when the page is left (`onLeaving`: pagehide, hidden tab). A version arriving from elsewhere while edits are unsaved is held for the save's merge rather than merged onto the screen, so quick deletes no longer come back. Undo keeps about 50 snapshots, with a separate redo stack. Since v0.91 a save is compare-and-swap: `TrackerService.saveSheetDraft` writes only if `updated_at` still equals the version the editor started from (`updateSheetIfCurrent`, an `.eq("updated_at", …)` on the PostgREST string, which keeps microseconds); otherwise it returns the current sheet and the editor merges (`mergeSheets`, three-way by row, column and cell id: whichever side changed a thing wins, this side on a clash, deletions stand) and saves again. A realtime version arriving while edits are unsaved is merged the same way. The local store bumps `updatedAt` past the previous value so two saves never share a stamp.
- **Under contention** (v0.189.2). A save that loses the compare-and-swap merges, then waits `conflictBackoff(attempt)` (uniform between half and all of min(3 s, 120 ms·2^attempt)) before trying again, up to `SAVE_ATTEMPTS` (8) a round; after a round of losses it tries again by itself, up to `CONTENDED_ROUNDS` (5), before "Could not save the sheet" (the edits stay and go with the next one). Proven by the stack-only `team-load-supabase` (sixteen people at once on one sheet with merges and formulas, one board and one task) and `team-soak-supabase` (sixteen people for about four minutes). `SaveIndicator` (`save-indicator.tsx`) says Unsaved changes, Saving… or Could not save on the spreadsheet page.
- **Sheets as task assets (v0.91, migration 0108, policies 0026).** `tracker_sheets.item_id` (unique where set; on delete set null) links a sheet to one task, `asset_mapping` (TrackerAssetMapping) says which column gives each asset's name, type, quantity, PIC, due date, done (checkbox, or dropdown choices), spec and links, each detail optionally a value for every row or for empty cells. `sheetAssetLines()` turns data rows into lines, reading them through `evaluateFormulas(shareMergedCells(…), { errorsAsEmpty: true })` (Sheet/asset headers become asset blocks, block ids made uuids by `asUuid`, block name the label; Sheet headers are skipped; a row with neither name nor type is not an asset). After every save `ItemAssetService.syncFromSheet()` diffs them against `item_assets` rows carrying `tracker_sheet_id`/`tracker_row_id` (unique pair; cascade with the sheet), writes only what moved, then recomputes the recap/progress cells, records one summed activity entry and runs the PIC sync, so dashboard, Workload, My Work and recaps count them unchanged. A sheet line can be edited on the task's Assets tab: its fields are a draft until Update, which writes the row through `TrackerService.editLine` (CAS with retry; it throws when the sheet saved but the task's lines could not follow). Sheet lines sit at positions from 100 000 so the task's own lines stay first. Unlinking and deleting a sheet or tracker (service paths) take the lines off and put the recap right; the DB cascade is the backstop.
- **Who edits a linked sheet.** `private.can_edit_tracker_sheet(tracker, item)`: a tracker editor who can also edit the linked task's board. Sheets are never inserted linked; deleting a tracker is refused while any sheet links a task the caller cannot edit. `can_edit_item` returns NULL (not false) with no board role, so every use is wrapped in `coalesce(…, false)`. Checked by `scripts/tracker-sheet-rls-check.mjs` (disposable stack only).
- **Mapping a sheet to assets** (Task assets dialog, v0.92 → v0.152). One grid: each part (Asset name, Type, Quantity, PIC, Due date, Done) has a **Sheet column** and an **If the cell is empty** value; Spec and Links span both. Every column list starts with "Pick on the sheet…" (`ColumnPickerDialog`, the whole sheet up to 300 rows). Asset name's fallback (`nameValue`) applies only to rows holding something, so blank rows are never assets; an empty Done cell is not done. Spec columns are ordered and joined by breaks (`SPEC_JOINERS`: `sep` "  |  ", `br` a new line, `sp` a space), offered when pointing between two columns. Any column can give any part (the column menu's Asset role too); quantity parses text, PIC resolves names, a text Done column reads Done/Delivered/Approved.
- **Which rows are assets.** `detectNonAssetRows` finds headers, totals and section labels; sections become bands (`bandRows`) and headers/totals go into `mapping.ignoreRows` (the sheet is untouched). "Mark rows" (`RowMarkDialog`) sets rows to Asset, Leave out or Band by hand, and hand marks win.
- **Wrong kinds of data.** `readDate` (ISO, day-first, Excel serials 20000–80000, written out with a year) and `readQuantity` (whole numbers, x/pcs/units, within a SQL integer) are shared by `coerce` and `sheetAssetLines`; `roleMismatch` flags cells a part can't read, and `ColumnFitPrompt` offers Clear N cells (retyping the column), another column, a new column or Cancel. `sheetLineCells` refuses to write into a column that can't hold the value.
- **New spreadsheet for this task** makes a spreadsheet on the board's team with one asset sheet (Asset, Type, Quantity, Spec, PIC, Due date, Done; 20 rows), links it and maps it; a fresh sheet (nothing typed, columns still "Column N") is set up the same way. **Clear the sheet first** (v0.202.4, `task-assets-clear-switch`, off by default) is offered when linking a sheet that has rows and no task: `linkSheet(…, { clearRows: true })` saves it down to one blank row through `saveSheetDraft` (a conflict refuses), drops `ignoreRows`, and keeps the columns; the dialog hides Which rows are assets, and its button (destructive, "Clear and use for this task") asks first. Never offered or applied to a sheet already linked. **Move into sheet** places the ticked assets the task shows that no sheet holds (its own, then a linked task's) below existing rows, adding missing columns first; lines keep their ids and dates (`attachToSheet`), so dashboard figures don't move.
- **Unlink and delete keep assets by default:** unlinking asks first and "Keep the assets" detaches the lines (`detachFromSheet`) so they stay as the task's own; deleting a tracker or a sheet does the same before the cascade.
- **Who sees a linked sheet.** Since p0035 a sheet linked to a task is readable only while that task is.
- **Sheet operations** (v0.160): drag across cells selects a block (Delete clears it, keeping formats); the fill handle on the selection's corner fills in any direction (`fillRange` in `sheet-view.ts`: repeats, continues a number run of two or more, skips bands, carries formats); clicking a column letter or row number picks it and dragging a picked block moves it (`TrackerService.moveColumns`/`moveRows`; rows stay put while a sort, search or filter is on). Cell formats: bold, italic, underline, a link and four sizes (`TrackerRow.formats`, `cleanCellFormat`, merged cell by cell), from the toolbar or Ctrl+B/I/U/K, exported to and imported from Excel. A cell link opens from any active linked cell (v0.160.1).
- **Tabs** (v0.162): a sheet holding a task's assets names the task at the end of the tabs row (`LinkedTaskTip` on hover); every tab has a ⋮ menu with what right-click offers.
- **New sheet for a task** (v0.164.0): Use a spreadsheet has New sheet beside each spreadsheet; `TrackerService.addSheetForItem` adds a sheet laid out for assets, named after the task, at the end of that tracker and links it, refusing a task that already takes its assets from a sheet and deleting the new sheet if linking fails. Spreadsheets whose sheets all hold a task show too while you may make sheets.
- **Value bar** (v0.183–v0.184, `CellValueBar` in `src/features/trackers/cell-value-bar.tsx`). Above the grid, the picked cell's address (C5, or C5:E9 for several; a merged cell by its top-left) and its value, edited the column's way: a field, a calendar, the dropdown's chips, the people picker, a tick, or a Sheet/asset header's label. Enter keeps, Escape puts back, picking another cell keeps what was typed for the cell it was typed for. Several cells of one type are edited together in one undo; differing values read Multiple values; mixed types are shown, not edited. A formula cell shows and edits its formula. Search, filters and sort sit on the same row.
- **Cell menu** (v0.186.0, right-click, `cell-context-menu`, named after the cell): Cut (Ctrl+X), Copy, Paste, Clear contents, Fill down (Ctrl+D), Edit cell, Open link, Format (bold, italic, underline, link), Merge / Unmerge, and on data rows Sort A → Z / Z → A and "Only rows with this value"; Insert (row above or below, Sheet/asset header above, Sheet header above, column left or right), Duplicate row(s), **Insert copied row(s)**, Row type, Delete row(s). Readers get Copy, sorting and filtering. The toolbar's Row type button names the picked rows' kind ("Mixed rows" for several) with a hint per type.
- **Copy rows** (v0.192.0). Every copy remembers the copied rows in memory (`{sheetId, rows}`); Insert copied row puts them in above the clicked row, on the same sheet, as often as wanted, each time with new ids (`TrackerService.copyRows`, `insertCopiedRows`; Duplicate uses `copyRows` too). Cells are what each row reads (a value shared down a merge included) with formats and the row's own merges across; merges down, and cells of columns since deleted, are dropped. Formulas are copied as stored, not shifted.
- **Changing a row's type** (`TrackerService.setRowKind(sheet, ids, kind, labels, {reformat})`). To a Sheet/asset header, the values join (" · ") into its label and the cells are wiped, after a "Merge and wipe" confirm. To a Sheet header, a row with values asks (v0.192.0): Re-format joins them into one label in the first cell, merged across the row, or Leave as is (`ConfirmDialog`'s `secondaryLabel`/`onSecondary`). From a header back to data, the label goes into the name column and values are coerced to the column types. Merges down the rows split first. Old label-only sheet headers are upgraded on read (`upgradeHeaderRows`, in `rows.ts` and the local repository).
- **Merged cells** (v0.187.0, `src/domain/tracker/cell-spans.ts`). Stored on the top-left row as `TrackerRow.spans: { [columnId]: { col, row? } }` (the last column, and the last row when it runs down). Across, down or both, from the toolbar or the menu; merges inside the picked block are absorbed. Only the top-left value stays, and the grid asks first when others would be cleared or when the task's assets would change (`assetImpact`). All rows of a merge are one kind, and a merge never takes in a Sheet/asset header, so it never spans two asset groups. A merge can't cross the frozen edge unless it covers the whole row, and the grid won't merge while a sort, search or filter is on. Edits to covered cells are dropped (`applyEdits`). Unmerging copies a down merge's value into each row, so no asset changes. Moving or deleting rows and columns keeps, shrinks or splits merges (`respanRows`, `respanColumns`); concurrent saves merge spans per key then clear covered cells (`mergeSheets`).
- **Merges and assets.** `shareMergedCells` gives every data row under a down merge the top-left value in the merge's first column, so three banner rows under a merged Quantity of 3 are three assets of 3 (9 on the task), and a merged spec column is in each row's spec; each data row stays one asset. On a sheet holding a task's assets, a data merge can't cover an asset-read column beyond its first column, and merges a new mapping, link, data rows or inserted copies would break are split (`splitAssetSpans`). The Assets tab can't change a merged or formula cell ("… is a formula in the sheet. Change it there." / "… is a merged cell shared by N rows of the sheet."; `TrackerService.editLine`), and a sheet line's own edit path refuses direct writes (`ItemAssetService.guardSheetLine`).
- **Formulas** (v0.187.0, `src/domain/tracker/formulas.ts`). A cell starting with `=`: SUM, AVERAGE, MIN, MAX, COUNT, COUNTA, IF, ROUND, ABS, CONCAT (`FORMULA_FUNCTIONS`, with hints); `+ - * / ^`, postfix `%`, `&`, `= <> < <= > >=`; numbers, "text", TRUE/FALSE; A1, `$A$1`, ranges and whole columns. Typed A1 is stored with ids (`[[columnId|rowId|flags]]`, `formulaToStored` in `applyEdits`) and shown as A1 by the sheet's own row order (`formulaToA1`), so references follow their cells through inserts, moves and sorts, and a deleted cell reads `#REF!`. Fill and Ctrl+D shift relative parts as Excel does (`shiftFormula`). `evaluateFormulas` memoises, detects cycles and reports `#REF!`, `#NAME?`, `#VALUE!`, `#DIV/0!`, `#CYCLE!`, `#ERROR!`; assets read errors as empty. The editor suggests functions as you type, adds cells by click or drag, and colours each reference with an outline on its cells (`formulaSuggestions`, `formulaRefSpans`, `FORMULA_REF_COLORS`). Copying cells copies their values.
- **Grid hardening** (v0.129): type-to-edit is synchronous; retyping a column converts its values and drops formats and summaries the new type lacks; widths 60–1200; `coerce` never guesses a date from bare digits outside the Excel range, keeps hex as text, and reads "done" as a tick.

- **Excel.** `tracker-xlsx.ts` (ExcelJS). Person cells export as names, and a reimported names column maps back as a PIC by name (`resolvePeople`).
  - **Merges** export as merged ranges (covered cells blank) and import as merges when their rows are contiguous and of one kind; a one-row merge from column A across at least half the columns imports as a Sheet/asset header (or a Sheet header by its fill).
  - **Formulas** export with their cached result; imports read the result, so formulas come back as values.
  - **Export** carries structure, formats, dropdowns and summary formulas.
  - **Import** reads cached formula results and literal-list validations; arbitrary Excel features do not round-trip.
  - CSV export covers the current sheet only.
- **On the task.** A task whose assets a sheet holds lists it under Linked spreadsheets in its overview (§11).
- **Permissions.** Active non-guests edit.
- **Wipe.** The danger zone's wipe deletes every spreadsheet (v0.47.1).

## 16. State, synchronization, and saving

### Cache identity and optimistic writes

- **Query keys** are centralised in `src/lib/query/keys.ts`.
- **Board mutations** follow one cycle:
  1. cancel the snapshot query;
  2. keep the previous state;
  3. patch optimistically;
  4. call the service;
  5. reconcile new ids;
  6. refetch once no mutations are pending.

  Errors restore the old state and toast.
- **Knock-on invalidations** cover linked boards, links, My Work, activity and notifications.

### Quick edits (v0.161.0 → v0.161.1)

Rapid clicks used to flick back: the realtime echo of the first save in a burst repainted the server's older copy over clicks still saving. The pieces, in `src/lib/query/` unless named:

- **Write holds** (`write-holds.ts`). A query with saves waiting or on the wire is held; `useRealtime` defers re-reading it (prefix match both ways) until the last save lands, then reads once.
- **Board cells** (`useBoardMutations`, `src/features/boards/hooks/use-board-mutations.ts`). A cell's changes within 400 ms fold into one save (`CELL_SAVE_DELAY_MS`; none when it ends where it started); a cell's saves go one after another; a failed save rolls back only when it was the only save in flight.
- **Batched writes** (`use-batched-writes.ts`, `useBatchedWrites`). Asset lines and checklist ticks show at once, fold per line or box, save after 600 ms one after another, and drop net-zero changes (`netLinePatch` in `asset-hooks.ts`); lists read back once per burst.
- **Quick saves** (`quick-saves.ts`). `quickSave(key)` gives a save a scope so saves on one list run in order; `meta.holdQuery` holds realtime re-reads; `lastSave` lets only the last save on a list read back or roll back. Used for updates (post, edit, reply, delete, react, pin), asset lines, notifications, follow, star, favourites, board settings, messages and the automation switch.
- **Leaving.** Every TanStack mutation holds the leave-page prompt (`guardMutations`, `src/lib/unsaved-work.ts`), and saves waiting out a pause are sent at once on `beforeunload`, `pagehide` or a hidden tab (`onLeaving`, `pauseUnlessLeaving`): board cells, batches, sheets, docs.

### Fewer reads (v0.174)

The app is bound by round trips, not bandwidth. What was cut:

- **Opening a task.** Hover prefetch (§11); share state, linked tasks and the task's own asset lines read in parallel; `useBoardAssets` keeps 5 minutes (Realtime keeps it fresh) and `useItemLinks` 30 s.
- **Batches.** `loadBookingBrief` (`src/features/items/brief-batch.ts`) gathers every Brief cell's ask in one tick into one read, 100 ids a chunk; `loadBoardCount` (`src/features/boards/count-batch.ts`) does the same for the sidebar counts through `board_item_counts` (0161).
- **Database functions.** `values_naming_user` (0160) for My Work and profiles; `board_item_counts` (0161).
- **Workload reads** (v0.196–v0.198.2). Profiles, hover cards and team pages never read the whole dashboard snapshot (megabytes): they read one person's or one team's tasks with their linked copies, trimmed by `workloadOnly` (§13b). An asset edit re-reads only those focused queries; the dashboard's own read keeps its minute. Since v0.199.0 the dashboard and every focused read are tag-gated (`?rev=`, `dashboardTag`): an unchanged workspace answers in under a hundred bytes, and the last read is kept in IndexedDB `streamline-snapshots` so a reload or new tab asks only for the tag (§13b). Asset reads by item and by board are paged (`unwrapAll` with `.range()`), so a read never stops at a request's thousand rows.
- **Board and shell.** The board snapshot reads values by `board_id` alongside the board row; the shell reads the workspace without the keys RPC and your own seats alongside it; `readBoardViewSettings` (`views/view-settings.ts`) shares one `board_visits` read for 2 s among every view hook and saved views (was six reads a board).

### Local cross-tab sync

BroadcastChannel `streamline.data-changes` carries compact invalidation hints between tabs of one origin. It is not a replication transport.

### Supabase Realtime

`useRealtime()` (`src/lib/realtime/use-realtime.ts`) does the following:

- opens one channel per name;
- invalidates the named keys once per burst of changes;
- re-reads everything after a reconnect;
- adds one unfiltered DELETE listener per filtered table. With RLS, a deletion arrives as its primary key only, so a filtered listener would never see it.

Channels are shared and reference-counted. Since v0.156.1 each opening takes its own channel name, because reopening a topic while Supabase was still removing the old channel returned the subscribed one ("cannot add postgres_changes callbacks after subscribe()").

**Catch-up** (v0.162.0). A change committed between a page's read and its channel coming up used to reach nobody until the next change. `useRealtime` now catches up once the database feed is really up: on the `postgres_changes` system message (SUBSCRIBED alone was too early), with a 3 s fallback. Per binding:

- `probe` asks `workspace_changed_within(workspace, seconds)` (0154: members only, yes/no from `workspace_revisions.changed_at`) and re-reads only on yes or on error;
- `refetch` re-reads light queries;
- `none` for membership tables.

Wired into the board, dashboard, My Work, activity, profile, item links, linked assets, the portal's All work and Requests (members) and the workspace channels. 0154 also added `board_saved_views` and `item_baselines` to the publication; pinned updates ride the board channel.

| Channel | Mounted by | Covers |
| --- | --- | --- |
| `workspace:<ws>:<user>` | `WorkspaceProvider` | Workspace, members, invitations, profiles, teams and their members, board members, boards, favourites (self), lists, notifications and preferences (self), direct messages (to and from), trackers, item reads (self) |
| `board:<id>` | Board and archive pages | Items, values, groups, columns (by board); comments, **reactions** (unfiltered, F-186), assets, links, activity |
| `board-linked-assets:<id>:<boards>` | Boards with linked rows | Assets on the far boards |
| `dashboard:<ws>` | Dashboard | The snapshot's tables (2 s coalesce, 20 s minimum) |
| `my-work:<ws>:<user>`, `item-links:<item>`, `tracker:<id>`, `workspace-activity:<ws>`, `portal:<ws>`, `booking:<ws>` | Their pages | As named |
| automations channels | Automations surfaces | Rules, runs, events (the running indicator), heartbeat |
| calendar channels | Calendar (`useCalendarRealtime`) | `workspace_holidays`, `leave_entries`, `calendar_key_dates` (400 ms); board tables coalesced over 2 s, at most every 30 s |
| member portal | Requests (`MemberRequests`) | Items, values, groups; at most one refresh every 15 s |

**Publication history:** 0004 (board tables); 0005, 0015, 0024, 0026 and 0035 (messages, assets, boards, teams, lists, workspaces); **0049** (profiles, members, invitations, team and board members, favourites, item reads, preferences, booking templates and blocks, portal tables); 0052–0054 (automations); 0070 (reactions); 0154 (saved views, baselines); 0162 (holidays, leave, key dates). Replica identity stays at its default.

**Never live:**

- search;
- share dialogs;
- the booking draft (so it isn't replaced under an admin's cursor);
- public pages, which poll instead.

### Storage keys

| State | Where |
| --- | --- |
| Local auth session | localStorage `streamline.local-session` |
| UI preferences | `streamline.ui`: sidebar width 240–480 and collapse; open teams and `teamHiddenKinds`; item column widths; panel size; asset recap expanded; `showBoardCounts`, `showTeamCounts` |
| Theme | `streamline.theme` (light / dark / system; Dim was removed in v0.148.1 and a stored "dim" reads as dark) |
| View as | sessionStorage `streamline.view-as` |
| "Later" for a build | sessionStorage `streamline.version` |
| Board view; per-view settings | `streamline.board-view`; `streamline.view-settings` (+ server after 600 ms) |
| Dashboard preferences | `streamline.dashboard.v2` |
| Phone-only choices | `streamline.mobile-view` |
| Last version this browser ran, and whether the "App updated" card is on | `streamline.version.seen`, `streamline.version.notice` |
| Portal theme / status order / booking size | `streamline.portal-theme:<token>:<page>`, `streamline.portal-status-order:<token>`, `streamline.portal-scale:<token>` |
| Booking memory | `streamline.booking` |
| OS notifications already shown | `streamline.os-notifications.seen:<user>` |
| Last workspace opened | `streamline:last-workspace` |
| Calendar filters; local demo's holidays, leave, key dates and feeds | `streamline.calendar.filters.<workspaceId>`; `streamline.calendar.holidays.<ws>` and siblings (local provider only) |
| Visitor size per page | `useVisitorScale` keys (per portal link, per workspace booking link, shares, shared dashboard) |
| Booking editor auto-save switch; Task assets "Pick columns" choice; sheet card folded | localStorage, guarded (an in-memory fallback where storage throws) |
| Recent visits (local demo only) | localStorage; Supabase keeps them in `item_visits` |
| Last dashboard and workload reads (Supabase, v0.199.0) | IndexedDB `streamline-snapshots`, store `snapshots`, keys `<viewer>\|<workspace>\|all` / `\|person:<id>` / `\|team:<id>`; ignored after 7 days, cleared on sign-out (`snapshot-cache.ts`) |

UI stores rehydrate after mount, to avoid hydration mismatches.

### Unsaved-work guard

`beginUnsavedWork()` counts in-flight saves. `beforeunload` asks the browser to confirm while the count is above zero. Tracker autosave uses it, and since v0.161.0 every TanStack mutation does too (`guardMutations`, mounted in `src/app/providers.tsx`); it is not an offline queue.

### Connection guard (v0.90)

`src/lib/server-status.ts` is a small store: `ok`, `checking`, `down` or `offline`. The Supabase client is built with `monitoredFetch`, so every request reports a network error or 5xx (`reportServerFailure`) or an answer. A failure starts a probe, a `HEAD /rest/v1/workspaces?select=id&limit=1` with the anon key (any status under 500 is up); two failed probes 1.5 s apart mark it down, then it re-probes at 5, 10, 20 and 30 s. The browser's `offline` event counts after 2 s. A visible tab that has heard nothing for a minute probes once a minute. `ConnectionGuard` (mounted in `AppProviders`, so the login page and public links have it too) covers the page while down or offline, swallows keys except reload, and on recovery resumes paused mutations and invalidates every query; the doc and tracker savers re-send a save that failed (`onServerRecovered`). The snapshot also carries `since`, `failures` and `reason` (`unreachable`: no answer within 8 s; `error`: a 5xx, usually maintenance), and the cover words itself by them (`coverCopy`). The copy never names the backend. Local mode has no probe, only the offline state.

## 17. Database operations

### Heads and order

- **Heads:** migrations **0001–0168** (166 files; there is no 0069, and 0141 was renumbered to 0149 before it was ever applied), policies **0001–0040**.
- **`supabase/sequence.txt`** lists all 206 files in the order they were first applied (plus a comment header). The older part was taken from git history; every new file is appended. Each directory must also stay in numeric order (`tests/unit/sql-sequence.test.ts`).
- **Why the order matters.** Thirteen migrations (0005, 0010, 0013, 0015, 0043, 0050–0052, 0055–0057, 0059, 0070) call `private.*` helpers defined by policy files. "Every migration, then every policy" therefore stops at 0005 on an empty database (audit F-108).

### Migration runner

`scripts/db-migrate.mjs` (the `db:migrate` script, and `predev`/`prebuild` with `--if-configured`):

- **Configuration.** It fills unset variables from `.env.local`/`.env` and connects with `SUPABASE_DB_URL`.
- **Locking and the ledger.** It takes advisory lock `8163` and keeps `public.schema_migrations` (name, sha256/16 checksum, applied_at; RLS on).
- **Order.** Pending files run in **sequence order**. A file the list doesn't name runs after the listed ones, in directory order, with a warning. `tests/unit/sql-sequence.test.ts` fails until it is listed.
- **Transactions.** Each file and its ledger row run in one transaction.
- **Drift.** A changed checksum is reported, not re-run. Add a new file instead of editing an applied one.

| Command | Meaning |
| --- | --- |
| `npm run db:migrate` | Apply pending files in sequence order |
| `npm run db:migrate -- --dry` | List pending files (still connects and ensures the ledger) |
| `npm run db:migrate -- --baseline` | Record pending files as applied without running them |
| `npm run db:setup [-- --no-seed]` | Migrate, seed, switch `.env.local` to Supabase |

**Adding SQL:** next number in its directory → **append to `supabase/sequence.txt`** → `npm run db:migrate`. `npm run dev` and every Vercel build apply pending files against whatever `SUPABASE_DB_URL` names — in this repo's `.env.local`, production.

### Migration inventory

| # | Change |
| --- | --- |
| 0001–0010 | Initial schema and profile trigger; item links; trackers; realtime publication; direct messages and avatars; status roles; notification delivery; shared comment ids; invitations; item reads |
| 0011–0020 | Size column; Files column removed; covers; task booking and system entities; item assets; board-visit views; multiple assignees; asset completion; booking templates; board shares |
| 0021–0030 | Item references, backfill, scramble (since renamed to tickets); dashboard shares; asset activity; workspace lists; STAKEHOLDER; profile details; item shares and share access; durable departments, portal credentials, provenance and submissions |
| 0031–0040 | Portal presentation; submission claims; output rates; asset links; workspaces in realtime; value `board_id`; unified portal; form draft; saved blocks; `show_item_groups` |
| 0041, 0042 | RICH_TEXT type; LONG_TEXT "Brief" columns become RICH_TEXT |
| 0043 | `workspace_keeps_an_owner` deferred constraint trigger |
| 0044 | `board_columns.hidden_in_panel` |
| 0045 | `item_links.pairs` (hand-paired columns) |
| 0046, 0047 | DROPDOWN, PEOPLE types |
| 0048 | `board_columns.role` + unique (board, role) |
| 0049 | 13 more tables into realtime |
| 0050, 0051 | Tickets (`items.ticket`, prefix/counter, `next_ticket_numbers`); `rewrite_ticket_prefix` |
| 0052–0057 | Automations: rules, queue, marks, receipts, runs, capture triggers, sweep; heartbeat; events visible and in realtime; more triggers; keyword triggers; subitem moves |
| 0058 | Portal link settings (default range, theme switches, booking theme, headline, lead, sign-in) |
| 0059 | Published form name, time and booking counter; `count_form_booking()` |
| 0060, 0061 | Booking page scale 80–150 and its visitor switch |
| 0062 | `comments.parent_id` (replies) |
| 0063–0065 | "Stakeholder" columns renamed Department; Task Allocation description; duplicate Department column dropped |
| 0066–0068 | BRIEF type; RICH_TEXT "Brief" columns become BRIEF; `items.booking_brief` + backfill |
| 0070 | `comment_reactions` |
| 0071 | `workspace_snapshots` (no FKs, RLS on, no policies) |
| 0072, 0073 | PLAIN_DATE, TIME, DATETIME, BOOKED_AT; COUNTDOWN |
| 0074 | `enforce_listed_department()` trigger |
| 0075 | `board_columns.removed` |
| 0076 | Snapshot kind `before_wipe` |
| 0077 | `board_templates` |
| 0078 | REQUESTER type |
| 0079–0081 | 26 September audit: comments stay on their task; recurring receipts; a prefix rewrite keeps long numbers |
| 0082 | `workspaces.bug_board_id`; public `bug-screenshots` bucket (advisory) |
| 0083 | App development board built in (`boards.system = 'APP_DEVELOPMENT'`) |
| 0084 | `workspaces.bug_ticket_counter`, `next_bug_ticket_numbers()` (BUG_001 series) |
| 0085 | App development board drops Due date, Timeline, Department, Size, Assets recap |
| 0086 | `workspaces.join_key`: the `/invite/<key>` join link |
| 0087, 0088 | `item_assets.links` (list of {id,label,url,icon}), `block_id`, `block_name`, `block_links` |
| 0089 | Multi-workspace: `app_owners`, `is_app_owner()`, OWNER seats kept in step, shared people directory |
| 0090, 0091 | `boards.assets_fill_pic`, `assets_clear_pic`; `items.pic_from_assets` |
| 0092 | `subscriptions` (follows), SUBSCRIPTION notifications |
| 0093 | `item_favourites` |
| 0094 | PROGRESS column type |
| 0095 | `comment_checks` (checklist ticks keyed by `check_key`) |
| 0096 | `department_portals.column_layout` |
| 0097, 0098 | `workspaces.work_types` (`{workTypes, assets}`) |
| 0099 | `board_saved_views` |
| 0100 | `board_saved_views.is_default`, one per board, always shared |
| 0101 | LAST_UPDATED and BUTTON column types; `board_last_activity()` |
| 0102 | `boards.primary_action`: the toolbar slot, `{buttons, activeId}` since v0.80 (`toolbarSlot` reads the first, single-quick-run shape too) |
| 0103 | `boards.view_only`: view only for everyone (a safety catch; the personal one is `streamline.board-lock` in the browser) |
| 0104 | `board_status_since(board_id)` |
| 0105 | `item_baselines`, `save_board_baseline()` |
| 0106 | `workspace_members.weekly_hours` |
| 0107 | `docs` (page JSON or PDF), private `docs` bucket |
| 0108 | `tracker_sheets.item_id`, `asset_mapping`; `item_assets.tracker_sheet_id`, `tracker_row_id` |
| 0109 | `workspace_revisions`, statement triggers, deferred bump at commit, `bump_all_workspace_revisions()` |
| 0110 | `workspaces.size_scale` |
| 0111 | `profile_edit_guard()`: admins edit members' profiles; no session changes an email |
| 0112 | `is_team_member()` needs an active seat in the team's workspace |
| 0113 | `workspaces.description` |
| 0114 | pg_cron: daily delete of run-log rows older than 7 days, daily VACUUM, shorter automation command (only where pg_cron exists) |
| 0115 | `avatars`, `item-covers`, `bug-screenshots` take JPEG too |
| 0116, 0117 | Revisions cover the portal tables and comments; every board activity counts |
| 0118 | `portal_link_for_member()`: members read the portal link without the hash |
| 0119 | `workspaces.booking_form_published_by` |
| 0120 | `teams.board_visibility`, `members_can_edit` |
| 0121, 0122 | AWAITING_APPROVAL, MEMBER_JOINED, USER enum values; `workspace_invitations.needs_approval`, `my_waiting_workspaces()` |
| 0123 | `teams.board_edit`, `boards.follows_team`, `boards.edit_scope` |
| 0124 | `item_visits` |
| 0125, 0126 | Task Allocation PRIVATE / ADDED; allocator seats follow the board (`follow_task_allocation_seat()`) |
| 0127 | `booking_form_publications` |
| 0128 | `workspaces.join_needs_approval` (default on) |
| 0129 | `booking_form_publications` delete policy |
| 0130, 0131 | `department_portals.booking_closed_message`, `booking_closed_heading` |
| 0132 | `board_groups.role` ('INTAKE'), `intake_group_guard()`, "Booked by Form" |
| 0133 | Sessions can't create tasks in the intake group |
| 0134 | `items.booked_via` + guard, backfilled from the log |
| 0135 | `items.allocated_at`, backfilled, server-only |
| 0136 | Only booked tasks move into the intake group |
| 0137 | A board change raises `item_created` (arrived) and `item_moved` (left) |
| 0138 | Five definer functions locked from anon; counters capped |
| 0139 | `rewrite_ticket_prefix` treats a NULL admin check as no |
| 0140 | `workspace_keys(workspace_ids[])` |
| 0142 | Ownership columns fixed for sessions; delivery rules view scoped |
| 0143 | Subitem parent, intake promotion, linked tasks never share a board, no moves onto built-in boards |
| 0144 | Follows, baselines and favourites move with the task |
| 0145 | Comments: server clock, `created_at` fixed, `shared_id` rules |
| 0146 | People named in cells or on deliverables must hold a seat |
| 0147 | `ticket_taken()`, `can_edit_task()` |
| 0148 | `can_manage_team()` / `can_create_team()` admins only |
| 0149 | Column-level SELECT on `workspaces`, without `join_key` and `booking_key` |
| 0150 | `comment_pins` |
| 0151 | `booking_form_schedules` |
| 0152 | `private.booking_brief_kept`: `items.booking_brief` written once from a session, never changed or cleared |
| 0153 | `boards.landing_group_id` and `board_landing_group_guard` |
| 0154 | `board_saved_views` and `item_baselines` into realtime; `workspace_changed_within()` for catch-up |
| 0155 | `boards_with_new_items()` (the new-tasks dot; applied, then unused) |
| 0156 | Drops `boards_with_new_items()` |
| 0157 | The pg_cron tick posts only with work waiting or on the quarter hour (edits the live job's command in place) |
| 0158 | `booking_requests`, `booking_sendbacks` (one open per task), three activity types, send-backs bump the revision |
| 0159 | `intake_booked_tasks_only()`: nothing moves into Booked by Form from a session |
| 0160 | `values_naming_user(board_ids, user_id)`: My Work's and profiles' read, the jsonb test before the access check |
| 0161 | `board_item_counts(board_ids)`: every sidebar count in one read, under the caller's RLS |
| 0162 | Calendar: `workspace_holidays`, `leave_entries`, `calendar_key_dates`, `calendar_feeds`, their RLS, Realtime and revision triggers, `calendar_tasks()`, Vietnam's 2026–2027 holidays in every workspace |
| 0163 | `START_DATE` column type (enum only; boards get the column from `db:special-columns`) |
| 0164 | `calendar_tasks()` also finds tasks running from a Start day to a Due date |
| 0165 | `item_shares.from_booking`, `receipt_link`; backfill of shares for booked tasks whose receipt link opened |
| 0166 | `workspaces.workload_levels` jsonb (the workload gauge's level starts and window; null means the defaults; object CHECK; column SELECT granted to `authenticated`) |
| 0168 | Snapshot files in Storage: `workspace_snapshots.file_path`, `file` nullable, CHECK that one of them is set; the private `snapshots` bucket (50 MB, `application/gzip`, no policies: service role only) |

| Policy | Change |
| --- | --- |
| 0001–0010 | Base RLS and helpers; links; trackers; notification preferences; invitations; system entities; booking templates; read-only visibility; board shares; dashboard shares |
| 0011–0016 | Workspace lists; item shares; portal/departments/provenance (submission claims service-role only); membership before ownership; board SELECT without re-read (current `board_role_for`); saved blocks |
| 0017 | Automation rules (view / manage board) and runs |
| 0018 | `automation_events` readable by board viewers |
| 0019 | Board templates: members read and insert as themselves; creator or admin updates/deletes |
| 0020 | Comment edits need edit rights on the task (F-104) |
| 0021 | The App development board is members-only (`board_role_for`, manage, delete); its activities read by who sees it |
| 0022 | Board seats are someone else's to change; `owns_board()` |
| 0023 | Saved views: board viewers read shared and own, save private; shared ones are board editors' |
| 0024 | `item_baselines`: viewers read, editors write |
| 0025 | `docs`: members read, non-guests write (storage half replaced by 0032) |
| 0026 | Linked tracker sheets follow the task's edit rights; `can_edit_tracker_sheet()` |
| 0027 | Presence on `presence:app` (replaced by 0037) |
| 0028 | Team board access (`board_role_for` step), hidden teams, trackers and docs follow, admin-only settings |
| 0029 | Hiding a team touches the workspace row; `access_to()` |
| 0030 | Who can see / who can edit; guests only where added |
| 0031 | Task Allocation seats and own settings; Admin team admins-only; `can_see_team()` |
| 0032 | Storage follows access (docs bucket by doc rights; public buckets not listable) |
| 0033 | Share rows for managers only; `board_share_state()`, `item_share_state()` |
| 0034 | Activities: editors only, server clock |
| 0035 | Linked tracker sheets readable only with the task; `trackers_delete` |
| 0036 | Follows readable by owner or board viewers; notification inserts as the app writes them; `board_viewers()` |
| 0037 | Presence per workspace (`can_use_presence_topic()`) |
| 0038 | Checklist ticks by the update's author only |
| 0039 | Replies can be pinned |
| 0040 | `booking_requests`: no session access; `booking_sendbacks`: SELECT for people who can edit the task, no writes from any session |

**From the 26 September audit** (checked on a disposable stack first): migrations 0079 (comments stay on their task), 0080 (recurring receipts) and 0081 (a prefix rewrite keeps long numbers), and policy 0020 (comment edits need edit rights). They are the last four lines of `sequence.txt`.

`supabase/optional/automations_pg_cron.sql` is applied by hand only; since 0157 it schedules the gated command for new setups. 0114 prunes pg_cron's run log, which had grown to 337 of the database's 381 MB (the Free plan stops at 500 MB); the one-off `VACUUM FULL` that brought it to 53 MB was run by hand, since it can't run in a migration's transaction. 0082 and 0107 create their storage buckets as advisory: create the bucket by hand if the migration role can't.

### Seeds and data scripts

| Command | What it does |
| --- | --- |
| `npm run db:seed` | **Replaces** the seed workspace: demo Auth accounts (`SEED_PASSWORD`, default `Password123!`; admin `ADMIN_PASSWORD`, default `admin123`), a fresh bundle, new invitation links. Keeps members who aren't in the seed. Fixed on 26 September (F-109). **Never against production.** |
| `npm run db:seed:topup` | Adds seed extras with `on conflict do nothing`, mapping live groups and columns by name. The safe way to add demo content to a hand-edited workspace. |
| `npm run db:seed:rework` | Dry run by default; `--apply` inserts status changes that send some finished demo work back (to review, or reopened) before its final Done, so the dashboard's Sent back has data (`seed-rework.ts`, also run by the local seed). `--share` sets the fraction of eligible tasks. Only adds rows; a rerun adds nothing. Applied live 2026-09-27 with `--share 0.8`: 224 changes on 112 tasks, from 1.6% to about 28% of finished work. |
| `npm run db:special-columns [-- --dry]` | Adds missing special columns to every board, archived and system ones included. |
| `npm run db:snapshot:rehearse [-- --snapshot <id\|latest>]` | Captures, refills every table inside a rolled-back transaction, and compares fingerprints (a schema-change round-trip test). Locks every table for about 10 s. |
| `npm run tickets:dedupe [-- --apply]` | Renumbers tickets shared outside link chains. |
| `scripts/add-user.mjs`, `refresh-demo-data.mjs`, `archive-fixture.mts`, `add-stakeholder-column.mjs` | Admin and fixture tools. They write data. |

### Snapshots and restore (v0.40)

- **Where.** Settings → Snapshots, on Supabase only, for admins. The code is `src/server/snapshots.ts`, using a direct `postgres` connection.
- **Capture:**
  - one `repeatable read read only` transaction;
  - every public base table except `schema_migrations` and `workspace_snapshots`, each as `json_agg`;
  - a header `{format:"streamline-snapshot", version:1, name, createdAt, createdBy, appVersion, schemaVersion, tableCounts}`;
  - gzip level 9, uploaded to the private `snapshots` bucket at `<id>.json.gz` (`file_path`), with the row holding only what the list shows (since v0.214.0, migration 0168).
  - If Storage cannot be reached, the file goes in the row's `file` (`bytea`) instead, so a safety snapshot before a restore, wipe or delete never fails for it. Rows from before 0168 hold their file there too.
  - **Moving.** `moveSnapshotsToStorage` (`POST /api/snapshots/move`) copies each file still in a row to the bucket, reads it back and compares it, and only then empties `file`; once none are left it runs `VACUUM FULL` so the space goes back to the database. The Snapshots page starts it once per visit while any are left, and shows "N still in the database" with a Move to file storage button after a failure.
  - Auth users and Storage files are **not** included.
- **Actions:**
  - download (`streamline-<name>-<time>.json.gz`);
  - upload (≤4 MiB; gz or plain JSON; refuses damaged, foreign or newer-version files);
  - delete.
- **Restore:**
  1. type **RESTORE** (the password check is off: `RESTORE_NEEDS_PASSWORD = false`);
  2. take advisory lock 7 441 902 (409 if busy);
  3. take a safety snapshot "Before restoring “…”";
  4. in one transaction with `session_replication_role = replica` (triggers and FKs off; `statement_timeout` 55 s): TRUNCATE every current table, then refill from the file via `jsonb_populate_recordset … overriding system value`, keeping columns present in both;
  5. reset identity sequences;
  6. stamp `restored_at`.
  - A blocking screen covers the initiating tab, then the page reloads.
- **What a restore really means:**
  - it covers the **whole database** — every workspace;
  - tables absent from an older file come back **empty**;
  - pending automation work is restored too;
  - skipped tables aren't shown;
  - the file contains live share, portal and invitation tokens and the booking key, so treat it as a secret (F-118).

### Danger zone: wipe all board data (v0.46)

- **Who and what's needed.** Admins/owners only, with **their password** (checked by a throwaway sign-in). It shares the restore's lock and takes a "Before wiping board data" snapshot first (`before_wipe`, 0076).
- **In one transaction it deletes:**
  - activities, notifications, automation runs and portal submissions that pointed at boards or tasks;
  - every non-system board (with cascades), and the tasks on built-in boards;
  - every spreadsheet.
- **What stays:**
  - Task Allocation keeps its columns, groups and rules;
  - settings, lists, teams and people.
- **Tickets.** "Start tickets again from CP_001" (`resetTickets`) sets the counter to 0.
- **Knock-on effects:**
  - team receiving boards are unset (FK), so bookings go to Task Allocation;
  - portal provenance rows go (FK cascade);
  - departments then have no work, which is what exposed F-101.

## 18. Deployment, build identity and updates

- **Vercel** (`vercel.json`): Next.js, `npm ci --legacy-peer-deps --include=dev`, `npm run build`, functions in `sin1`, no `crons`. `prebuild` applies pending SQL whenever `SUPABASE_DB_URL` is set; `SKIP_DB_MIGRATE=1` bypasses it.
- **Production:** `https://rmit-streamline.vercel.app`, on the team's Supabase project in ap-southeast-1.
- **Task links** sign with `BOOKING_LINK_SECRET` when it is set, else a secret derived from `SUPABASE_SERVICE_ROLE_KEY` (§12). It is not in `.env.example`; setting it later changes every task link already given out.
  - `SUPABASE_DB_URL` must be the session pooler: the direct host is IPv6-only.
  - `NEXT_PUBLIC_*` values are Vercel "Config", not Secrets.
- **GitHub workflows:**
  - `db-migrate.yml` applies SQL on pushes to `main` that touch it, or on manual dispatch.
  - `supabase-keep-alive.yml` runs `SELECT 1` four times a day.
  - `automations.yml` (every 5 minutes) is kept but idle.
  - The automation driver is pg_cron (§13e).
- **Build identity.** `next.config.ts` bakes the version, build id and timestamp into the build.
  - The build id is the first of `VERCEL_GIT_COMMIT_SHA`, `GITHUB_SHA`, `BUILD_ID`, `git rev-parse` or `local-…`, cut to 12 characters.
  - `/api/version` reports what the server is running.
- **Update notice.**
  - **Watching.** `VersionWatcher` (app shell only) checks on mount, every 30 s while the tab is visible, and on visibility, focus and online events. Any different build id or version counts as new, a rollback included.
  - **The card.** A compact card in the corner reads "v{x} is ready"; What's new fetches `/api/changelog?since=<running>`. Later is remembered per build and tab; Refresh reloads.
  - **Where it's absent.** Portal, share, booking and public-dashboard pages never check (F-190).
- **Changelog.** `src/lib/changelog.ts` gets an entry for every version bump. `tests/unit/changelog.test.ts` requires the top entry to equal `package.json`'s version. Small changes bump the patch; features bump the minor.

## 19. Testing and verification

### Commands

| Command | Scope |
| --- | --- |
| `npm run lint`, `npm run typecheck`, `npm test`, `npm run check` | ESLint; `tsc --noEmit` (tests included); Vitest; all three in turn |
| `npm run test:e2e` | Playwright, local provider, `:3100`, one worker, Desktop Chrome 1440×900. Run it with `SKIP_DB_MIGRATE=1`: its web server is `npm run dev`, whose `predev` migrates the database `.env.local` names |
| `npm run test:e2e:supabase` | `supabase-smoke.spec.ts` with `E2E_PROVIDER`/`PW_PROVIDER=supabase`. It loads `.env.local` into the test process, so run it only where that names a disposable database |
| `npm run test:e2e:deployment` | Smoke tests against `E2E_BASE_URL` (defaults to production — it writes), signed in as `E2E_EMAIL` / `E2E_PASSWORD`; every test skips without them |

`npm run check` includes no Playwright and no build. The baseline on 26 September: lint clean (6 warnings), typecheck clean, 950/954 unit tests. The 4 failures were 5 s timeouts under load (booking-wizard ×2, xlsx ×2); all pass when run alone (F-122).

### Coverage map

- **Unit (106 files after the audit), by area:**

  | Area | Files |
  | --- | --- |
  | Automations | `automation*.test.ts`, `quick-runs` |
  | Booking | `booking*` |
  | Portal | `portal-*`, `stakeholder-portal` |
  | Tickets and search | `ticket`, `search-service` |
  | Columns | `special-columns`, `column-roles`, `countdown-column`, `date-time-columns`, `dropdown-column` |
  | Boards | `board-templates`, `board-service`, `board-archive`, `board-filtering` |
  | Dashboard | `dashboard-*` |
  | Tracker | `tracker-*` |
  | Rich text | `rich-text*` |
  | Collaboration | `comment-reactions`, `task-journey` |
  | Snapshots | `snapshot-file` |
  | Seeds | `seed-*` |
  | Database | `sql-sequence` |
  | Audit | `audit-2026-09-26`, `automation-stripped-payloads`, `guide-content` |

  Plus component tests under `tests/unit/components`.
- **E2E (32 specs):** auth and navigation, boards, groups and items, column types and layout, filters/sort/DnD, views, cross-view sync, permissions, teams and members, onboarding, account, notifications, updates, assets, covers, tickets, trackers, booking, the portal, board sharing, mobile layout, a large board, accessibility, the version check, and the Supabase and deployment smokes.
- **Not covered by any test:**
  - automations in the browser;
  - replies, collapse and the delete badge;
  - reaction UI;
  - snapshots, restore and wipe (API or UI);
  - saved templates in the UI;
  - special-column remove/restore in the UI;
  - Format menu and Countdown cells;
  - "Used as";
  - resizing (item column, sidebar);
  - the loading screen;
  - any `src/server/*` route;
  - SQL triggers and policies added since 0040.
- **Stale specs (F-193):** `boards-lifecycle` (old templates), `column-types` (a Link column named "Brief"), `booking` (expects a full requester name).

### A disposable Supabase for backend tests

Set this up whenever RLS, a server route, a trigger, the runner, a restore or a wipe needs a real database. It was proven on 26 September.

1. Start Docker Desktop. In a separate folder, run `npm i supabase`, then `npx supabase init`.
   - In `config.toml`, switch off the dashboard section, `local_smtp`, `edge_runtime`, analytics, `storage.vector` and `db.seed`.
   - Then run `npx supabase start`.
2. `git worktree add --detach ../_streamline_sb HEAD`, then `npm ci` in the worktree.
   - Give the worktree its own `.env.local` with **only** the local stack's URL, keys and `postgresql://postgres:postgres@127.0.0.1:54322/postgres`. No script can then fall back to production.
3. In the worktree: `node scripts/db-migrate.mjs`, `npx tsx scripts/db-seed.mts`, `npx tsx scripts/ensure-special-columns.mts`.
4. Run the app with `SKIP_DB_MIGRATE=1 npx next dev --port 3300`.
   - Point Playwright at it (with `E2E_PROVIDER=supabase`), or probe PostgREST with each persona's JWT from `/auth/v1/token?grant_type=password`.
5. Reset with `npx supabase db reset`, then steps 3–4 again. Remove everything with `npx supabase stop` and `git worktree remove`.

### Since v0.91

- **The stack's ports moved** to 55321 (API) and 55322 (database) in November, because Windows reserved 54232–54331 after a restart; the worktree is `../_streamline_sb` (app on :3300) and the stack folder `../_streamline_sbstack`. If Docker restarts the containers itself they have no host ports: `npx supabase stop`, then `start`.
- **Never run scripts from the main checkout:** its `.env.local` points at production. Audit and check scripts live in the worktree's `.audit/` (not committed).
- **Stack-only suites:** `sbstack-booking-allocation` (runs only with `SBSTACK=1` against a local database), `asset-system-supabase.spec.ts` (two people over realtime and RLS), `scripts/tracker-sheet-rls-check.mjs`.
- **Unit suites added** include `item-move-to-board`, `reallocate-and-intake`, `allocation-time`, `clear-archive`, `assets-recap-settings`, `dashboard-drill-amount`, `automation-board-moves`, `booking-routing`, `booking-past-bookings`, `tracker-grid-ops`, `tracker-asset-linking`, `tracker-wrong-types`, `tracker-nonasset-rows`, `tracker-move-into-sheet`, `item-link-skips`, and the form schedule, pin and check rules. About 1,720 tests in all at v0.153.
- **Known flakes:** a full run can hit 5 s timeouts under load (the xlsx round trip among them); each passes alone.
- **Stale e2e tests** listed here at v0.153 were fixed in v0.156.1 (22 updated to the current app).

### Since v0.153

- **Counts at v0.170.1:** 1,855 unit tests in 195 files (`npx vitest list`); 329 Playwright tests in 52 files on the default config (`npx playwright test --list`), 53 spec files with the deployment smoke.
- **The disposable stack's ports** are now 44321 (API) and 44322 (database), set in `../_streamline_sbstack/supabase/config.toml`; the worktree app stays on :3300.
- **Unit suites added:** `short-links`, `landing-group`, `internal-portal`, `portal-team`, `brief-source`, `inline-text-doc`, `dashboard-activity`, `dashboard-local-date`, `tracker-sheet-ops`, `tracker-new-sheet-for-item`, `write-holds`, `batched-writes`, `quick-saves`, `unsaved-mutations`, `components/board-cell-batching`, `components/doc-saver`, `item-feed`, `booking-send-back`, `booking-task-link`, `item-openings`, `automation-time-condition`.
- **E2E specs added:** `internal-portal` (removed in v0.190.0), `dashboard-drill`, `tracker-sheet-ops`, `quick-edits` (bursts sampled every 25 ms for flip-backs, then reload), `automation-builder`, `activity-links`, `booking-send-back`, `booking-task-link`.
- **Stack-only specs** (need `E2E_PROVIDER=supabase` against the disposable stack): `live-sync-supabase` (two people, board, panel, shell, sheets, docs, Gantt, portal, dashboard, automations, members), `booking-send-back-supabase`, `task-link-supabase`, `automation-fire-supabase`, and the guarded `stress-supabase`.
- **Seeding a fresh test browser** takes several seconds on this machine; first-load waits in account and onboarding specs are 30 s.
- **`next build` type-checks tests too**, with `noUncheckedIndexedAccess`; a test type error stops a deploy.
- **Don't use fixed calendar dates** in tests whose seed stamps values with the real now (`nineAmAfter(days)`).

### Since v0.170

- **Files at v0.193.0:** 214 unit test files, 69 Playwright spec files (counted; the runners were not asked to list cases for this update).
- **Unit suites added:** `group-mentions`, `brief-batch`, `count-batch`, `calendar`, `calendar-model`, `start-day`, `update-tags`, `tag-chip`, `link-targets`, `cell-spans`, `formulas`, `formula-suggestions`, `sheet-formulas`, `sheet-headings-sync`, `cell-value-bar`, `pic-guard`, `portal-audience`, `automation-icon`.
- **E2E specs added:** `leave-intake`, `link-targets`, `pic-guard`, `portal-members` (with `portal-helpers.ts`), `sheet-asset-sync`, `task-journey`, `task-share`, `task-trackers-section`, `tracker-cell-menu`, `tracker-merge-formula`, `tracker-value-bar`. `internal-portal.spec.ts` went with v0.190.0; `views-and-routing` checks that `/trackers` redirects keeping its query.
- **Stack-only specs added:** `calendar-supabase` (tasks, holidays, leave under RLS, the feed and its replacement), `start-day-supabase`, `portal-members-supabase`, `update-tags-supabase`, `team-load-supabase` and `team-soak-supabase` (sixteen people; §15).
- **Dates in booking tests** are typed so they never fall into the past, since the form refuses a passed Needed by (v0.191.0).

### Since v0.193

- **Files at v0.198.2:** 221 unit test files, 73 Playwright spec files (counted; cases not re-listed).
- **Unit suites added:** `workload-gauge` (levels, spreading, shares, elsewhere, history), `workload-data` (asset lines vs Size, rates), `workload-snapshot` (gauge and history tasks equal with and without `workloadOnly`, today and years on), `work-hours-capacity`, `task-deadline`, `task-deadline-services` (`keepDeadline` on every asset path, `heldAtAssets`), `upload-fallback`.
- **E2E specs added:** `workload-gauge` (profile, dashboard and hover card agree; lists add up; Settings → Workload), `task-deadline` (both prompts, Don't save). `sheet-asset-sync` now answers the sheet-header question (Leave as is) and passes again (v0.198.2).
- **Stack-only specs added:** `workload-live-supabase` (two people; a team page's gauge follows another person's asset change), `avatar-upload-supabase` (the JPEG retry against the stack's storage with the WebP request dropped).
- **Audits** for the gauge (every gauge, history point and focused read recomputed from raw rows, read-only) were run on the stack and on live Contents (0 problems); the audit script is not committed.

### Since v0.198

- **Files at v0.202.0:** 225 unit test files, 73 Playwright spec files (counted; cases not re-listed).
- **Unit suites added:** `dashboard-revision-read` (`dashboardTag` and the unchanged answer), `pending-people`, `booking-form-pdf`, `booking-date-question` (`dateAnswerProblem`, formatting, the schema). `booking.test.ts` covers the booker as the recorded actor and saved-block update and duplicate; `format-activity.test.ts` the "booked" wording; `asset-links.test.tsx` the hover chips (hidden in the row until hover).
- **E2E specs:** no new files. `booking.spec.ts` gains the date question (add, publish, book, errors, brief, v0.201) and saved blocks duplicated and edited in the menu (v0.202); `task-deadline.spec.ts` counts from the demo's dates, which follow today (it failed once the day moved).

### Evidence rules

- A local-provider test proves UI behaviour, not RLS, triggers or server routes.
- View as is not a sign-in.
- Record which environment each result came from; the audit's `COVERAGE.md` does.

## 20. Troubleshooting

| Symptom | Likely area | Check |
| --- | --- | --- |
| Unexpected demo content | Provider fallback / another origin | Config warning; port and profile |
| `npm run dev` fails before Next starts | Migration hook | `SUPABASE_DB_URL`, runner output, `SKIP_DB_MIGRATE` |
| Fresh database stops at `0005` ("schema private does not exist") | Order | Use the current runner (`supabase/sequence.txt`) |
| `db:seed` crashes with `UNDEFINED_VALUE` | Old seed script | Use the fixed `scripts/db-seed.mts` |
| New SQL file warns "not in supabase/sequence.txt" | Sequence | Append it; `sql-sequence.test.ts` fails meanwhile |
| Portal booking says "Pick which department this is for." | F-101 before v0.49.1 | Update; or the name isn't on Settings → Departments |
| A colleague's name changed after a booking | F-102 before v0.49.1 | Update; rename them back in their profile |
| Searching "c" or "cp" shows every ticketed task | F-112 before v0.49.1 | Update |
| An automation "does not fire" | Runner or rule | Is something calling the runner (heartbeat, `cron.job`)? Is the queue growing (`automation_events where processed_at is null`)? What does `automation_runs` say — skipped runs carry the reason |
| A notify rule tested on yourself does nothing | Actor exclusion | "Nobody to tell": test with a second person |
| A recurring rule fails every hour | F-105, before 0080 | Deploy, so 0080 applies |
| "When a column is cleared" never fires on Supabase | F-106 before v0.49.1 | Update |
| The board's automation ring never stops | Stuck claimed events (F-115) | Release old `claimed_at` rows |
| Automations never fire in local mode | By design (F-181) | Only quick runs run locally |
| A special column vanished | Removed, not deleted | Add the type back from the picker: its values return |
| "A Booking time column belongs on Task Allocation only." | BOOKED_AT guard | Use a Date + Time column |
| Department value refused | Trigger 0074 | Add it to Settings → Departments, or pick a listed one |
| Ticket refused as "already …" | Uniqueness | Another task holds it; typed tickets are checked workspace-wide |
| Prefix change produced duplicate tickets | F-107, before 0081 | Deploy, so 0081 applies; then `tickets:dedupe` |
| Board can be read but not edited | Visibility precedence | Ownership, explicit seat, admin, team visibility |
| Added person cannot sign in | Pending onboarding | Finish the join link |
| Booking, share or member creation fails while boards work | Service-role routes | Server key, route logs, token/key, migrations |
| Snapshot restore emptied a table | Older file | Restore the automatic "Before restoring" snapshot |
| Restore or wipe says another is running | Advisory lock | Wait; one runs at a time |
| Tab shows an update card after a rollback | Build identity | Any different build counts as new |
| Avatar or cover upload fails | Storage | Size and type, the bucket, write policies |
| Another person sees stale data | Realtime / RLS | Publication, subscription, readable rows |
| Spreadsheet formula imports blank | Cached results | Save the workbook with results (formulas always come in as values) |

For a persistence defect, capture the provider, route, role, ids, operation and exact error. Follow the path hook → service → repository → row mapping → policy. Don't start with a reset.

### Since v0.91

| Symptom | Likely area | Check |
| --- | --- | --- |
| A deleted team (or other row) comes back on refresh | RLS refused the delete silently | A policy-gated delete must ask for the row back and throw when none comes |
| A page stays stale after a change only some readers make | Realtime delivers only rows the reader may read | Touch the workspace row (as team access does) or add the table to the revision triggers |
| Public link, portal or share never refreshes | Revision triggers | The table is missing from `note_dashboard_statement` |
| "new row violates row-level security" after a save that looked fine | A linked or follow-on write the person may not make | Try each such write on its own and report it (as linking does) |
| Upload fails in Safari with "mime type not supported" | WebP not encodable | `encodeCanvas` falls back to JPEG; buckets take JPEG (0115) |
| A PIC reverts to another person | Two people share a name | `cellNameFor` writes a unique name, else the email |
| Database size climbing | pg_cron's run log | 0114 and its schedule |
| "Former member" in a spreadsheet's people cells | The people directory isn't set | Call `useTrackerPeopleDirectory()` where the grid or dialog renders |

### Since v0.153

| Symptom | Likely area | Check |
| --- | --- | --- |
| "Booked by Form takes new bookings only. Nothing moves back into it." | Intake rule (0159) | By design: move it to another group instead |
| "Someone moved this task a moment ago." on Allocate | Concurrent allocation (`MOVED_MEANWHILE`) | Reload; the other person's allocation stood |
| "This task is already waiting on its requester." | One open send-back per task | Recall it first, or copy the existing link |
| Send again stays disabled for the requester | `NOTHING_CHANGED` | The form must differ from what was sent; a reply alone is not enough |
| Requester's link says it expired or was already used | 14-day, one-time link | Send it back again for a new link |
| A task link says the team turned them off | `review.shareTaskLink` is off on the live form | Switch Link to the task back on; links reopen unchanged |
| Every task link changed | The signing secret changed | `BOOKING_LINK_SECRET`, or the service role key when it is unset |
| Open in its board is missing on a shared task page | Openings are asked as the caller | Not signed in, or their session can't read the board, or the board is archived |
| A change made just as a page opened shows late | Realtime catch-up | `workspace_changed_within` exists (0154) and the channel's `catchUp` binding |
| Automations fire, but only every quarter hour from the clock | Tick gate (0157) | Expected for schedules; app changes still fire at once through the nudge |
| A time condition fires at the wrong hour | Timezone | `AUTOMATION_TIMEZONE`; the check reads the event's time, not the drain's |

### Since v0.170

| Symptom | Likely area | Check |
| --- | --- | --- |
| "X has assets on this task. Move them first." | PIC lock (v0.190.1) | Move or reassign their asset lines, then change the PIC |
| A requester's task link says it was replaced | New link cleared `receipt_link` | Copy the new address from the task's Share dialog |
| A requester's task link asks for a sign-in or password | The share is Workspace-only or has a password | By design: the link hands over to the share's page |
| A booked task has no task link on its receipt | The form's Link to the task was off at booking time, or making the share failed (logged) | A share made later from the Share dialog has its own `/share/item/` address, not the receipt's |
| A member is still asked for the portal password | No bearer reached the route, or the seat isn't ACTIVE and non-guest | Signed in? `portal-transport.ts` sends the session; `?as=guest` always shows the guest view |
| All work missing from the portal | Not an admin and can't edit Task Allocation | `canUseInternalPortal`; Requests is the member view |
| Reset booking answers "Already resetting." | Advisory lock | Another reset of that task is running |
| A task's status shows Waiting allocation, Sent back or Archived | Special status | Display only; the real status is underneath |
| A Start day or Due date edit asks about the Timeline | Dates kept in step | Fill/Update or Leave empty/Keep; automations never overwrite |
| A tag shows only "task" with a lock | The reader can't open it, or it was deleted | By design |
| "The sheet kept changing while saving." | Many people saving one sheet | The edits stay and save with the next edit (`CONTENDED_ROUNDS`) |
| A merge is refused on a task's sheet | The merge would cover an asset-read column | Merge only within the first asset column, or change the mapping |
| An old `/trackers/…` link | Renamed (v0.193.0) | It redirects to `/spreadsheets/…` |
| The board shows no automation icon | Only quick runs, or every rule is off | Automations is in the board menu |

### Since v0.193

| Symptom | Likely area | Check |
| --- | --- | --- |
| A gauge reads Away | No hours available in the window | Everyone in scope is on leave or the days are closures; or the team has no active non-guest members |
| A gauge reads Unknown, or a task shows No estimate | Work in the window has no hours | Its asset types have no rate (Settings → Asset types), or a task without assets has no Size |
| A task's Size doesn't move the gauge | It has asset lines | Assets set the hours; the Size counts only with no asset lines (v0.198.0) |
| A big task barely moves this fortnight | Spreading | Hours are spread from its start (or today) to its due date; only the window's share counts |
| A team card lists hours "elsewhere" | Other teams' people work on its boards | Counted for their own teams (`teamShareOf`) |
| Someone's capacity looks wrong | Work hours on their profile | Whole span × 5 days, 9 to 5 when unset; the seat's `weekly_hours` is no longer read |
| Profile or team gauge differs from the dashboard card | A focused read missing rows | Compare `?person=`/`?team=` with the whole read; linked copies must come with `linkedClosure` |
| Changing a due date asks "Assets due later" | The date rule | Move brings the assets in; Don't save keeps everything |
| A due date or Timeline end won't go earlier than chosen | `heldAtAssets` | It stops at the latest asset line, done lines included |
| A photo upload says it couldn't reach the server | Both WebP and the JPEG retry got no answer | Network, an extension, or the storage endpoint; a server refusal shows its own message |

## 21. Development change guides

### Adding a column type

Touch, at least:

- `COLUMN_TYPES`, labels, widths and default settings, and `COLUMN_TYPE_PURPOSE` (`column.ts`);
- the value union with `emptyValueFor`/`isEmptyValue` (`item.ts`);
- `column-type-icons.ts`; alignment in `board-model.ts`; the sort key in `board-filtering.ts`; `column-display.ts`;
- `item-link-sync.ts` (map it? translate it?);
- **`cell-renderer.tsx`** — its switch has no exhaustiveness guard, so typecheck won't catch a missing case;
- `group-summary-row.tsx`; the Format menu if it has a format; `column-type-picker.tsx` (which group; one per board?);
- automation set-value support in `rule-builder.tsx`; booking and portal mapping if it carries booking data;
- a forward migration for the enum value, appended to `sequence.txt`.

A special type also needs `SYSTEM_COLUMN_TYPES`, `ensureSpecialColumns` and `db:special-columns`.

### Adding an automation trigger or action

1. Extend `AUTOMATION_TRIGGER_KINDS`/`TRIGGER_TIMING` or the action union (`automation.ts`).
2. Add matching or execution in `automation-engine.ts`.
3. Validate it in `automation-service.ts`.
4. Describe it in `describeRule`, and add a builder control in `rule-builder.tsx`.
5. Raise the event in the Supabase capture trigger (a migration) **and** in the local repositories' `raise()`.
6. Test it on the local provider **and** against the stripped-null payload shape the database sends (see `automation-stripped-payloads.test.ts`).

jsonb enforces no types: coerce numbers read from rules.

### Changing SQL

1. Add the next number in its directory.
2. Append it to `supabase/sequence.txt`.
3. Make it idempotent (`if not exists`, `create or replace`).
4. Test it on a disposable database (§19).
5. Run `npm run db:snapshot:rehearse` when a table changes, so snapshots still round-trip.
6. Draft it in the disposable worktree and apply it to the stack first; only then copy it here. A file in this checkout can go live with the next build.
7. Revoke new definer functions from `anon` explicitly; coalesce NULL helper results before NOT; give a new `workspaces` column its own `grant select (…) to authenticated`; add a table that a dashboard, portal or share reads to the revision triggers; ship a revoke one deploy after the code that stops needing the grant.

Pushing to `main` applies it to production. Check `schema_migrations` before claiming a file is or isn't live.

### Changing permissions

Change `permissions.ts` and the SQL helpers and policies together. Exercise these cases:

- owner, explicit editor, explicit viewer;
- admin, member, guest;
- team member, private board, system board;
- inactive member.

Use real Supabase sessions; View as and the local provider can't verify RLS.

### Adding a repository capability

1. Start from `src/data/repositories/index.ts`.
2. Implement it for local, Supabase and memory (read-only).
3. Wire it into `createServices`, the query keys and invalidation.
4. A new local store needs a `DB_VERSION` bump, an upgrade step, export/import handling and seeding. SQL persistence needs a migration, policies and a sequence entry.

### Changing booking or the portal

- **What to review, together:**
  - the version-2 template and legacy migration;
  - Zod and template validation;
  - service routing and `mapBookingToColumns`;
  - the requester directory (local **and** `src/server/requesters.ts`);
  - brief composition;
  - wizard steps and browser memory;
  - editor draft and publish, templates and saved blocks;
  - allocation mapping;
  - the portal's gate, `scopeWithItems`, projection and synthetic board.
- **What to test:** the public-key, member and portal paths, with and without department ids, and direct routing versus Task Allocation.
- **Trust rule:** never trust an actor, team or department id from the body.
- **The portal's two audiences.** A change to what guests see must keep members' Requests in step (`PortalPage` with `member`), and a member-only path must keep reading through the member's own session (`internalBoard`, `TaskPanelHost`) or the bearer check (`portalViewer`), never the service role's view.

### Changing sharing, templates or snapshots

- **Shares.** Review the gate, password and expiry, the projection, and removed-column filtering. A task share may also be a booking's receipt link (`receipt_link`): keep `BookingTaskLinkService.admit` applying the same rules, and keep New link retiring the receipt address.
- **Templates.** Keep `remapTemplateIds` covering every id a new part can carry.
- **Snapshots.** Keep `EXCLUDED_TABLES` and the restore column intersection in mind, and rehearse.

### Working with this Next.js version

Follow `AGENTS.md`: read the relevant guide under `node_modules/next/dist/docs/` before changing Next.js code. Route params are promises; await them.

### Keeping documentation current

Update this file, `README.md` and the in-app guide (`src/features/workspace/documentation/guide-content.ts`; `tests/unit/guide-content.test.ts` checks its structure) when you change:

- routes, roles, scripts, schema heads, providers or domain types;
- user workflows.

Historical design notes in `docs/` and audits in `Test_prompts/` stay dated.

## 22. Documentation discrepancies and implementation limits

| Earlier assumption | Current implementation |
| --- | --- |
| Migrations then policies is a valid order | Only `supabase/sequence.txt` order builds an empty database |
| Tickets look like `TA-7441` | `CP_014`, from a counter; `TA-` references were renumbered by 0050 |
| Linked tasks keep separate deliverables | They share one set of lines (v0.19) |
| A board may have several Status or Due date columns | One of each special type; others are plain Date columns |
| Deleting any column deletes its values | Special columns are only removed from the board |
| The booking brief is copied into the description | It lives in the Brief column (and `booking_brief`); the description holds only what found no column |
| A booking keeps whatever name was typed for anyone | Nobody in the member list is renamed; only someone new takes the typed name (v0.49.1) |
| The portal can book only for departments with work | Any listed department, by id or by name (v0.49.1) |
| The dashboard is three tabs, refreshed every 15 s | One report, 60 s while visible; the public link polls in the background too |
| Automations run in the browser | A server drains a database queue; the local provider never does |
| GitHub Actions drives automations | pg_cron does; the workflow is idle |
| Settings has Lists, View and Data (Storage) | Workspace (Overview, Tickets, Teams), Lists (Departments, Asset types), People (Roles), You (Appearance), Data (Snapshots, Danger zone; Supabase admins only), Help (Guide, About) |
| Local mode can export and import its data | The controls went with Settings → Storage (v0.47.3); only Reset demo data remains |
| Restore asks for your password | It asks you to type RESTORE (the password check is switched off) |
| Two tasks can be open at once (changelog 0.20.0) | One task at a time; the release meant two browser tabs |
| Every folded column gets a summary (changelog 0.29.0) | Seven types show none |
| Members can create and run teams | Workspace admins only (0148, v0.150.1); anyone may leave |
| A team member edits every board of the team | The team's "who can edit" decides (ADDED by default) |
| Task Allocation follows the Admin team | It has its own seats and settings; the Admin team is admins-only |
| The booking form has Details and Deliverables steps | Essentials and Assets (v0.105) |
| Templates in the form editor | Saved forms (v0.152), published or scheduled |
| A cron job switches scheduled forms | Nothing switches them: the live form is resolved at read time |
| Any editor ticks a checklist | Only the update's author (v0.151.1) |
| `/api/book` books twice on a retry | Idempotent within an hour (v0.149.6) |
| A change to a linked task fails when the other side is view-only | It saves, and the other side is skipped with a message (v0.153.0) |
| The Dim theme | Removed (v0.148.1) |
| Booked tasks can be moved back into Booked by Form | Nothing moves in, booked or not, in the app and the database (0159) |
| Allocating lets you pick a group | It picks a board; the task lands in the board's landing group (v0.156.1) |
| `/book/<slug>/<key>` and `/portal/<token>` are the public links | `/<ws>/booking` and `/<ws>/portal`; the old ones redirect (v0.156) |
| "Stakeholder portal" or "Guest portal" in the UI | One Portal (v0.190); the code keeps the old names |
| An Internal portal page for admins and allocators | All work, a view of the Portal (`?scope=all`); the old address redirects (v0.190) |
| Members type the portal's password like guests | Members skip it on the server's word for their session (v0.190) |
| The pop-up has Updates and Activity tabs | One merged feed with options saved in the view (v0.166–v0.167) |
| Sending back posts an update | Only the activity records it, note included; the resubmission still posts one (v0.170) |
| A resubmission may send the same form again | It must change something (v0.170) |
| Replies stay on their own linked task | They are mirrored while Updates and replies is in sync (v0.165) |
| A board's task count carries a new-tasks dot | Removed in v0.165.0 (0156) |
| Tracker sheets save 600 ms after an edit | 2 s idle, at most every 10 s (v0.160) |
| "Trackers" in the UI, `/workspace/<ws>/trackers` | Spreadsheets, `/spreadsheets`; the old address redirects; the code keeps tracker (v0.193.0) |
| A sheet's band rows are Phase/Channel, or Heading/Subheading | Data row, Sheet/asset header, Sheet header (v0.187.0) |
| Unlinking renumbers nothing | The newer task takes the next ticket (v0.173.3) |
| A task link is a bare signature, closed only by the form switch | It opens the task's share; Share settings and New link govern it, the form switch only decides new bookings (v0.191.0) |
| The board header always shows the automation icon while a rule is on | Only for rules that run by themselves (v0.193.0) |
| The Calendar has month, agenda, roster, density and lines views, and drag to move (changelog 0.175–0.176) | Year heat map and week only; no drag (v0.178.0) |
| A board's Due date and Timeline are independent | With Start day they are kept in step, asking before overwriting (v0.177) |
| Capacity comes from a seat's weekly hours (Members → Hours) | From the profile's work hours, the same in every workspace; the Hours column is gone (v0.196.0); `weekly_hours` stays in the table unread |
| A task's Size counts alongside or instead of unrated assets | Asset lines set the hours; the Size only when there are none (v0.198.0) |
| A task may be due before its assets | Never: prompts in the app, a floor in the services (v0.197.1–v0.198.0) |
| Favourites and a Teams heading in the sidebar | Neither since v0.193.4; Add new sits under the main menu |
| 0166's column comment says four starts (Steady → Overloaded) | Five are stored since Idle was added below Light (Light → Overloaded); four still load (`normaliseWorkloadSettings`) |

Limits to keep in mind:

- **Board reads.** Board snapshots read whole boards; virtualisation bounds rendering, not reading.
- **No transactions.** Booking, allocation, list rewrites and portal submission are several writes each.
- **Shares don't redact.** Board and task shares carry typed content unredacted, and public bucket URLs are public. Tags in updates are the exception: stored by id, they carry no names onto a shared or portal page.
- **History depends on today.** Dashboard history depends on the current boards, labels and rates.
- **Restore is database-wide.** Snapshots and restore cover the whole database and must be narrowed to one workspace before multi-workspace.
- **Local data is per origin.** One browser origin, one store; the local provider enforces no permissions and runs no automations.
- **Open defects** from the 26 September audit are in `Test_prompts/audits/2026-09-26-full-e2e/FINDINGS.md`.
- **Accepted after the 22 November audit:** an automation run by an allocation acts as the task's creator; join links issued while approval was off still let people straight in; anonymous booking has no rate limit; `next_ticket_numbers` is callable by members; presence can be spoofed within a shared workspace; INVITED members get no board notifications; viewers can't copy a share link.
- **Past bookings by email** (off by default) show any booker's tickets to whoever types their email on the form; the owner accepted this.
- **Task links follow their share** (v0.191.0). One task's link is closed by switching its share off or by New link; a new signing secret still changes every address at once.
- **Member portal waiver.** Any active non-guest member skips the portal password for the board and task reads; the password only keeps out guests.
- **Formulas don't import.** An `.xlsx` brings formula cells in as their cached values.
- **Send-back links travel by hand.** The app sends no email; the team copies the link to the requester.
- **The short addresses carry no key.** `/<ws>/portal` and `/<ws>/booking` answer anyone with the address; the portal's switches and password are the gate.
- **The repository is public.** Pushed audit notes are world-readable: ship fixes with or before them.

## 23. Source index

| Question | Source |
| --- | --- |
| Scripts and versions | `package.json`, `package-lock.json` |
| Provider fallback | `src/lib/config.ts` |
| Composition | `src/features/data/data-context.tsx`, `src/services/index.ts` |
| Repository contracts | `src/data/repositories/index.ts` |
| Local schema | `src/data/local/database.ts` |
| Supabase rows and errors | `src/data/supabase/rows.ts`, `src/data/supabase/client.ts`, `src/server/http.ts` |
| Routes | `src/lib/routes.ts`, `src/app/**/page.tsx`, `src/app/api/**/route.ts` |
| Permissions | `src/lib/permissions/permissions.ts`, `supabase/policies/0015_boards_select_without_reread.sql` |
| Column types and special columns | `src/domain/board/column.ts`, `src/domain/item/item.ts`, `src/features/boards/components/cells/cell-renderer.tsx`, `column-type-picker.tsx` |
| Column roles | `src/domain/board/column-role.ts` |
| Date/time and countdown formats | `src/domain/board/date-time-format.ts`, `src/domain/board/countdown.ts` |
| Board lifecycle and templates | `src/services/board-service.ts`, `src/services/board-template-service.ts`, `src/domain/board/board-template.ts`, `src/features/boards/board-templates.tsx` |
| Views and lanes | `src/features/boards/components/views/*`, `kanban-lanes.ts`, `view-aggregates.ts` |
| Filtering and sorting | `src/features/boards/board-filtering.ts`, `src/stores/board-ui-store.ts` |
| Task panel, pop-up, journey | `src/features/items/item-detail-panel.tsx`, `item-feed.ts`, `panel-size.tsx`, `src/features/boards/table-view-settings.ts`, `src/features/journey/*` |
| Activity links | `src/features/workspace/mention-link.tsx`, `src/features/boards/board-page.tsx`, `src/stores/board-ui-store.ts` |
| Tickets | `src/domain/item/ticket.ts`, `src/services/ticket-service.ts`, `src/features/workspace/ticket-settings.tsx`, migrations 0050/0051 |
| Undo | `src/stores/undo-store.ts`, `src/features/undo/undo-bar.tsx` |
| Search | `src/services/search-service.ts`, `src/features/search/command-palette.tsx` |
| Links and assets | `src/services/item-link-service.ts`, `src/services/item-link-sync.ts`, `src/services/item-asset-service.ts`, `src/domain/item/item-asset.ts` |
| Booking | `src/services/booking.ts`, `src/services/booking-service.ts`, `src/server/booking.ts`, `src/server/requesters.ts`, `src/features/booking/**` |
| Booking form PDF, preview page, date question, saved blocks | `src/features/booking/booking-form-pdf.ts`, `pdf-writer.ts`, `pretend-receipt.ts`, `src/app/[workspace]/booking/preview/page.tsx`, `src/features/portal/portal-booking.tsx` (`preview`, `BookingScreenSkeleton`), `src/lib/use-stuck.ts`, `BookingDateBlock`/`dateAnswerProblem` in `src/domain/booking/booking-template.ts`, `src/features/booking/editor/brief-builder.tsx` (`SavedBlocksMenu`, `SavedBlockEditor`) |
| Send back | `src/domain/booking/send-back.ts`, `src/services/booking-send-back-service.ts`, `src/server/send-back.ts`, `src/features/booking/send-back-*.ts(x)`, `resubmit-screen.tsx`, migration 0158, policy 0040 |
| Task link and shared task page | `src/domain/booking/task-link.ts`, `src/services/booking-task-link-service.ts`, `src/services/item-share-service.ts`, `src/server/task-link.ts`, `src/server/task-link-signer.ts`, `src/features/items/share-item-dialog.tsx`, `src/features/booking/editor/receipt-links-prompt.tsx`, migration 0165, `src/services/item-openings-service.ts`, `src/server/share.ts`, `src/features/share/shared-item-screen.tsx`, `src/features/items/shared-panel-menu.tsx` |
| Short links and landing groups | `src/features/portal/short-links.tsx`, `src/lib/routes.ts`, `landingGroupOf` in `src/domain/board/board.ts`, migration 0153 |
| Portal for members (Requests, All work) | `src/features/portal/portal-audience.ts`, `member-portal.tsx`, `internal-portal-page.tsx`, `portal-links.tsx`, `src/features/workspace/member-providers.tsx`, `src/features/items/task-panel-host.tsx`, `admitPortal`/`portalViewer` in `src/server/portal.ts`, `canUseInternalPortal` |
| Quick edits | `src/lib/query/write-holds.ts`, `quick-saves.ts`, `use-batched-writes.ts`, `src/lib/unsaved-work.ts` |
| Portal | `src/services/stakeholder-portal-service.ts`, `src/services/portal/*`, `src/server/portal.ts`, `src/features/portal/*` |
| Dashboard | `src/services/dashboard-service.ts`, `src/server/workspace-dashboard.ts` (`dashboardTag`), `src/features/dashboard/*` (`snapshot-cache.ts` for the kept reads) |
| Workload gauge | `src/domain/workload/workload-gauge.ts`, `src/features/workload/*` (`workload-data.ts`, `hooks.ts`, `workload-gauge-view.tsx`, `workload-panel.tsx`, `team-workload.tsx`, `workload-history-line.tsx`, `use-rise.ts`), `src/features/workspace/workload-section.tsx`, `src/services/workload-snapshot.ts`, `src/server/workspace-dashboard.ts`, `weeklyWorkHours` in `src/domain/user/user.ts`, migration 0166 |
| Asset date rule | `src/domain/board/deadline.ts`, `src/features/boards/asset-due-confirm.tsx`, `src/features/items/item-assets-tab.tsx`, `ItemAssetService.keepDeadline`, `ItemService.heldAtAssets` |
| Image uploads | `src/lib/image-encode.ts`, `src/features/items/cover-upload.ts`, `src/features/profile/avatar-upload.ts` |
| Automations | `src/domain/automation/automation.ts`, `src/services/automation-service.ts`, `src/services/automation-engine.ts`, `src/server/automations.ts`, `src/features/automations/*`, migrations 0052–0057, `supabase/optional/*` |
| Comments, replies, reactions | `src/services/comment-service.ts`, `src/features/items/item-updates.tsx`, `src/domain/comment/comment.ts` |
| Notifications | `src/domain/notification/notification.ts`, `src/services/notification-service.ts` |
| Profiles and hover cards | `src/features/profile/*`, `src/features/members/person-card.tsx`, `person-chip.tsx` (`PersonName`), `src/services/profile-service.ts`, `src/features/teams/team-page.tsx` |
| Settings and guide | `src/features/workspace/settings-page.tsx`, `src/features/workspace/documentation/*` |
| Snapshots and wipe | `src/server/snapshots.ts`, `src/app/api/snapshots/**`, `src/features/workspace/snapshots-section.tsx`, `danger-zone-section.tsx`, `scripts/snapshot-rehearsal.mts` |
| Version and changelog | `next.config.ts`, `src/lib/version.ts`, `src/lib/changelog.ts`, `src/features/version/*` |
| Phone | `src/hooks/use-mobile.ts`, `src/components/layout/mobile-shell.tsx`, `src/features/mobile/*`, `src/features/boards/components/mobile/*` |
| Spreadsheets (trackers) | `src/domain/tracker/tracker.ts`, `cell-spans.ts`, `formulas.ts`, `tracker-assets.ts`, `src/features/trackers/hooks.ts`, `tracker-grid.tsx`, `cell-value-bar.tsx`, `src/services/tracker-service.ts`, `src/services/tracker-xlsx.ts`, `src/features/items/item-trackers-section.tsx`, `src/app/workspace/[workspaceSlug]/spreadsheets/*` |
| Calendar | `src/features/calendar/*`, `src/domain/calendar/calendar.ts`, `src/services/calendar-service.ts`, `src/server/calendar-feed.ts`, migrations 0162/0164 |
| Start day and dates in step | `src/domain/board/date-sync.ts`, `src/features/boards/date-sync-confirm.tsx`, `ItemService.followDates`, `src/features/dashboard/flow.ts`, migration 0163 |
| Mentions and tags | `src/domain/comment/group-mentions.ts`, `src/services/mention-audience.ts`, `src/lib/rich-text.ts`, `src/features/comments/tag-model.ts`, `tags.tsx`, `tag-target-picker.tsx`, `src/components/shared/tag-chip.tsx`, `rich-text-editor.tsx` |
| Special statuses, reset booking, PIC lock | `useItemSpecialStatus` in `src/features/boards/board-context.tsx`, `src/features/booking/sent-back-pill.tsx`, `reset-booking.tsx`, `leave-intake-confirm.tsx`, `src/server/advisory-lock.ts`, `src/domain/board/pic-guard.ts` |
| Right-click menus | `ContextActions`, `RowMenu` in `src/components/layout/row-menu.tsx` |
| Realtime | `src/lib/realtime/use-realtime.ts`, `src/features/workspace/use-workspace-realtime.ts`, `src/features/boards/hooks/use-board-realtime.ts` |
| Migrations and seeds | `scripts/db-migrate.mjs`, `supabase/sequence.txt`, `scripts/db-seed.mts`, `scripts/db-seed-topup.mts`, `scripts/ensure-special-columns.mts` |
| Deployment | `vercel.json`, `.github/workflows/*` |
| Test harness | `vitest.config.mts`, `playwright.config.ts`, `playwright.deployment.config.ts`, `tests/setup.ts`, `tests/e2e/helpers.ts` |
| The 26 September audit | `Test_prompts/audits/2026-09-26-full-e2e/` |
