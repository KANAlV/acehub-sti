import "server-only";
import sql from "@/lib/database";

export async function purgeOldLogs(): Promise<void> {
  try {
    await sql`SELECT public.purge_old_logs();`;
  } catch (error) {
    console.error("Failed to purge old logs:", error);
  }
}
