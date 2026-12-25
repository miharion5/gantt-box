"use strict";

const { spawn } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const PORT = Number(process.env.GANTT_BOX_SMOKE_PORT || 8199);
const USER = "smoke";
const PASSWORD = "smoke-password";
const BASE = `http://127.0.0.1:${PORT}`;
const AUTH = `Basic ${Buffer.from(`${USER}:${PASSWORD}`).toString("base64")}`;
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "scheduler-server-smoke-"));

const fail = [];
function expect(condition, message) {
  if (!condition) fail.push(message);
}

const child = spawn(process.execPath, [path.join(__dirname, "..", "server.cjs")], {
  env: {
    ...process.env,
    GANTT_BOX_HOST: "127.0.0.1",
    GANTT_BOX_PORT: String(PORT),
    GANTT_BOX_DATA: dataDir,
    GANTT_BOX_USER: USER,
    GANTT_BOX_PASSWORD: PASSWORD,
  },
  stdio: ["ignore", "pipe", "pipe"],
});
child.stdout.on("data", (chunk) => process.stdout.write(`server: ${chunk}`));
child.stderr.on("data", (chunk) => process.stderr.write(`server: ${chunk}`));

async function call(method, pathname, body, { auth = true } = {}) {
  const headers = {};
  if (auth) headers.Authorization = AUTH;
  if (body !== undefined) headers["Content-Type"] = "application/json";
  const res = await fetch(BASE + pathname, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = res.status === 204 ? null : await res.json().catch(() => null);
  return { status: res.status, data };
}

async function raw(pathname, { auth = true } = {}) {
  const res = await fetch(BASE + pathname, { headers: auth ? { Authorization: AUTH } : {} });
  return { status: res.status, text: await res.text() };
}

async function waitForServer() {
  const deadline = Date.now() + 15000;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`${BASE}/api/projects`);
      if (res.status === 401) return true;
    } catch {
      // server is still starting
    }
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  return false;
}

async function run() {
  if (!(await waitForServer())) {
    fail.push("Server did not start at " + BASE);
    return;
  }

  expect((await raw("/api/projects", { auth: false })).status === 401, "Without password expect 401");
  const wrong = await fetch(`${BASE}/api/projects`, { headers: { Authorization: "Basic " + Buffer.from(`${USER}:nope`).toString("base64") } });
  expect(wrong.status === 401, "Wrong password expect 401");

  const index = await raw("/");
  expect(index.status === 200 && index.text.includes("<title>Gantt Box"), "GET / serves Gantt Box");
  expect(index.text.includes("bridge.js"), "index.html includes bridge.js");
  const bridge = await raw("/bridge.js");
  expect(bridge.status === 200 && bridge.text.includes("window.schedulerApp"), "GET /bridge.js serves the bridge");
  const traversal = await raw("/..%2Fserver.cjs");
  expect(!traversal.text.includes("node:http"), "Path traversal does not expose server sources");

  const projects = await call("GET", "/api/projects");
  expect(projects.status === 200 && Array.isArray(projects.data), "GET /api/projects");
  expect(projects.data?.length === 2, "Empty database seeded with two projects");

  const project = await call("POST", "/api/projects", { name: "Smoke " + Date.now() });
  expect(project.status === 200 && project.data?.id, "POST /api/projects");
  const projectId = project.data.id;

  const task = await call("POST", `/api/projects/${projectId}/tasks`, { name: "Task", start: "2026-12-01", end: "2026-12-03" });
  expect(task.status === 200 && task.data?.id, "POST task");
  const taskId = task.data.id;

  const updated = await call("PUT", `/api/tasks/${taskId}`, { name: "Task 2", start: "2026-12-02", end: "2026-12-04" });
  expect(updated.status === 200 && updated.data?.name === "Task 2", "PUT task");

  const badDates = await call("POST", `/api/projects/${projectId}/tasks`, { name: "Bad dates", start: "2026-12-05", end: "2026-12-01" });
  expect(badDates.status === 400, "Reversed date interval is rejected");

  const group = await call("POST", `/api/projects/${projectId}/tasks`, { name: "Group", start: "2026-12-01", end: "2026-12-05" });
  expect(group.status === 200 && group.data?.id, "POST group");
  const childTask = await call("POST", `/api/projects/${projectId}/tasks`, { name: "Subtask", start: "2026-12-01", end: "2026-12-02" });
  expect(childTask.status === 200 && childTask.data?.id, "POST subtask");

  const parented = await call("PUT", `/api/tasks/${childTask.data.id}/parent`, { parentId: group.data.id });
  expect(parented.status === 200 && parented.data?.parentId === group.data.id, "PUT parent");

  const currentTasks = await call("GET", `/api/projects/${projectId}/tasks`);
  expect(currentTasks.status === 200 && currentTasks.data?.length === 3, "GET project tasks");

  const reordered = await call("PUT", `/api/projects/${projectId}/tasks/reorder`, { taskIds: currentTasks.data.map((x) => x.id) });
  expect(reordered.status === 204, "PUT reorder");

  const sorted = await call("POST", `/api/projects/${projectId}/tasks/sort-by-date`);
  expect(sorted.status === 204, "POST sort-by-date");

  const detached = await call("PUT", `/api/tasks/${childTask.data.id}/parent`, { parentId: null });
  expect(detached.status === 200 && detached.data?.parentId === null, "PUT parent = null");

  const otherProject = projects.data.find((p) => p.id !== projectId);
  const moved = await call("PUT", `/api/tasks/${taskId}/project`, { projectId: otherProject.id });
  expect(moved.status === 200 && moved.data?.moved === true, "PUT task project (move)");
  const movedTasks = await call("GET", `/api/projects/${otherProject.id}/tasks`);
  expect(movedTasks.data?.some((x) => x.id === taskId && x.parentId === null), "Moved task is visible in the other project");
  expect((await call("GET", `/api/projects/${projectId}/tasks`)).data?.length === 2, "One task removed from the source project");
  const reParented = await call("PUT", `/api/tasks/${childTask.data.id}/parent`, { parentId: group.data.id });
  expect(reParented.status === 200, "subtask moved back into the group");
  const movedGroup = await call("PUT", `/api/tasks/${group.data.id}/project`, { projectId: otherProject.id });
  expect(movedGroup.status === 200 && movedGroup.data?.taskIds?.length === 2, "Group moves with its subtasks");
  const otherTasks = await call("GET", `/api/projects/${otherProject.id}/tasks`);
  expect(otherTasks.data?.length === 3 && otherTasks.data.every((x) => x.parentId === null || x.parentId === group.data.id), "Group and subtask in the target project");
  expect((await call("PUT", `/api/tasks/${taskId}/project`, { projectId: 999999 })).status === 404, "Move to a nonexistent project — 404");
  for (const id of [taskId, group.data.id, childTask.data.id]) {
    expect((await call("DELETE", `/api/tasks/${id}`)).status === 204, `DELETE task ${id}`);
  }
  expect((await call("DELETE", `/api/projects/${projectId}`)).status === 204, "DELETE project");
  expect((await call("GET", "/api/notes")).status === 404, "GET /api/notes must be absent");
}

run()
  .catch((error) => fail.push(String(error?.stack || error)))
  .finally(() => {
    child.kill("SIGTERM");
    fs.rmSync(dataDir, { recursive: true, force: true });
    if (fail.length) {
      console.error(`server smoke failed: ${fail.join("; ")}`);
      process.exit(1);
    }
    console.log("server smoke ok");
    process.exit(0);
  });
