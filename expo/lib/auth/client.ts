import { supabase } from "@/integrations/supabase/client";

// One session for the whole app: password sign-in and Google sign-in share Lovable Cloud's generated
// client, the same public project as the website. On a phone it encrypts the session (key in the
// keychain, ciphertext on disk). Never use a service-role key here.
export const authClient = supabase.auth;
