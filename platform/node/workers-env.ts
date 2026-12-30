/** Server-only bridge used by the Node build. The custom server owns this state. */
const runtimeKey = Symbol.for("vida-en-orden.node-poc.runtime");

export const env = new Proxy({}, {
  get(_target, property) {
    const runtime = Reflect.get(globalThis, runtimeKey) as Record<PropertyKey, unknown> | undefined;
    return runtime?.[property];
  },
}) as Cloudflare.Env;
