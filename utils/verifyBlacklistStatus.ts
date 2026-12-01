import { fetchUserLogoffStatus } from "@/app/actions/user";
import { checkIsUserBlacklistedByEmail } from "@/app/actions/system";

export async function isUserLoggedOff(email: string) {
  const response = await fetchUserLogoffStatus(email);
  return response.success && response.logoff === true;
}

export async function isUserBlacklisted(email: string) {
  const response = await checkIsUserBlacklistedByEmail(email);
  return response.success && response.isBlacklisted;
}
