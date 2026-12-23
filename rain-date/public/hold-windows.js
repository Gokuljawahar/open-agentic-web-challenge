// Talks to suppliers' own sites. Reads use a hidden frame on the supplier's site. Holds use
// one window that visits each supplier in turn, so the couple opens it once and confirms
// on every supplier's own page. It speaks the runtime's action bridge protocol.
import { ActionBridgeClient } from "./runtime/action-transport.js";

const PROTOCOL = "nsdeploy-actions-v1";
const bridge = supplier => `${supplier.origin}/bridge/action-bridge.html`;

export class HoldWindows {
  /** Open the window. Call it inside the couple's click, or the browser blocks it. */
  open(first) {
    this.window = window.open(bridge(first), "rain-date-holds", "popup,width=620,height=640");
    this.at = first.id;
    return Boolean(this.window);
  }

  close() {
    this.window?.close();
    this.window = null;
  }

  hold(supplier, args) {
    const target = this.window;
    if (!target || target.closed) return Promise.reject(new Error("The hold window was closed."));
    if (this.at !== supplier.id) target.location.href = bridge(supplier);
    this.at = supplier.id;
    return new Promise((resolve, reject) => {
      let port = null;
      const finish = (settle, value) => { clearInterval(watch); window.removeEventListener("message", receive); port?.close(); settle(value); };
      const receive = event => {
        if (port || event.source !== target || event.origin !== supplier.origin || event.data?.protocol !== PROTOCOL || event.data.type !== "ready") return;
        const channel = new MessageChannel();
        port = channel.port1;
        port.onmessage = ({ data }) => (data?.ok ? finish(resolve, data.value) : finish(reject, new Error("The supplier's window reported a problem.")));
        target.postMessage({ protocol: PROTOCOL, type: "connect" }, supplier.origin, [channel.port2]);
        port.postMessage({ id: 1, type: "execute", name: "hold_date", args, requestId: `hold-${args.key.slice(0, 12)}` });
      };
      const watch = setInterval(() => { if (target.closed) finish(reject, new Error("The hold window was closed.")); }, 400);
      window.addEventListener("message", receive);
    });
  }
}

/** The calls Rain Date may make to one supplier. */
export function supplierClient(supplier, demo, windows) {
  const post = async (op, body) => {
    const response = await fetch(`${supplier.origin}/api/${op}`, {
      method: "POST", keepalive: true, credentials: "omit", headers: { "content-type": "application/json" }, body: JSON.stringify({ demo, ...body }),
    });
    return response.json();
  };
  return {
    async dates() {
      const client = new ActionBridgeClient(bridge(supplier), supplier.name);
      try {
        await client.connect();
        return await client.request("execute", { name: "get_free_dates", args: { demo }, requestId: `dates-${Date.now()}`, slyData: {} });
      } finally {
        client.dispose();
      }
    },
    hold: args => windows.hold(supplier, { demo, ...args }),
    extend: key => post("extend", { key }),
    release: key => post("release", { key }),
    status: key => post("status", { key }),
    takeForDemo: date => post("take", { date }),
  };
}
