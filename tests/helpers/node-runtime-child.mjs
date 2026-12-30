import { syntheticRuntimeConfig } from "../../platform/node/config.ts";
import { startPersistentRuntime } from "../../platform/node/runtime.mjs";

try {
  const runtime = await startPersistentRuntime(syntheticRuntimeConfig(process.env));
  let stopping = false;
  process.on("message", async message => {
    if (message !== "shutdown" || stopping) return;
    stopping = true;
    try {
      const result = await runtime.close();
      process.send?.({ type: "closed", ...result });
    } catch {
      process.exitCode = 1;
    } finally {
      process.disconnect?.();
    }
  });
  process.send?.({ type: "ready", origin: runtime.origin });
} catch {
  process.send?.({ type: "failed" });
  process.exitCode = 1;
  process.disconnect?.();
}
