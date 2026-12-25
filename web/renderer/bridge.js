"use strict";

if (!window.schedulerApp) {
  window.schedulerApp = {
    async request({ method = "GET", path, body }) {
      const withBody = method !== "GET" && method !== "HEAD" && method !== "DELETE" && body !== undefined && body !== null;
      let res;
      try {
        res = await fetch(path, {
          method,
          headers: withBody ? { "Content-Type": "application/json" } : undefined,
          body: withBody ? JSON.stringify(body) : undefined,
        });
      } catch {
        return { ok: false, status: 0, data: { error: "Server unavailable" } };
      }
      const data = res.status === 204 ? null : await res.json().catch(() => null);
      return { ok: res.ok, status: res.status, data };
    },
  };
}
