"use strict";

const http = require("node:http");
const path = require("node:path");
const crypto = require("node:crypto");
const core = require("./lib/core.cjs");

const HOST = process.env.GANTT_BOX_HOST || "127.0.0.1";
const PORT = Number(process.env.GANTT_BOX_PORT || 8090);
const USER = process.env.GANTT_BOX_USER || "planner";
const PASSWORD = process.env.GANTT_BOX_PASSWORD || "";
const MAX_BODY = 512 * 1024;
const TEXT = "text/plain; charset=utf-8";
const JSON_TYPE = "application/json; charset=utf-8";
const CHALLENGE = 'Basic realm="Planner"';

const expectedAuth = PASSWORD
  ? Buffer.from(`Basic ${Buffer.from(`${USER}:${PASSWORD}`).toString("base64")}`)
  : null;

function dataDir() {
  return process.env.GANTT_BOX_DATA || path.join(__dirname, "data");
}

core.initDatabase(dataDir());

function isAuthorized(req) {
  if (!expectedAuth) return true;
  const given = Buffer.from(String(req.headers.authorization || ""));
  return given.length === expectedAuth.length && crypto.timingSafeEqual(given, expectedAuth);
}

function send(res, status, body, contentType) {
  const payload = body == null ? null : (Buffer.isBuffer(body) ? body : Buffer.from(String(body)));
  const headers = { "Content-Type": contentType, "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" };
  if (payload) headers["Content-Length"] = payload.length;
  res.writeHead(status, headers);
  res.end(payload);
}

function apiRespond(res, result) {
  if (result.status === 204) return send(res, 204, null, JSON_TYPE);
  return send(res, result.status, JSON.stringify(result.data), JSON_TYPE);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on("data", (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY) {
        const error = new Error("Request body too large");
        error.code = "ETOOMANY";
        reject(error);
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });
}

const server = http.createServer(async (req, res) => {
  let url;
  try {
    url = new URL(req.url, "http://localhost");
  } catch {
    return send(res, 400, "Bad request", TEXT);
  }

  const method = String(req.method || "GET").toUpperCase();

  if (!isAuthorized(req)) {
    res.setHeader("WWW-Authenticate", CHALLENGE);
    return send(res, 401, "Password required", TEXT);
  }

  if (url.pathname.startsWith("/api/")) {
    if (method === "GET" || method === "HEAD" || method === "DELETE") {
      return apiRespond(res, core.handleApi(method === "HEAD" ? "GET" : method, url.pathname, undefined));
    }
    let rawBody;
    try {
      rawBody = await readBody(req);
    } catch (error) {
      return send(res, error?.code === "ETOOMANY" ? 413 : 400, String(error?.message || "Invalid request body"), TEXT);
    }
    return apiRespond(res, core.handleApi(method, url.pathname, rawBody));
  }

  if (method !== "GET" && method !== "HEAD") {
    return send(res, 405, "Method not supported", TEXT);
  }

  const file = core.readStaticFile(path.join(__dirname, "renderer"), url.pathname);
  if (method === "HEAD") {
    res.writeHead(file.status, {
      "Content-Type": file.contentType,
      "Content-Length": file.body.length,
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    });
    return res.end();
  }
  return send(res, file.status, file.body, file.contentType);
});

server.on("error", (error) => {
  console.error(`Failed to start Gantt Box: ${error?.message || error}`);
  core.closeDatabase();
  process.exit(1);
});

server.listen(PORT, HOST, () => {
  console.log(`Gantt Box: http://${HOST}:${PORT}/ — auth: ${PASSWORD ? `password (${USER})` : "none"}, database: ${dataDir()}`);
});

function shutdown() {
  server.close(() => {
    core.closeDatabase();
    process.exit(0);
  });
  setTimeout(() => process.exit(0), 3000).unref();
}

process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);
