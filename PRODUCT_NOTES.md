# Mentorship Connect — Product Notes & Decision Log

### 1. Core Vision & Pivot
- **Evolution:** Pivoted from a standalone 2021 Hackweek web portal (`Hackweek-MC`) into a **Slack-native mentorship app** (inspired by Donut, but purpose-built for structured, multi-week mentorship relationships).
- **Primary Goal:** Connect Mentors and Mentees across the company—supporting both specialized internship cohorts and open company-wide mentorship—and keep pairs engaged over multi-week cycles with automated check-ins and shared session notes.

### 2. Tech Stack & Architecture Decisions
- **V1 Surface Area:** **100% Slack-native first** (App Home tab, Slash Commands, Block Kit Modals, and 3-way Group DMs) so adoption happens where employees already work. *(Optional lightweight web companion via Sign in with Slack deferred to V2+).*
- **Framework:** Node.js + TypeScript + `@slack/bolt` using **Socket Mode** for local development without ngrok.
- **Database:** **SQLite + Prisma ORM** for local simplicity, structured cleanly for easy migration to PostgreSQL when deploying to the cloud.
- **Scheduler:** `node-cron` for scheduled matching rounds and bi-weekly mentorship prompts.

### 3. Key Product Decisions Made
- **Strictly Channel-Scoped Programs (No Implicit Workspace-Wide Pool)**, decided Dec 2026:
  - Mentorship Connect **only** runs mentorship programs inside Slack channels the bot has been invited to (`Cohort` channels). There is no implicit "General Workspace Pool".
  - **Why:**
    - **Clear opt-in:** you take part by joining a program's channel, not just by having a profile.
    - **Privacy:** the bot only matches people within channels it was explicitly added to.
    - **Admin control:** every program has a visible home, an owner, and its own settings (mode, duration, role pre-assignment).
  - **Open, company-wide mentorship** is still supported: an admin creates a public channel like `#mentorship` and invites the bot.
  - **Data model:** `Match.cohortId` is **required**. `OrgConfig` holds only the workspace-wide schedule (`matchDayOfWeek`, `checkinFrequencyWeeks`); mode, cycle length and end date live on each `Cohort`. Existing general-pool matches were removed in the migration.
  - **Matching & scheduler:** on match day, the scheduler auto-matches only active `Cohort`s with `matchingMode === "AUTO"`. Manual matches must pick a cohort. Someone with a profile who isn't in any cohort channel is never matched.
  - **App Home:**
    - The *General Workspace Pool* row and *Pool Settings* modal are gone; admins manage every program as a cohort.
    - Everyone sees **🎓 Your mentorship programs**: the active cohort channels they belong to, their role there, the mode and the duration. This comes from one `users.conversations` call.
    - People who aren't in any program yet see a friendly onboarding message explaining how to join a program channel.
- **Channel-Based Cohorts (Single Shared Channel):**
  - Instead of managing brittle dropdown tags for different internship programs, admins create a dedicated Slack channel (e.g., `#summer-2026-interns`), add **both Mentors and Mentees** to that single channel, and invite `@Mentorship Connect`.
  - Inviting the bot (`member_joined_channel`) automatically registers a `Cohort` record and posts an onboarding/configuration card in the channel.
  - Matching inside a cohort pulls active human members via `conversations.members` so each program stays isolated on its own schedule while building cohort community.
  - ~~A **Workspace-Wide General Pool** remains active alongside cohorts for anyone outside a specific program.~~ *Superseded (Dec 2026) by **Strictly Channel-Scoped Programs** above. Open programs are now just public cohort channels.*
