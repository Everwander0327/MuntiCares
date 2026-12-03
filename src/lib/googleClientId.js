// Public OAuth identifier; not a secret.
export const GOOGLE_CLIENT_ID =
  import.meta.env.VITE_GOOGLE_CLIENT_ID ||
  "1027936981039-o9j6qm8qrt9oe6pmv8r1b3v7ao6q6p1g.apps.googleusercontent.com";

export const GOOGLE_ONE_TAP_DISABLED =
  import.meta.env.VITE_DISABLE_GOOGLE_ONE_TAP === "true";
