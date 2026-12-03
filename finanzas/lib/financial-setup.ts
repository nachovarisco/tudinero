import type { SupabaseClient } from "@supabase/supabase-js";

export const financialSetupHref = "/onboarding/configurar";

export async function hasActiveAccount(client: SupabaseClient, userId: string) {
  const { data, error } = await client.from("accounts").select("id").eq("user_id", userId).eq("is_active", true).limit(1);
  if (error) throw error;
  return data.length > 0;
}
