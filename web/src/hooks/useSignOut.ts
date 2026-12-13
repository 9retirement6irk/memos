import { useCallback } from "react";
import { cacheService } from "@/components/MemoEditor/edit/services/cacheService";
import { useAuth } from "@/contexts/AuthContext";
import useCurrentUser from "@/hooks/useCurrentUser";
import { discardOutboxForUser, loadOutbox } from "@/lib/offline/outbox";
import { buildAuthRoute } from "@/utils/auth-redirect";

/** Local settings that outlive a session: this device's look, language and memo list layout. */
const KEYS_TO_PRESERVE = ["memos-theme", "memos-locale", "memos-view-setting", "tag-view-as-tree"];

/**
 * Signs out, clears this device's session data except its preferences, and returns to sign-in.
 * Memos still waiting in the offline outbox are discarded with the session; the user menu asks
 * first when there are any (UserMenu).
 */
export const useSignOut = () => {
  const { logout } = useAuth();
  const currentUser = useCurrentUser();

  return useCallback(async () => {
    await loadOutbox();
    if (currentUser) await discardOutboxForUser(currentUser.name);
    try {
      if (currentUser) await cacheService.discardOnSignOut(currentUser.name);
    } catch (error) {
      console.error("Could not clear local drafts", error);
    }
    await logout();
    try {
      const keysToRemove: string[] = [];
      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i);
        if (key && !KEYS_TO_PRESERVE.includes(key)) keysToRemove.push(key);
      }
      keysToRemove.forEach((key) => localStorage.removeItem(key));
    } catch {
      // Ignore errors from localStorage operations.
    }
    window.location.replace(buildAuthRoute({ autoSignIn: false }));
  }, [logout, currentUser]);
};
