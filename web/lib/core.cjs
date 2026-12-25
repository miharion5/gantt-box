"use strict";

const fs = require("node:fs");
const path = require("node:path");
const { DatabaseSync } = require("node:sqlite");

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
  ".png": "image/png",
};

let db = null;

function initDatabase(dbDir) {
  fs.mkdirSync(dbDir, { recursive: true });
  db = new DatabaseSync(path.join(dbDir, "gantt-box.db"));
  db.exec("PRAGMA foreign_keys = ON");
  db.exec(`
    CREATE TABLE IF NOT EXISTS projects(
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS tasks(
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      start TEXT NOT NULL,
      end TEXT NOT NULL,
      parent_id INTEGER REFERENCES tasks(id) ON DELETE SET NULL,
      position INTEGER NOT NULL DEFAULT 0
    );
    CREATE INDEX IF NOT EXISTS idx_tasks_project ON tasks(project_id);
    CREATE INDEX IF NOT EXISTS idx_tasks_parent ON tasks(parent_id);
  `);

  const count = db.prepare("SELECT COUNT(*) AS count FROM projects").get().count;
  if (Number(count) === 0) {
    db.prepare("INSERT INTO projects(name) VALUES (?)").run("Work");
    db.prepare("INSERT INTO projects(name) VALUES (?)").run("Personal");
  }
}

function closeDatabase() {
  if (db) {
    db.close();
    db = null;
  }
}

function response(data, status = 200) {
  return { status, data };
}

function noContent() {
  return { status: 204, data: null };
}

function badRequest(message) {
  return response({ error: message }, 400);
}

function notFound(message = "not_found") {
  return response({ error: message }, 404);
}

function serverError(message = "internal_error") {
  return response({ error: message }, 500);
}

function apiToResponse(result) {
  return {
    ok: result.status >= 200 && result.status < 300,
    status: result.status,
    data: result.data,
  };
}

function validDates(start, end) {
  const okStart = /^\d{4}-\d{2}-\d{2}$/.test(start || "");
  const okEnd = /^\d{4}-\d{2}-\d{2}$/.test(end || "");
  if (!okStart || !okEnd) return "invalid_dates";
  if (end < start) return "end_before_start";
  return null;
}

function readTask(row) {
  return {
    id: Number(row.id),
    name: row.name,
    start: row.start,
    end: row.end,
    parentId: row.parent_id == null ? null : Number(row.parent_id),
    position: Number(row.position),
  };
}

function readProject(row) {
  return {
    id: Number(row.id),
    name: row.name,
    taskCount: Number(row.task_count),
  };
}

function nextPosition(projectId, parentId) {
  const parentValue = parentId == null ? null : Number(parentId);
  const row = db.prepare(`
    SELECT COALESCE(MAX(position), -1) + 1 AS position
    FROM tasks
    WHERE project_id = ? AND (parent_id IS ? OR parent_id = ?)
  `).get(projectId, parentValue, parentValue);
  return Number(row.position);
}

function validateParent(projectId, taskId, parentId) {
  if (taskId != null && Number(parentId) === Number(taskId)) {
    return "self_group";
  }

  if (taskId != null) {
    const child = db.prepare("SELECT 1 AS ok FROM tasks WHERE parent_id = ? LIMIT 1").get(Number(taskId));
    if (child) return "group_has_subtasks";
  }

  const parent = db.prepare("SELECT project_id, parent_id FROM tasks WHERE id = ?").get(Number(parentId));
  if (!parent) return "no_such_group";
  if (Number(parent.project_id) !== Number(projectId)) return "other_project_group";
  if (parent.parent_id != null) return "one_level_only";
  return null;
}

function taskIdsForProject(projectId) {
  return db.prepare("SELECT id, name, start, end, parent_id, position FROM tasks WHERE project_id = ? ORDER BY id").all(projectId);
}

