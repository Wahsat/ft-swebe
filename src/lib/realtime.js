import { supabase } from "./supabase.js";

// Broadcasts contain table/operation metadata only. Components must refetch
// their own authorized API data; never use broadcast payloads as application data.
export function subscribeToSwebeUpdates(onUpdate) {
  const channel = supabase
    .channel("swebe:updates", { config: { broadcast: { self: false } } })
    .on("broadcast", { event: "db_change" }, payload => {
      if (typeof onUpdate === "function") onUpdate(payload?.payload || {});
    })
    .subscribe();
  return () => {
    supabase.removeChannel(channel);
  };
}
