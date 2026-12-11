import { api, json } from "@/lib/server/api";
import { renewRecoveryCode } from "@/lib/server/passkeys";

/** Issues a new recovery code. It is shown once; the old one stops working. */
export const POST = api(async () => json({ recoveryCode: await renewRecoveryCode() }));
