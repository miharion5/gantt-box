"use strict";

const { app, BrowserWindow, ipcMain, protocol } = require("electron");
const path = require("node:path");
const core = require("./lib/core.cjs");

protocol.registerSchemesAsPrivileged([
  {
    scheme: "scheduler",
    privileges: {
      standard: true,
      secure: true,
      supportFetchApi: true,
      corsEnabled: true,
    },
  },
]);

function dataDir() {
  if (process.env.GANTT_BOX_DATA) return process.env.GANTT_BOX_DATA;
  return app.isPackaged
    ? path.join(path.dirname(process.execPath), "data")
    : path.join(__dirname, "data");
}

function rendererRoot() {
  return app.getAppPath();
}

function serveRenderer(pathname) {
  const result = core.readStaticFile(path.join(rendererRoot(), "renderer"), pathname);
  return new Response(result.status === 204 ? null : result.body, {
    status: result.status,
    headers: {
      "Content-Type": result.contentType,
      "Cache-Control": "no-store",
    },
  });
}

async function handleSchedulerRequest(request) {
  const url = new URL(request.url);
  if (url.hostname !== "app") {
    return new Response("Bad host", { status: 400 });
  }
  if (url.pathname.startsWith("/api/")) {
    const rawBody = request.method === "GET" || request.method === "DELETE"
      ? undefined
      : await request.text();
    const result = core.handleApi(request.method, url.pathname, rawBody);
    return new Response(result.status === 204 ? null : JSON.stringify(result.data), {
      status: result.status,
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Cache-Control": "no-store",
      },
    });
  }
  return serveRenderer(url.pathname);
}

async function runSmoke(win) {
  const script = `
    (async () => {
      const fail = [];
      const call = async (method, path, body) => {
        const response = await window.schedulerApp.request({ method, path, body });
        return { status: response.status, json: response.data };
      };
      const expect = (condition, message) => {
        if (!condition) fail.push(message);
      };

      if (!document.title.startsWith('Gantt Box')) fail.push('Unexpected window title');
      if (!document.querySelector('#project-select') || !document.querySelector('#bars-layer')) {
        fail.push('Missing task UI elements');
      }

      const projects = await call('GET', '/api/projects');
      expect(projects.status === 200 && Array.isArray(projects.json), 'GET /api/projects');
      const firstProjectId = projects.json?.[0]?.id;

      const project = await call('POST', '/api/projects', { name: 'Smoke ' + Date.now() });
      expect(project.status === 200 && project.json?.id, 'POST /api/projects');
      const projectId = project.json.id;

      const task = await call('POST', '/api/projects/' + projectId + '/tasks', {
        name: 'Task', start: '2026-12-01', end: '2026-12-03',
      });
      expect(task.status === 200 && task.json?.id, 'POST task');
      const taskId = task.json.id;

      const updated = await call('PUT', '/api/tasks/' + taskId, { name: 'Task 2', start: '2026-12-02', end: '2026-12-04' });
      expect(updated.status === 200 && updated.json?.name === 'Task 2', 'PUT task');

      const group = await call('POST', '/api/projects/' + projectId + '/tasks', {
        name: 'Group', start: '2026-12-01', end: '2026-12-05',
      });
      expect(group.status === 200 && group.json?.id, 'POST group');
      const child = await call('POST', '/api/projects/' + projectId + '/tasks', {
        name: 'Subtask', start: '2026-12-01', end: '2026-12-02',
      });
      expect(child.status === 200 && child.json?.id, 'POST subtask');

      const parented = await call('PUT', '/api/tasks/' + child.json.id + '/parent', { parentId: group.json.id });
      expect(parented.status === 200 && parented.json?.parentId === group.json.id, 'PUT parent');

      const currentTasks = await call('GET', '/api/projects/' + projectId + '/tasks');
      expect(currentTasks.status === 200 && currentTasks.json?.length === 3, 'GET project tasks');
      const reordered = await call('PUT', '/api/projects/' + projectId + '/tasks/reorder', {
        taskIds: currentTasks.json.map((x) => x.id),
      });
      expect(reordered.status === 204, 'PUT reorder');

      const sorted = await call('POST', '/api/projects/' + projectId + '/tasks/sort-by-date');
      expect(sorted.status === 204, 'POST sort-by-date');

      const detached = await call('PUT', '/api/tasks/' + child.json.id + '/parent', { parentId: null });
      expect(detached.status === 200 && detached.json?.parentId === null, 'DETACH parent');

      for (const id of [taskId, group.json.id, child.json.id]) {
        expect((await call('DELETE', '/api/tasks/' + id)).status === 204, 'DELETE task ' + id);
      }
      expect((await call('DELETE', '/api/projects/' + projectId)).status === 204, 'DELETE project');
      expect((await call('GET', '/api/notes')).status === 404, 'GET /api/notes must be absent');

      return { fail, firstProjectId };
    })()
  `;

  let result;
  try {
    result = await win.webContents.executeJavaScript(script, true);
  } catch (error) {
    console.error(`smoke failed: ${error?.stack || error}`);
    process.exitCode = 1;
    app.quit();
    return;
  }
  if (result?.fail?.length) {
    console.error(`smoke failed: ${result.fail.join("; ")}`);
    process.exitCode = 1;
  } else {
    console.log("smoke ok");
  }
  app.quit();
}

function createWindow() {
  const isSmoke = process.env.GANTT_BOX_SMOKE === "1";
  const win = new BrowserWindow({
    width: 1400,
    height: 900,
    minWidth: 900,
    minHeight: 560,
    icon: path.join(__dirname, "assets", "icon.ico"),
    backgroundColor: "#1e1e2e",
    autoHideMenuBar: true,
    show: !isSmoke,
    webPreferences: {
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      preload: path.join(__dirname, "preload.cjs"),
    },
  });
  win.removeMenu();
  win.loadURL("scheduler://app/index.html");

  if (isSmoke) {
    win.webContents.on("console-message", (_event, level, message) => {
      if (level >= 2) console.error(`renderer: ${message}`);
    });
    win.webContents.once("did-finish-load", () => {
      runSmoke(win).catch((error) => {
        console.error(`smoke failed: ${error?.stack || error}`);
        process.exitCode = 1;
        app.quit();
      });
    });
  }
}

app.whenReady().then(() => {
  core.initDatabase(dataDir());
  protocol.handle("scheduler", handleSchedulerRequest);
  ipcMain.handle("scheduler:request", (_event, request) => {
    if (typeof request?.path !== "string" || !request.path.startsWith("/api/")) {
      return core.apiToResponse(core.badRequest("Invalid request"));
    }
    try {
      return core.apiToResponse(core.handleApi(request.method || "GET", request.path, request.body));
    } catch (error) {
      console.error(error);
      return core.apiToResponse(core.serverError());
    }
  });
  createWindow();

  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on("window-all-closed", () => {
  core.closeDatabase();
  app.quit();
});
