/** All action_id / callback_id / block_id strings in one place. */
export const IDS = {
  actions: {
    editProfile: "home_edit_profile",
    runAutoMatch: "admin_run_auto_match", // value: cohortId
    createManualMatch: "admin_create_manual_match", // value: cohortId
    configureCohort: "cohort_configure", // value: cohortId
    adminTools: "cohort_admin_tools", // value: cohortId. Channel card: admin check first, then a private admin window
    logNote: "match_log_note",
    setGoal: "match_set_goal", // value: matchId
    viewNotes: "match_view_notes",
    renew: "match_renew",
    wrapUp: "match_wrap_up", // value: matchId. Opens the wrap-up + feedback modal (active or completed matches)
    adminCloseMatch: "admin_close_match", // value: matchId. From the "member left the channel" admin DM
  },
  views: {
    profile: "profile_modal",
    note: "note_modal",
    pastNotes: "past_notes_modal",
    matchResult: "match_result_modal",
    cohort: "cohort_modal",
    manualMatch: "manual_match_modal",
    goal: "goal_modal",
    wrapUp: "wrap_up_modal",
    cohortSaved: "cohort_saved_modal",
    cohortAdmin: "cohort_admin_modal",
  },
  profile: {
    role: "role",
    topics: "topics",
    bio: "bio",
    status: "status",
    defaultResources: "default_resources",
  },
  note: {
    match: "note_match",
    agenda: "note_agenda",
    takeaways: "note_takeaways",
    actions: "note_actions",
    resources: "note_resources",
    attachDefaults: "note_attach_defaults",
  },
  cohort: {
    name: "cohort_name",
    cycleWeeks: "cohort_cycle_weeks",
    mode: "cohort_mode",
    status: "cohort_status",
    mentees: "cohort_designated_mentees",
    mentors: "cohort_designated_mentors",
    cadence: "cohort_cadence", // WEEKLY | BIWEEKLY | MONTHLY
    durationType: "cohort_duration_type", // "WEEKS" | "END_DATE"; dispatches block_actions to re-render the modal
    endDate: "cohort_end_date",
    applyEnd: "cohort_apply_end_date",
  },
  wrap: {
    rating: "wrap_rating",
    kudos: "wrap_kudos",
    privateFeedback: "wrap_private_feedback",
    earlyReason: "wrap_early_reason",
    pause: "wrap_pause",
  },
  goal: {
    text: "goal_text",
  },
  manual: {
    cohort: "manual_cohort",
    mentor: "manual_mentor",
    mentee: "manual_mentee",
    note: "manual_note",
  },
} as const;

/** The profile modal has one role and one status input per cohort: "role:<cohortId>", "status:<cohortId>". */
export const roleBlockId = (cohortId: string) => `${IDS.profile.role}:${cohortId}`;
export const statusBlockId = (cohortId: string) => `${IDS.profile.status}:${cohortId}`;