- **Flexible Matching Modes (`AUTO` + `MANUAL` in V1, `BROWSE` in V2):**
  - **`AUTO` (Topic-Weighted Auto-Match):** Pairs active unmatched Mentees with available Mentors (under capacity, no repeat pairings) by overlapping topic score. *(Since Dec 2026, people who haven't picked topics can be paired as a lower-ranked fallback, and Mentee-only people are served first at equal overlap. See Automatic Member Provisioning.)*
  - **`MANUAL` (People Team Assignment):** Allows People/HR admins to hand-pick pairs via Slack user dropdowns (`users_select`) + an optional pairing note, triggering the exact same group DM, welcome card, session notes, and check-in cadence as an auto-match.
  - **`BROWSE` (V2 Roadmap):** Stubbed in `matchingMode` so mentees can browse/request available mentors in a future release.
- **Manual Matching Visibility:**
  - Every program row in the **App Home Admin dashboard** has a **🤝 Create Manual Match** button that pre-selects that program in the modal. On `MANUAL` cohorts it is the primary action, with a note saying pairings are created by hand. *(Superseded Dec 2026 by **Configure-First Cohort Setup**: each configured row shows only its mode's matching button, so Pair Manually appears on MANUAL cohorts only.)*
  - On `MANUAL` cohorts, the channel welcome card also shows **🤝 Create Manual Match**. Like **Configure Cohort**, it's visible to everyone, and non-admins who click it get a private "admins only" message. *(Card buttons are labelled "(Admin)" and checked server-side before anything opens. See **Admin Buttons on Shared Messages**.)*
  - The channel card is **kept in sync with cohort settings**. Saving *Configure Cohort* updates the original card in place, so the button appears or disappears when the mode changes. Cohorts created before cards were tracked get a fresh card once.
- **Cohort Role Pre-Assignment (Interns vs. Mentors):**
  - People teams usually know up front who the interns (Mentees) and employee volunteers (Mentors) are, and interns shouldn't be able to register as Mentors. *Configure Cohort* has two optional `multi_users_select` inputs, **Designated Mentees** and **Designated Mentors**, stored on the `Cohort` as `designatedMenteeIds` / `designatedMentorIds`.
  - **Profile setup:** in the designating cohort, designated people see their role read-only (🔒 *"Your role is set to Mentee for Summer Interns 2026"*) with no Active/Paused toggle. Locks are **per cohort** (see *Per-Cohort Roles* below), so the same person chooses freely in other cohorts. Cohorts with both lists empty keep the open Mentor / Mentee / Both choice.
  - **Enforced server-side, not just in the UI:** saving designations creates or updates each designated person's `CohortMembership` with the locked role (creating their profile if needed). The profile form re-checks locks on submit, and auto-matching applies the designated side even if a membership row says otherwise. Manual matches in that cohort reject a designated mentee as mentor and vice versa. The same person can't be in both lists of one cohort.
  - ~~`UserProfile.role` stays **global**… their profile role becomes `BOTH`…~~ *Superseded (Dec 2026) by **Per-Cohort Roles** below. There is no global role any more.*
  - Designations are about roles, not membership: cohort matching still pulls candidates from current channel members.
- **Per-Cohort Roles (`CohortMembership`)**, decided Dec 2026:
  - **Why:** a person can be a locked **Mentee** in an internship cohort while freely choosing **Mentor**, **Mentee** or **Both** in an open, company-wide cohort. A single global role couldn't express that.
  - **Model:**
    - `UserProfile` keeps only shared fields: name, topics, bio, go-to resources and admin flag. *(It originally also held `maxMentees`, one capacity across all cohorts; removed Dec 2026, see **1:1 Capacity per Role per Cohort**.)*
    - A new `CohortMembership` (unique on `[cohortId, slackUserId]`) holds the per-cohort `role` and `isActive` (Active/Paused). It links to `UserProfile` by `(workspaceId, slackUserId)`, because Slack user ids are only unique within a workspace.
  - **Set Up My Profile:** shared topics, bio and go-to resources, then one section per cohort channel the person is in. A locked cohort shows a read-only role; every other cohort gets a Mentor / Mentee / Both choice plus Active/Paused. Opening the form from a cohort's channel card lists that cohort first. A new cohort's role starts unselected *(rarely seen now: members are auto-provisioned as Both, see below)*, so it's always a deliberate choice.
  - **Matching:**
    - Auto-match candidates are channel members **with an active membership in that cohort**, using that membership's role (a designation still wins).
    - ~~Channel members who haven't chosen a role there yet aren't matched until they do.~~ *Superseded (Dec 2026) by **Automatic Member Provisioning** below: every human channel member gets a membership (BOTH by default) automatically.*
    - Manual matches reject someone whose membership in that cohort is the wrong side or paused. People without a membership there get one with the role implied by the pairing, or their designated role.
  - **App Home:** each program shows *"Your role: …"* (🔒 if locked, ⏸️ if paused, or a nudge if not chosen yet). Admin rows show active-member counts per cohort.
  - **Migration:** existing global roles and status became memberships for every cohort a person was known to belong to: designations first, then match participants and demo members (SQL), then live channel members via a one-off Slack backfill. After that, `UserProfile.role` and `isActive` were dropped.
- **Ongoing Facilitation & Shared Notes:**
  - Every match opens a **3-way Group DM** (Mentor + Mentee + Bot) with a tailored kickoff card.
  - **Group DM Topic Header:** Slack group DMs (MPIMs) can't be renamed like channels, so right after opening one the bot calls `conversations.setTopic` to label it, e.g. *"Mentorship: Priya Shah & Alex Kim • Summer Interns 2026"*. This needs the `mpim:write.topic` and `im:write.topic` scopes. It's best effort: if the topic can't be set, the match still launches.
  - **Shared Session Notes (`/mentor-notes` + DM button):** Opens a Block Kit modal to log *Topics Discussed*, *Takeaways / Growth Wins*, and *Action Items*, posting a formatted summary card straight to their shared DM. *(The first field was renamed from "Topics to Discuss" to **"Topics Discussed"**, in both the modal and the note card, because notes are logged after a session.)*
  - **Shared "Main Goal" for the Cycle:** Each match has an optional `mainGoal`, plus who set it and when. A **🎯 Set / Update Main Goal** button appears on the kickoff card and on the App Home match card, and the kickoff card asks the pair to agree on a goal first. Either partner can set or update it in a modal. Each change posts a short confirmation in the group DM and refreshes both partners' Home tabs. The goal is shown prominently on the Home match card and repeated in every check-in prompt, which nudges pairs who haven't set one.
- **1:1 Capacity per Role per Cohort**, decided Dec 2026:
  - **Rule:** every participant holds **at most 1 active match per role per cohort**: one as a Mentor and/or one as a Mentee, depending on their role there.
    - `MENTOR`: eligible while they have no active match as mentor in that cohort.
    - `MENTEE`: eligible while they have no active match as mentee in that cohort.
    - `BOTH`: one slot on each side, filled independently. They can mentor one person and be mentored by another at the same time, without being overloaded, and are never paired with themselves.
  - **Why:** onboarding stays fast, with no capacity question in *Set Up My Profile*, and nobody gets overloaded. Capacity is counted **per cohort**, so someone in two programs can mentor one person in each.
  - `UserProfile.maxMentees` was **removed**, along with its profile input and App Home summary. The matcher now tracks one mentor slot and one mentee slot per person per cohort (`hasActiveMentee` / `hasActiveMentor`).
  - **Manual pairing stays flexible:** *Create Manual Match* doesn't enforce capacity, so admins can deliberately over-assign in an emergency. The confirmation shows an **⚠️ Over capacity (admin override)** note naming who is already mentoring or being mentored in that cohort. Hard rules still apply: no self-pairs, no bots, the right side for locked or chosen roles, not paused, and not duplicating an active pair.
  - Existing matches made before this rule are kept. Auto-matching just won't add to anyone already at capacity.
  - **Automated Check-Ins:** Periodic prompts tailored to their cycle stage (kickoff goal-setting, mid-cycle check-in, end-of-cycle wrap-up/renewal). Paced by each cohort's **meeting cadence** (see below).
- **Automatic Member Provisioning (`syncCohortMembers`)**, decided Dec 2026:
  - **Why:** admins were blocked from auto-matching until every channel member had opened the app and clicked *Set Up My Profile*. Joining a program's channel is now enough to take part, consistent with channel membership being the opt-in.
  - **What it does:** it lists the cohort channel's members and skips bots, app users, Slackbot and deactivated accounts. Then:
    - **Anyone without a `UserProfile`** gets one from Slack: display name, timezone and admin flag, with no topics and `needsSetup: true`.
    - **Anyone without a `CohortMembership`** gets one: the designated role if they're on a designation list, otherwise **BOTH**, active.
    - **Designated people's existing memberships** are brought in line with their lock.
    - **Everything else is left alone,** so people keep the role and pause state they chose.
  - **When it runs:**
    - when the bot is invited to a channel
    - when a person joins an existing cohort channel (just that person)
    - when an admin saves *Configure Cohort*
    - inside every auto-match run, which covers **⚡ Run Auto-Match Now** and the weekly scheduler
  - **Cost:** only people without a profile need a `users.info` call. Existing profiles already refresh their name and timezone when the person opens App Home. Bots found along the way are cached for the process lifetime.
  - **App Home:** a `needsSetup` profile sees a *"You've been added to … personalize your profile"* banner with a **✨ Personalize Profile** button. Saving the profile clears the flag.
  - **Matching people with no topics:** an auto-provisioned profile has no topics, and the old rule (at least 1 shared topic) would still have blocked it. Now, if **either** person hasn't picked topics, the pair is allowed but ranks after every topical pair (score 0). Two people who both chose topics but share none are still never paired.
  - **Protecting real mentees:** at equal overlap, **Mentee-only** people are matched before *Both* people. Otherwise default-*Both* members could use up all mentor capacity by mentoring each other and leave designated mentees unmatched.
- **Per-Cohort Meeting Cadence**, decided Dec 2026:
  - `Cohort.meetingCadence` is `WEEKLY`, `BIWEEKLY` (default) or `MONTHLY`, set from a **Meeting frequency / cadence** dropdown in *Configure Cohort*.
  - **Where it shows:** the kickoff message says *"We recommend meeting **weekly** during this cohort"* and *"I'll check in weekly…"*. The cohort channel card, App Home program rows, admin rows and the post-save view all show the cadence.
  - **Pacing:** automated check-ins follow it, with a check-in slot every 1, 2 or 4 weeks (midpoint and wrap-up still apply).
  - It replaces the old workspace-wide `OrgConfig.checkinFrequencyWeeks`, which was dropped. Existing cohorts got `BIWEEKLY`, the same as the old default of 2 weeks.
- **Two-Tier Cycle Feedback & Offboarding**, decided Dec 2026:
  - **One wrap-up flow:** the **🏁 Complete / Wrap Up Cycle** button (App Home match card), **🏁 Wrap up & give feedback** (final-week check-in) and **🏁 Share Feedback** (completion message) all open the same modal. Submitting it is what closes an active match.
  - **What it asks:**
    1. **Experience rating** (1–5).
    2. **💛 Shared kudos for your partner:** optional, posted as an appreciation card in their group DM.
    3. **🔒 Private feedback for program admins:** optional, stored in `CycleFeedback.privateAdminFeedback` only and never posted to Slack or shown to the partner.
    4. **Early-exit reason:** optional, admins only, stored on `Match.endedEarlyReason`, and only asked when ending before `endsAt`.
    5. **⏸️ Pause me in this cohort for the next round:** sets the person's `CohortMembership.isActive` to false.
  - **Both partners can give feedback.** `CycleFeedback` is unique per `(matchId, authorSlackId)` and records the author's side (`MENTOR`/`MENTEE`), so re-submitting updates it. When one partner wraps up, the completion message invites the other with a **Share Feedback** button, which works on completed matches.
  - **Automatic end:** when a match reaches `endsAt`, the scheduler completes it (during the pair's local daytime) and posts the completion message, inviting both partners to share feedback.
  - **Channel offboarding (`member_left_channel`):**
    - When someone leaves a cohort channel, their membership in that cohort is paused.
    - If they still have an **active** match there, every workspace admin gets a DM listing those matches, each with **🏁 Close match** (records an admin-only reason and tells the pair) and **🤝 Reassign (Create Manual Match)**.
    - If the **bot** is removed from a channel, that cohort is deactivated.
- **Session Resource Logging & Mentor Toolkit**, decided Dec 2026:
  - `SessionNote.resources` stores links, videos and books shared in a session, one per line. *Log Session Note* has a **📚 Resources Shared (Links, Videos, Books)** input below *Next action items*.
  - **Mentor toolkit:** `UserProfile.defaultResources` holds a person's go-to resources, edited in *Set Up My Profile*. When it's set, the note modal offers **📎 Attach my saved resources (N)**, which merges the toolkit into the note and removes duplicates.
  - The DM note card and *Past Session Notes* show resources as a clean bullet list, with bare URLs auto-linked by Slack, so pairs can easily find past links and books.
- **Timezone-Aware Delivery**, decided Dec 2026:
  - `UserProfile.timezone` caches Slack's `users.info` `user.tz` whenever a profile is created or refreshed (Home open, profile edits, matching, and so on).
  - The scheduler now ticks **hourly** (`SCHEDULER_CRON`, default `0 * * * *`). Check-ins, wrap-up prompts and end-of-cycle completion only go to a pair's group DM during **local daytime, 10:00–17:00**, for **both** partners. With hourly ticks, same-timezone pairs hear from the bot at about 10:00 their time.
  - If partners are 7+ hours apart, their daytimes never overlap, so the **mentee's** daytime is used. Unknown timezones fall back to the server `TZ`. `CheckinLog` keeps hourly ticks from double-posting.
  - Weekly auto-matching still runs once on match day, at the first tick at or after `MATCH_HOUR` (default 10:00 server time), so intro DMs don't go out at midnight.
- **Flexible Program Duration (Weeks *or* Fixed End Date):**
  - Each `Cohort` has `cycleWeeks` and an optional `endDate`. *(This originally also existed on `OrgConfig` for the General Pool, which has since been removed.)* In *Configure Cohort*, right below the cohort name, a **"Cycle duration"** radio offers `Cycle length (weeks)` or `Specific end date`. It defaults to the end date when one is set.
  - **Only the chosen input is shown.** The radio uses `dispatch_action`, and its `block_actions` handler re-renders the modal with `views.update` (passing the view `hash`), showing either the weeks input or the date picker. The *"move active matches"* option appears only with an end date. Values typed into the hidden input are kept in `private_metadata`, so toggling back and forth doesn't lose them.
  - **Saving:** `WEEKS` saves `cycleWeeks` and clears `endDate`. `END_DATE` saves the date and keeps the stored `cycleWeeks`, which is still used for renewals and as the fallback once the date passes.
  - We use an explicit choice instead of "date picked means date mode" because a Slack datepicker can't be cleared once a date is chosen.
  - **New matches:** `endsAt` is the fixed end date if one is set and still in the future, otherwise `startedAt + cycleWeeks`. Once a fixed date has passed, new matches fall back to weeks until an admin sets a new date.
  - **Editable anytime:** when the program has active matches, the settings modal offers **"Also move the end date of N active matches to the new end date"**, ticked by default. Pairs whose `endsAt` actually changes get a short 📅 notice in their group DM. Check-in stages (midpoint, wrap-up) adjust automatically because they're based on each match's own start and end dates.
- **Run Auto-Match from Cohort Management:**
  - **⚡ Run Auto-Match Now** is available wherever admins manage a cohort, so they don't have to go back to App Home: on each program's App Home row, on the cohort's **channel card** when the cohort is in `AUTO` mode (admin-only on click), and **right after saving** *Configure Cohort*. *(From the card, admins get an app-built "Run matching now?" confirmation. See **Admin Buttons on Shared Messages**.)*
  - After saving, the form is replaced by a **"✅ Saved"** view. It has **⚡ Run Auto-Match Now** for `AUTO` cohorts and **🤝 Create Manual Match** for `MANUAL` ones. Results appear in that same window.
- **Admin Buttons on Shared Messages**, decided Dec 2026:
  - **Bug found in testing:** a non-admin test account could click **⚡ Run Auto-Match Now** on a cohort's channel card and confirm *"Run it"*. The server refused (no matching ran), but it looked as if it had worked, and the refusal was an easy-to-miss "only visible to you" message.
  - **Cause:** a channel card is one shared message, so everyone sees the same buttons. Slack also shows a button's `confirm` dialog in the person's own app, *before* the app can check who clicked.
  - **Rule:** admin buttons may stay on shared messages, but they must **never use Slack's `confirm`**.
    - The card shows **🚀 Set Up My Profile**, **⚡ Run Auto-Match Now (Admin)** or **🤝 Create Manual Match (Admin)**, and **⚙️ Configure Cohort (Admin)**.
    - Each handler checks admin status on the server **first**.
    - **Non-admins:** nothing opens. They get an "only admins can …" note that **names up to 3 program admins** to ask.
    - **Admins:** Run Auto-Match opens an **app-built "Run matching now?" confirmation** (*Run it* / *Cancel*). Submitting it re-checks admin status, then shows progress and results in the same window.
  - **Defense in depth:** every admin handler (and the confirmation's submit) re-checks admin status. Auto-match requests and denied attempts are logged for auditing.
  - **Superseded approach:** for one release the card had a single **🛠️ Admin Tools** button that opened a private admin window. It was reverted because Megan preferred the original card's look and flow.
- **Kickoff Message Conventions**, decided Dec 2026: the 3-way group DM kickoff should feel warm, clear and scannable.
  - **Greeting** to both people by @-mention (demo users by bold name), naming the cohort and its channel: *"You've been paired in **{Cohort}** (#channel)."*
  - **A two-column fields block:** 🧭 Mentor, 🌱 Mentee, 📅 **Duration** (`N weeks (until <date>)` for week-based cohorts, or `Through <date>` when the cohort has a fixed end date), and 🗓️ **Cadence** (`Weekly` / `Bi-weekly` / `Monthly`).
  - **Shared topics** appear only when the pair has overlapping topics.
  - **The 💬 Pairing note** appears **only** when a manual match has a non-empty note. It's never shown for auto-matches or blank notes.
  - **✅ Two first steps:**
    1. Schedule the first chat and agree on a **Shared Goal**, using the recommended cadence.
    2. Log session notes anytime via `/mentor-notes` or **Log Session**: topics, takeaways and growth wins, action items, resources.
  - **Buttons:** **🎯 Set Shared Goal** (primary) and **📝 Log Session**. A 💡 tip points to App Home for matches, the shared goal, profile and resources, and wrap-up.
  - The three kickoff conversation questions were dropped from this message to keep it scannable. Stage-based check-ins are unchanged.
- **Configure-First Cohort Setup (`isConfigured`)**, decided Dec 2026:
  - **Why:** a brand-new cohort (bot invited to e.g. `#engineering-intern`) used to show matching buttons straight away with default settings, and the scheduler could auto-match it on the next match day.
  - **State:** `Cohort.isConfigured` defaults to `false` and becomes `true` **only** when an admin saves *Configure Cohort*. Re-inviting the bot doesn't reset it. Cohorts that existed when this shipped were backfilled to `true`.
  - **Server guards:** `runMatching`, the weekly scheduler and manual pairing all refuse unconfigured cohorts. The manual-match cohort picker lists configured cohorts only. Hidden buttons aren't the only protection.
  - **App Home admin rows** (one row per cohort, inline, with no extra admin-menu modal):
    - **🟡 Setup Needed:** a prompt to configure duration, cadence, role locks and matching mode. Buttons are **⚙️ Configure Cohort** (primary) and **✏️ Update My Profile**, with **no** matching buttons.
    - **🟢 Configured:** a compact fields summary showing Matching mode, Duration, Cadence, Roster (active members, plus locked mentee/mentor counts), Active pairs and, for Auto, the last auto-match. Then **only** the button for the saved mode: **⚡ Run Auto Match** (AUTO) or **🤝 Pair Manually** (MANUAL), plus **⚙️ Configure Cohort**. BROWSE (V2) shows Configure Cohort and a "coming in V2" note.
    - No extra secondary admin actions for now (Megan's decision).
  - **Channel card:** until configured, it shows only 🚀 Set Up My Profile + ⚙️ Configure Cohort (Admin), says matching starts once the program is set up, and tells admins to configure it first. Once configured, the card is refreshed to the usual mode button. It still has no Slack `confirm`.

### 4. Roadmap Parking Lot (V2 & Beyond)
- **Browse & Request Mode:** Allow mentees to filter and request open mentors directly in App Home when `matchingMode === "BROWSE"`.
- **Cloud Hosting & Production Deployment:** Migrate SQLite to PostgreSQL and host on Render/Railway/Fly.io with HTTP Request URLs instead of Socket Mode.
- **Lightweight Web Dashboard (Optional):** Next.js companion app with Sign in with Slack OAuth to view long-term mentorship history and admin program metrics.
- **Admin Analytics & Feedback Export Dashboard:** A view for program admins showing per-cohort participation, match completion and early-exit rates, average experience ratings, session-note activity, and the private `CycleFeedback` and `endedEarlyReason` entries. V1 stores these but has no UI to read them. Include CSV export of feedback for People-team reporting.

### 5. Future Polish / Low-Priority To-Dos
- [ ] **Messaging & Copy Audit:** Do a full review and tone polish of all kickoff messages, check-in prompts, and modal copy.
- [ ] **Branding, Color Scheme & Official Logo:** Finalize the official brand color palette, Block Kit visual styling, and final app logo.
