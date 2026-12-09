import { createClient } from "@supabase/supabase-js";

const supabaseUrl = "https://qghuaabahldrerqilxoq.supabase.co";
const supabasePublishableKey = "sb_publishable_u-aI5FrWEZmOcBV6odyn5w_XAU3jrrd";

export const supabase = createClient(supabaseUrl, supabasePublishableKey, { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, storage: window.localStorage } });
