import { useCallback } from "react";
import { useNavigate } from "@tanstack/react-router";

/**
 * Legacy guest-session module (passwordless auto-login disabled).
 *
 * Previously auto-authenticated visitors with a hardcoded student password.
 * Students and parents now sign in explicitly through `/auth` using their
 * Student ID (or school email) and password.
 */

export type GuestEntryState = {
  enter: () => Promise<void>;
  pending: boolean;
  error: string | null;
};

export function useGuestEntry(): GuestEntryState {
  const navigate = useNavigate();

  const enter = useCallback(async () => {
    await navigate({ to: "/auth" });
  }, [navigate]);

  return { enter, pending: false, error: null };
}
