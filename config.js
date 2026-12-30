// Safe to publish: the publishable key is designed to be public.
// Your data is protected by your login plus row-level security in Supabase.
// NEVER put the secret key (sb_secret_...) here.
window.CONFIG = {
  SUPABASE_URL: "",              // e.g. https://abcdefghij.supabase.co
  SUPABASE_PUBLISHABLE_KEY: "",  // e.g. sb_publishable_...

  // Lock-in Tracker (read-only, only your own rows are fetched).
  // The key is that project's PUBLISHABLE (or legacy anon) key, the same public one the tracker uses.
  LOCKIN_URL: "https://tjvptsblqkirzsljgpup.supabase.co",
  LOCKIN_KEY: "",                // that project's publishable key, sb_publishable_...
  LOCKIN_NAME: "Linus",          // exactly as it appears in the tracker's "Who are you?" list
  LOCKIN_TABLE: ""               // leave empty to auto-detect, or set the exact table name
};
