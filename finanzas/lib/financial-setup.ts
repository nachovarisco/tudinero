import type { SupabaseClient } from "@supabase/supabase-js";

export const financialSetupHref = "/onboarding/configurar";

export async function hasAccount(client: SupabaseClient, userId: string, activeOnly = false) {
  const query = client.from("accounts").select("id").eq("user_id", userId);
  const { data, error } = await (activeOnly ? query.eq("is_active", true) : query).limit(1);
  if (error) throw error;
  return data.length > 0;
}
