import { startAuthentication, startRegistration } from "@simplewebauthn/browser";
import { getJson, postJson } from "./api";

export type AuthStatus = { authenticated: boolean; registered: boolean };

export const fetchAuthStatus = () => getJson<AuthStatus>("/api/auth/status");

/** Signs in with the stored passkey; the device asks for Face ID. */
export async function signIn(): Promise<void> {
  const optionsJSON = await postJson<Parameters<typeof startAuthentication>[0]["optionsJSON"]>(
    "/api/auth/login/options",
  );
  const response = await startAuthentication({ optionsJSON });
  await postJson("/api/auth/login/verify", response);
}

/**
 * Registers a passkey. `code` is the setup code for the very first passkey, or
 * the recovery code when the old passkey is gone. Returns a new recovery code
 * when one was issued; it is shown only this once.
 */
export async function registerPasskey(code?: string): Promise<string | null> {
  const optionsJSON = await postJson<Parameters<typeof startRegistration>[0]["optionsJSON"]>(
    "/api/auth/register/options",
    { code },
  );
  const response = await startRegistration({ optionsJSON });
  const { recoveryCode } = await postJson<{ recoveryCode: string | null }>(
    "/api/auth/register/verify",
    response,
  );
  return recoveryCode;
}
