import { api } from "@/lib/server/api";
import { me } from "@/lib/server/pforte";

/** The Pforte's package fixes this path and the shape of the answer. */
export const GET = api(({ request, origin }) => me(request, origin), { auth: false });
