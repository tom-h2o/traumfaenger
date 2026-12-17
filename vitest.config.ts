import path from "node:path";
import { defineConfig } from "vitest/config";

// The diary's dates are local dates; the tests run in the owner's time zone.
process.env.TZ = "Europe/Berlin";

export default defineConfig({
  resolve: {
    alias: {
      "@": path.resolve(import.meta.dirname, "src"),
      // Outside a React server build this package throws on import; tests need it to do nothing.
      "server-only": path.resolve(import.meta.dirname, "tests/stubs/server-only.ts"),
    },
  },
  test: {
    environment: "node",
    include: ["tests/**/*.test.ts"],
    // Tests must never reach the real Sheet or Blob store.
    env: { GOOGLE_SERVICE_ACCOUNT_JSON: "", BLOB_READ_WRITE_TOKEN: "", BLOB_STORE_ID: "" },
  },
});
