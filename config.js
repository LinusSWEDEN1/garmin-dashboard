// Safe to publish: the publishable key is designed to be public.
// Your data is protected by your login plus row-level security in Supabase.
// NEVER put the secret key (sb_secret_...) here.
window.CONFIG = {
  SUPABASE_URL: "https://ajhqdmhkrwtsrpluhzbd.supabase.co",
  SUPABASE_PUBLISHABLE_KEY: "sb_publishable_ZdlZIBdiCDjAUV3ADDWAAg_t_empdNe",

  // Lock-in Tracker (read-only, only your own rows are fetched).
  LOCKIN_URL: "https://tjvptsblqkirzsljgpup.supabase.co",
  LOCKIN_KEY: "sb_publishable_kF-FjPsSfEoptz7tpVjzcw_kaUUfTRE",
  LOCKIN_NAME: "Linus",          // only used if the tracker stores names
  LOCKIN_PERSON_INDEX: 0,        // your number in the tracker
  LOCKIN_TABLE: "workouts"
};