function writePositions(positions) {
  db.exec("BEGIN");
  try {
    const update = db.prepare("UPDATE tasks SET position = ? WHERE id = ?");
    for (const [id, position] of positions) update.run(position, id);
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
  return noContent();
}

function applyReorder(projectId, taskIds) {
  const rows = taskIdsForProject(projectId);
  const parents = new Map(rows.map((row) => [Number(row.id), row.parent_id == null ? null : Number(row.parent_id)]));
  if (taskIds.length !== parents.size || !taskIds.every((id) => parents.has(Number(id)))) {
    return badRequest("incomplete_task_list");
  }

  const positions = [];
  let rootPosition = 0;
  const childPositions = new Map();
  for (const rawId of taskIds) {
    const id = Number(rawId);
    const parentId = parents.get(id);
    if (parentId == null) {
      positions.push([id, rootPosition++]);
    } else {
      const position = childPositions.get(parentId) || 0;
      positions.push([id, position]);
      childPositions.set(parentId, position + 1);
    }
  }

  return writePositions(positions);
}

function normalizeBody(body) {
  if (body == null) return {};
  if (typeof body === "string") return body.trim() ? JSON.parse(body) : {};
  return body;
}

function handleApi(method, pathname, rawBody) {
  let match;
  try {
    if (method === "GET" && pathname === "/api/projects") {
      const rows = db.prepare(`
        SELECT p.id, p.name,
               (SELECT COUNT(*) FROM tasks t WHERE t.project_id = p.id) AS task_count
        FROM projects p
        ORDER BY p.id
      `).all();
      return response(rows.map(readProject));
    }

    if (method === "POST" && pathname === "/api/projects") {
      const body = normalizeBody(rawBody);
      const name = String(body.name ?? "").trim();
      if (!name || name.length > 80) return badRequest("invalid_project_name");
      const result = db.prepare("INSERT INTO projects(name) VALUES (?)").run(name);
      return response({ id: Number(result.lastInsertRowid), name, taskCount: 0 });
    }

    match = pathname.match(/^\/api\/projects\/(\d+)$/);
    if (match) {
      const id = Number(match[1]);
      if (method === "PUT") {
        const body = normalizeBody(rawBody);
        const name = String(body.name ?? "").trim();
        if (!name || name.length > 80) return badRequest("invalid_project_name");
        const result = db.prepare("UPDATE projects SET name = ? WHERE id = ?").run(name, id);
        return result.changes > 0 ? noContent() : notFound("project_not_found");
      }
      if (method === "DELETE") {
        const result = db.prepare("DELETE FROM projects WHERE id = ?").run(id);
        return result.changes > 0 ? noContent() : notFound("project_not_found");
      }
    }

    match = pathname.match(/^\/api\/projects\/(\d+)\/tasks$/);
    if (match) {
      const projectId = Number(match[1]);
      if (method === "GET") {
        const rows = db.prepare(`
          SELECT id, name, start, end, parent_id, position
          FROM tasks
          WHERE project_id = ?
          ORDER BY
            CASE WHEN parent_id IS NULL THEN position
                 ELSE (SELECT g.position FROM tasks g WHERE g.id = tasks.parent_id) END,
            CASE WHEN parent_id IS NULL THEN 0 ELSE 1 END,
            position,
            id
        `).all(projectId);
        return response(rows.map(readTask));
      }
      if (method === "POST") {
        const body = normalizeBody(rawBody);
        const name = String(body.name ?? "").trim();
        if (!name || name.length > 200) return badRequest("invalid_task_name");
        const dateError = validDates(body.start, body.end);
        if (dateError) return badRequest(dateError);
        if (!db.prepare("SELECT 1 AS ok FROM projects WHERE id = ?").get(projectId)) {
          return notFound("project_not_found");
        }
        let parentId = null;
        if (body.parentId != null) {
          const parentError = validateParent(projectId, null, body.parentId);
          if (parentError) return badRequest(parentError);
          parentId = Number(body.parentId);
        }
        const position = nextPosition(projectId, parentId);
        const result = db.prepare(`
          INSERT INTO tasks(project_id, name, start, end, parent_id, position)
          VALUES (?, ?, ?, ?, ?, ?)
        `).run(projectId, name, body.start, body.end, parentId, position);
        const row = db.prepare("SELECT id, name, start, end, parent_id, position FROM tasks WHERE id = ?").get(Number(result.lastInsertRowid));
        return response(readTask(row));
      }
    }

    match = pathname.match(/^\/api\/tasks\/(\d+)$/);
    if (match && method === "PUT") {
      const id = Number(match[1]);
      const current = db.prepare("SELECT name, start, end FROM tasks WHERE id = ?").get(id);
      if (!current) return notFound("task_not_found");
      const body = normalizeBody(rawBody);
      const name = (body.name ?? current.name).trim();
      const start = body.start ?? current.start;
      const end = body.end ?? current.end;
      if (!name || name.length > 200) return badRequest("invalid_task_name");
      const dateError = validDates(start, end);
      if (dateError) return badRequest(dateError);
      db.prepare("UPDATE tasks SET name = ?, start = ?, end = ? WHERE id = ?").run(name, start, end, id);
      const row = db.prepare("SELECT id, name, start, end, parent_id, position FROM tasks WHERE id = ?").get(id);
      return response(readTask(row));
    }
    if (match && method === "DELETE") {
      const id = Number(match[1]);
      const current = db.prepare("SELECT 1 AS ok FROM tasks WHERE id = ?").get(id);
      if (!current) return notFound("task_not_found");
      db.exec("BEGIN");
      try {
        db.prepare("UPDATE tasks SET parent_id = NULL WHERE parent_id = ?").run(id);
        db.prepare("DELETE FROM tasks WHERE id = ?").run(id);
        db.exec("COMMIT");
      } catch (error) {
        db.exec("ROLLBACK");
        throw error;
      }
      return noContent();
    }

    match = pathname.match(/^\/api\/tasks\/(\d+)\/project$/);
    if (match && method === "PUT") {
      const id = Number(match[1]);
      const task = db.prepare("SELECT project_id, parent_id FROM tasks WHERE id = ?").get(id);
      if (!task) return notFound("task_not_found");
      const body = normalizeBody(rawBody);
      const targetProjectId = Number(body.projectId);
      if (!Number.isInteger(targetProjectId) || targetProjectId <= 0) {
        return badRequest("invalid_project_id");
      }
      if (targetProjectId === Number(task.project_id)) return response({ moved: false });
      if (!db.prepare("SELECT 1 AS ok FROM projects WHERE id = ?").get(targetProjectId)) {
        return notFound("project_not_found");
      }

      const ids = [id];
      const childRows = db.prepare("SELECT id FROM tasks WHERE parent_id = ? ORDER BY position, id").all(id);
      for (const child of childRows) ids.push(Number(child.id));

      db.exec("BEGIN");
      try {
        const moveToProject = db.prepare("UPDATE tasks SET project_id = ? WHERE id = ?");
        const setParent = db.prepare("UPDATE tasks SET parent_id = ?, position = ? WHERE id = ?");
        let rootPosition = nextPosition(targetProjectId, null);
        for (const childId of ids) {
          moveToProject.run(targetProjectId, childId);
          if (childId === id) {
            const position = task.parent_id == null ? rootPosition++ : nextPosition(targetProjectId, null);
            setParent.run(null, position, childId);
          } else {
            const position = nextPosition(targetProjectId, id);
            setParent.run(id, position, childId);
          }
        }
        db.exec("COMMIT");
      } catch (error) {
        db.exec("ROLLBACK");
        throw error;
      }
      return response({ moved: true, taskIds: ids });
    }

    match = pathname.match(/^\/api\/tasks\/(\d+)\/parent$/);
    if (match && method === "PUT") {
      const id = Number(match[1]);
      const task = db.prepare("SELECT project_id FROM tasks WHERE id = ?").get(id);
      if (!task) return notFound("task_not_found");
      const body = normalizeBody(rawBody);
      let parentId = null;
      if (body.parentId != null) {
        const parentError = validateParent(task.project_id, id, body.parentId);
        if (parentError) return badRequest(parentError);
        parentId = Number(body.parentId);
      }
      const position = nextPosition(Number(task.project_id), parentId);
      db.prepare("UPDATE tasks SET parent_id = ?, position = ? WHERE id = ?").run(parentId, position, id);
      const row = db.prepare("SELECT id, name, start, end, parent_id, position FROM tasks WHERE id = ?").get(id);
      return response(readTask(row));
    }

    match = pathname.match(/^\/api\/projects\/(\d+)\/tasks\/reorder$/);
    if (match && method === "PUT") {
      const body = normalizeBody(rawBody);
      if (!Array.isArray(body.taskIds) || !body.taskIds.length) {
        return badRequest("invalid_order_list");
      }
      if (new Set(body.taskIds.map(Number)).size !== body.taskIds.length) {
        return badRequest("invalid_order_list");
      }
      return applyReorder(Number(match[1]), body.taskIds);
    }

    match = pathname.match(/^\/api\/projects\/(\d+)\/tasks\/sort-by-date$/);
    if (match && method === "POST") {
      const projectId = Number(match[1]);
      if (!db.prepare("SELECT 1 AS ok FROM projects WHERE id = ?").get(projectId)) {
        return notFound("project_not_found");
      }
      const roots = db.prepare("SELECT id FROM tasks WHERE project_id = ? AND parent_id IS NULL ORDER BY start, id").all(projectId).map((r) => Number(r.id));
      const positions = roots.map((id, index) => [id, index]);
      for (const groupId of roots) {
        const children = db.prepare("SELECT id FROM tasks WHERE parent_id = ? ORDER BY start, id").all(groupId).map((r) => Number(r.id));
        children.forEach((id, index) => positions.push([id, index]));
      }
      return writePositions(positions);
    }
  } catch (error) {
    if (error instanceof SyntaxError) return badRequest("invalid_json");
    console.error(error);
    return serverError();
  }

  return notFound("route_not_found");
}

function readStaticFile(rendererRoot, pathname) {
  const relative = pathname === "/" ? "index.html" : pathname.replace(/^\/+/, "");
  const root = path.resolve(rendererRoot);
  const target = path.normalize(path.join(root, relative));
  if (target !== root && !target.startsWith(root + path.sep)) {
    return { status: 403, body: Buffer.from("Forbidden"), contentType: "text/plain; charset=utf-8" };
  }
  if (!fs.existsSync(target) || fs.statSync(target).isDirectory()) {
    return { status: 404, body: Buffer.from("Not found"), contentType: "text/plain; charset=utf-8" };
  }
  const ext = path.extname(target).toLowerCase();
  return {
    status: 200,
    body: fs.readFileSync(target),
    contentType: MIME[ext] || "application/octet-stream",
  };
}

module.exports = {
  MIME,
  initDatabase,
  closeDatabase,
  handleApi,
  apiToResponse,
  response,
  noContent,
  badRequest,
  notFound,
  serverError,
  readStaticFile,
};
