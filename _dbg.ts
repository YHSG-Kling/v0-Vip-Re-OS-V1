import { memSupabase } from "./scripts/in-memory-supabase"
const m = memSupabase({ platform_credentials: [{ id: "old", brokerage_id: "b", platform: "twilio_byo", config: { from_number: "+15125550999", number_history: ["+15125550101"] } }] })
async function main() {
  console.log(await m.from("platform_credentials").select("id").eq("platform", "twilio_byo").contains("config", { number_history: ["+15125550101"] }).order("id", { ascending: true }).range(0, 499))
  console.log(await m.from("platform_credentials").select("id").eq("config->>from_number", "+15125550999"))
  console.log((await import("./lib/ads/connectors/pii")).normalizePhoneE164("+15125550101"))
}
main()
