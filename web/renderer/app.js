"use strict";

const DAY = 86400000;
const VIEWS = {
  day: { px: 40 },
  week: { px: 16 },
  month: { px: 11 },
};
const MONTHS = ["January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December"];
const MONTHS_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun",
  "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const WEEK_LETTERS = ["su", "mo", "tu", "we", "th", "fr", "sa"];

const STRINGS = {
  prev: "Back", next: "Forward", today: "Today",
  day: "Day", week: "Week", month: "Month",
  project: "Project", projectAdd: "New project",
  projectRename: "Rename project", projectDelete: "Delete project",
  addTask: "＋ New task",
  splitterHint: "Drag to resize the list; double-click to fit it to name widths again",
  cancel: "Cancel", ok: "OK", delete: "Delete",
  badPayload: "Invalid request payload", dbError: "Local database error",
  requestFailed: "Request failed",
  noProjects: "No projects",
  newProjectName: "New project name", projectName: "Project name",
  deleteProjectConfirm: "Delete project \"%s\" with all its tasks?",
  emptyTasks: "No tasks yet — add the first one on the left.",
  dragReorder: "Drag to reorder",
  expandSubtasks: "Expand subtasks", collapseSubtasks: "Collapse subtasks",
  endBeforeStart: "End date is before start date",
  deleteTask: "Delete task", taskActions: "Task actions",
  addSubtask: "Add subtask", ungroup: "Remove from group", toGroup: "Add to group →",
  menuBack: "← Back", groupTo: "To \"%s\"",
  toProject: "Move to another project →", projectTo: "To \"%s\"", projectChangeFailed: "Failed to move the task",
  moveTaskConfirm: "Move task \"%s\" to project \"%s\"?",
  moveGroupConfirm: "Move group \"%s\" with all subtasks to project \"%s\"?",
  moveSubtaskNote: " The subtask will be removed from the group.",
  moveOk: "Move",
  subtaskName: "Subtask", groupChangeFailed: "Failed to change the group",
  deleteTaskConfirm: "Delete task \"%s\"?", groupRemains: " Subtasks will remain in the list.",
  listWidthReset: "List width fitted to names again",
  createProjectFirst: "Create a project first", newTaskName: "New task",
  not_found: "Not found", route_not_found: "Route not found",
  invalid_dates: "Invalid dates", invalid_json: "Invalid JSON",
  end_before_start: "End date is before start date",
  self_group: "A task cannot be its own group",
  group_has_subtasks: "Cannot move a task with subtasks into a group",
  no_such_group: "No such group", other_project_group: "Group from another project",
  one_level_only: "Task is already in a group — nesting is one level only",
  incomplete_task_list: "The list does not cover all project tasks",
  invalid_order_list: "Invalid task order list",
  invalid_project_name: "Invalid project name", project_not_found: "Project not found",
  invalid_task_name: "Invalid task name", task_not_found: "Task not found",
  invalid_project_id: "Invalid project id",
  internal_error: "Internal server error",
};

const tr = (key) => STRINGS[key] ?? key;

const COLLAPSE_KEY = "scheduler.collapsed";
const LIST_W_KEY = "scheduler.leftW";
const PROJECT_KEY = "scheduler.project";
const VIEW_KEY = "scheduler.view";

const state = {
  projects: [],
  projectId: Number(localStorage.getItem(PROJECT_KEY)) || null,
  tasks: [],
  view: localStorage.getItem(VIEW_KEY) || "day",
  rangeStart: null,
  rangeEnd: null,
  firstLoad: true,
  collapsed: JSON.parse(localStorage.getItem(COLLAPSE_KEY) || "[]"),
};

const $ = (sel) => document.querySelector(sel);
const rightPane = $("#right-pane");
const rightContent = $("#right-content");
const rightHeader = $("#right-header");
const gridLayer = $("#grid-layer");
const barsLayer = $("#bars-layer");
const leftRows = $("#left-rows");
const splitter = $("#splitter");
const dialog = $("#dialog");
const dialogMessage = $("#dialog-message");
const dialogInput = $("#dialog-input");
const dialogOk = $("#dialog-ok");
const dialogCancel = $("#dialog-cancel");

const styles = getComputedStyle(document.documentElement);
const ROW_H = parseInt(styles.getPropertyValue("--row-h"));
const HEADER_H = parseInt(styles.getPropertyValue("--header-h"));

function pd(s) {
  const [y, m, d] = s.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}

function fmt(d) {
  return d.toISOString().slice(0, 10);
}

function short(d) {
  return d.toLocaleDateString("en-GB", { day: "numeric", month: "numeric", timeZone: "UTC" });
}

function today() {
  const n = new Date();
  return new Date(Date.UTC(n.getFullYear(), n.getMonth(), n.getDate()));
}

function addMonths(d, n) {
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + n, 1));
}

function monthStart(d) {
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1));
}

function daysBetween(a, b) {
  return Math.round((b - a) / DAY);
}

function dayOfWeek(d) {
  return d.getUTCDay();
}

function isWeekend(d) {
  const w = dayOfWeek(d);
  return w === 0 || w === 6;
}

function weekStart(d) {
  return new Date(d.getTime() - ((dayOfWeek(d) + 6) % 7) * DAY);
}

async function api(path, options = {}) {
  let body = options.body;
  if (typeof body === "string" && body) {
    try {
      body = JSON.parse(body);
    } catch {
      toast(tr("badPayload"));
      return null;
    }
  }

  let res;
  try {
    res = await window.schedulerApp.request({
      method: options.method || "GET",
      path,
      body,
    });
  } catch {
    toast(tr("dbError"));
    return null;
  }

  if (!res.ok) {
    toast(tr(res.data?.error) || tr("requestFailed"));
    return null;
  }
  return res.status === 204 ? null : res.data;
}

let toastTimer = null;

function toast(msg) {
  const el = $("#toast");
  el.textContent = msg;
  el.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove("show"), 2500);
}

let dialogResolve = null;
let dialogOnOk = null;

function openDialog({ message, input = null, okText = tr("ok"), cancelText = tr("cancel"), danger = false }) {
  return new Promise((resolve) => {
    dialogResolve = resolve;
    dialogMessage.textContent = message;
    if (input === null) {
      dialogInput.hidden = true;
      dialogInput.value = "";
      dialogOnOk = () => true;
    } else {
      dialogInput.hidden = false;
      dialogInput.value = String(input ?? "");
      dialogOnOk = () => {
        const value = dialogInput.value.trim();
        if (!value) {
          dialogInput.focus();
          return false;
        }
        return value;
      };
    }
    dialogOk.textContent = okText;
    dialogCancel.textContent = cancelText;
    dialogOk.classList.toggle("danger", danger);
    dialog.hidden = false;
    if (dialogInput.hidden) dialogOk.focus();
    else dialogInput.focus();
  });
}

function closeDialog(value) {
  dialog.hidden = true;
  const resolve = dialogResolve;
  dialogResolve = null;
  dialogOnOk = null;
  if (resolve) resolve(value);
}

dialogOk.addEventListener("click", () => {
  if (!dialogOnOk) return;
  const value = dialogOnOk();
  if (value === false) return;
  closeDialog(value === true ? true : value);
});

dialogCancel.addEventListener("click", () => closeDialog(inputWasShown() ? null : false));

dialog.addEventListener("keydown", (e) => {
  if (e.key === "Escape") closeDialog(inputWasShown() ? null : false);
  if (e.key === "Enter") dialogOk.click();
});

function inputWasShown() {
  return !dialogInput.hidden;
}

const confirmDialog = (message) => openDialog({ message, okText: tr("delete"), danger: true });
const promptDialog = (message, value = "") => openDialog({ message, input: value });

async function loadProjects() {
  state.projects = (await api("/api/projects")) || [];
  if (!state.projects.find((p) => p.id === state.projectId)) {
    state.projectId = state.projects[0]?.id ?? null;
  }
  renderProjects();
}

async function loadTasks() {
  state.tasks = state.projectId
    ? (await api(`/api/projects/${state.projectId}/tasks`)) || []
    : [];
}

function activeProject() {
  return state.projects.find((p) => p.id === state.projectId) ?? null;
}

function renderProjects() {
  const select = $("#project-select");
  select.innerHTML = "";
  if (!state.projects.length) {
    const empty = new Option(tr("noProjects"), "");
    empty.disabled = true;
    select.append(empty);
  } else {
    for (const p of state.projects) {
      select.append(new Option(p.name, String(p.id)));
    }
    select.value = state.projectId == null ? "" : String(state.projectId);
  }
  select.disabled = !state.projects.length;
  const project = activeProject();
  $("#project-rename").disabled = !project;
  $("#project-delete").disabled = !project;
}

async function selectProject(id) {
  if (!id || id === state.projectId) return;
  state.projectId = id;
  localStorage.setItem(PROJECT_KEY, id);
  renderProjects();
  await loadTasks();
  state.firstLoad = true;
  render();
}

async function addProject() {
  const name = await promptDialog(tr("newProjectName"));
  if (!name) return;
  const created = await api("/api/projects", {
    method: "POST",
    body: JSON.stringify({ name: name.trim() }),
  });
  if (!created) return;
  state.projectId = created.id;
  localStorage.setItem(PROJECT_KEY, created.id);
  await loadProjects();
  await loadTasks();
  state.firstLoad = true;
  render();
}

async function renameProject() {
  const project = activeProject();
  if (!project) return;
  const name = await promptDialog(tr("projectName"), project.name);
  if (!name || name.trim() === project.name) return;
  await api(`/api/projects/${project.id}`, {
    method: "PUT",
    body: JSON.stringify({ name: name.trim() }),
  });
  await loadProjects();
  render();
}

async function deleteProject() {
  const project = activeProject();
  if (!project) return;
  if (!await confirmDialog(tr("deleteProjectConfirm").replace("%s", project.name))) return;
  await api(`/api/projects/${project.id}`, { method: "DELETE" });
  state.projectId = null;
  await loadProjects();
  await loadTasks();
  state.firstLoad = true;
  render();
}

const isGroup = (t) => state.tasks.some((x) => x.parentId === t.id);

function visibleRows() {
  const children = new Map();
  for (const t of state.tasks) {
    if (t.parentId == null) continue;
    if (!children.has(t.parentId)) children.set(t.parentId, []);
    children.get(t.parentId).push(t);
  }
  const rows = [];
  for (const t of state.tasks) {
    if (t.parentId != null) continue;
    rows.push(t);
    if (!state.collapsed.includes(t.id)) rows.push(...(children.get(t.id) || []));
  }
  return rows;
}

function toggleCollapsed(id) {
  const at = state.collapsed.indexOf(id);
  if (at >= 0) state.collapsed.splice(at, 1);
  else state.collapsed.push(id);
  localStorage.setItem(COLLAPSE_KEY, JSON.stringify(state.collapsed));
  render();
}

function rowMeta(rows, i) {
  const t = rows[i];
  const prev = rows[i - 1];
  const next = rows[i + 1];
  const child = t.parentId != null;
  return {
    child,
    group: isGroup(t),
    firstChild: child && (!prev || prev.parentId !== t.parentId),
    lastChild: child && (!next || next.parentId !== t.parentId),
  };
}

function computeRange() {
  let min = today();
  let max = today();
  for (const t of state.tasks) {
    const s = pd(t.start);
    const e = pd(t.end);
    if (s < min) min = s;
    if (e > max) max = e;
  }
  state.rangeStart = addMonths(monthStart(min), -2);
  state.rangeEnd = addMonths(monthStart(max), 5);
  if (state.view === "week") {
    state.rangeStart = weekStart(state.rangeStart);
    state.rangeEnd = new Date(weekStart(new Date(state.rangeEnd.getTime() - DAY)).getTime() + 7 * DAY);
  }
}

function render(focusDate = null) {
  const px = VIEWS[state.view].px;
  computeRange();
  const totalDays = daysBetween(state.rangeStart, state.rangeEnd);
  const visible = visibleRows();
  const rows = Math.max(visible.length, 1);
  const gridHeight = rows * ROW_H;

  const keepScroll = { x: rightPane.scrollLeft, y: rightPane.scrollTop };

  rightContent.style.width = totalDays * px + "px";
  rightHeader.innerHTML = "";
  gridLayer.innerHTML = "";
  gridLayer.style.height = gridHeight + "px";
  barsLayer.innerHTML = "";

  const x = (d) => daysBetween(state.rangeStart, d) * px;

  const monthRow = state.view === "month";
  let cursor = state.rangeStart;
  while (cursor < state.rangeEnd) {
    const next = monthRow
      ? new Date(Date.UTC(cursor.getUTCFullYear() + 1, 0, 1))
      : addMonths(cursor, 1);
    const cell = document.createElement("div");
    cell.className = "h-month";
    cell.style.left = x(cursor) + "px";
    cell.style.width = x(next) - x(cursor) + "px";
    cell.textContent = monthRow
      ? String(cursor.getUTCFullYear())
      : `${MONTHS[cursor.getUTCMonth()]} ${cursor.getUTCFullYear()}`;
    rightHeader.append(cell);
    cursor = next;
  }

  cursor = state.rangeStart;
  while (cursor < state.rangeEnd) {
    let next;
    let label = "";
    let topLabel = "";
    if (state.view === "day") {
      next = new Date(cursor.getTime() + DAY);
      label = String(cursor.getUTCDate());
      topLabel = WEEK_LETTERS[dayOfWeek(cursor)];
    } else if (state.view === "week") {
      next = new Date(cursor.getTime() + 7 * DAY);
      label = String(cursor.getUTCDate());
      topLabel = MONTHS_SHORT[cursor.getUTCMonth()];
    } else {
      next = addMonths(cursor, 1);
      label = MONTHS_SHORT[cursor.getUTCMonth()];
    }
    const cell = document.createElement("div");
    cell.className = "h-cell";
    if (state.view === "day" && isWeekend(cursor)) cell.classList.add("weekend");
    if (state.view === "day" && fmt(cursor) === fmt(today())) cell.classList.add("today");
    cell.style.left = x(cursor) + "px";
    cell.style.width = x(next) - x(cursor) + "px";
    if (label) {
      const num = document.createElement("span");
      num.className = "dnum";
      num.textContent = label;
      cell.append(num);
    }
    if (topLabel) {
      const w = document.createElement("span");
      w.textContent = topLabel;
      cell.append(w);
    }
    rightHeader.append(cell);
    cursor = next;
  }

  cursor = state.rangeStart;
  while (cursor < state.rangeEnd) {
    let next;
    if (state.view === "day") next = new Date(cursor.getTime() + DAY);
    else if (state.view === "week") next = new Date(cursor.getTime() + 7 * DAY);
    else next = addMonths(cursor, 1);
    const cell = document.createElement("div");
    cell.className = "g-cell";
    if (state.view === "day" && isWeekend(cursor)) cell.classList.add("weekend");
    if (state.view === "day" && cursor.getUTCDate() === 1) cell.classList.add("month-bound");
    if (state.view === "week" &&
        cursor.getUTCMonth() !== new Date(cursor.getTime() + 3 * DAY).getUTCMonth()) {
      cell.classList.add("month-bound");
    }
    cell.style.left = x(cursor) + "px";
    cell.style.width = x(next) - x(cursor) + "px";
    gridLayer.append(cell);
    cursor = next;
  }

  const line = document.createElement("div");
  line.className = "today-line";
  line.style.left = x(today()) + px / 2 + "px";
  line.style.height = gridHeight + "px";
  gridLayer.append(line);

  leftRows.innerHTML = "";
  const blocks = [];
  visible.forEach((t, i) => {
    const meta = rowMeta(visible, i);
    const row = document.createElement("div");
    row.className = "bar-row";
    const bar = document.createElement("div");
    bar.className = "bar" + (meta.group ? " group" : meta.child ? " child" : "");
    bar.style.left = x(pd(t.start)) + 1 + "px";
    bar.style.width = (daysBetween(pd(t.start), pd(t.end)) + 1) * px - 2 + "px";
    bar.style.background = meta.child ? "var(--bar-child)" : "var(--bar)";
    bar.title = `${t.name}: ${short(pd(t.start))} — ${short(pd(t.end))}`;
    if ((daysBetween(pd(t.start), pd(t.end)) + 1) * px > 60) {
      const name = document.createElement("span");
      name.className = "b-name";
      name.textContent = t.name;
      const dates = document.createElement("span");
      dates.className = "b-dates";
      dates.textContent = `${short(pd(t.start))} – ${short(pd(t.end))}`;
      bar.append(name, dates);
    }
    attachDrag(bar, t);
    row.append(bar);
    barsLayer.append(row);

    if (meta.firstChild) blocks.push({ parentId: t.parentId, first: i });
    if (meta.lastChild) blocks[blocks.length - 1].last = i;

    leftRows.append(buildTaskRow(t, meta));
  });

  for (const b of blocks) {
    const group = state.tasks.find((t) => t.id === b.parentId);
    if (!group) continue;
    const width = (daysBetween(pd(group.start), pd(group.end)) + 1) * px - 2;
    for (const top of [b.first * ROW_H, (b.last + 1) * ROW_H]) {
      const blockLine = document.createElement("div");
      blockLine.className = "block-line";
      blockLine.style.left = x(pd(group.start)) + 1 + "px";
      blockLine.style.width = Math.max(width, 8) + "px";
      blockLine.style.top = top + "px";
      barsLayer.append(blockLine);
    }
  }

  if (!state.tasks.length) {
    const hint = document.createElement("div");
    hint.className = "empty-hint";
    hint.textContent = tr("emptyTasks");
    barsLayer.append(hint);
  }

  applyListWidth();

  if (state.firstLoad) {
    state.firstLoad = false;
    scrollToFocus(today());
    rightPane.scrollTop = 0;
  } else if (focusDate) {
    scrollToFocus(focusDate);
  } else {
    rightPane.scrollLeft = keepScroll.x;
    rightPane.scrollTop = keepScroll.y;
  }
  updateRangeLabel();
}

function gripOf(t) {
  const grip = document.createElement("button");
  grip.className = "t-grip";
  grip.textContent = "⠿";
  grip.title = tr("dragReorder");
  grip.addEventListener("pointerdown", (e) => startRowDrag(e, grip, t));
  return grip;
}

function unitIdsOf(t) {
  const ids = [t.id];
  for (const x of state.tasks) {
    if (x.parentId === t.id) ids.push(x.id);
  }
  return ids;
}

function startRowDrag(e, grip, dragged) {
  e.preventDefault();
  const parentKey = dragged.parentId ?? null;
  const unit = unitIdsOf(dragged);
  const restLevel = visibleRows().filter(
    (t) => !unit.includes(t.id) && (t.parentId ?? null) === parentKey,
  );
  if (!restLevel.length) return;

  const rowsNow = visibleRows();
  const draggedAt = rowsNow.findIndex((t) => t.id === dragged.id);
  const levelPos = restLevel.map((t) => rowsNow.findIndex((r) => r.id === t.id));
  const clipTop = $("#left-clip").getBoundingClientRect().top;

  const marker = document.createElement("div");
  marker.className = "row-drop";
  $("#left-rows").append(marker);
  let natural = levelPos.findIndex((p) => p > draggedAt);
  if (natural < 0) natural = restLevel.length;
  let target = natural;

  const paint = () => {
    marker.style.top = (target < restLevel.length
      ? levelPos[target]
      : levelPos[restLevel.length - 1] + 1) * ROW_H + "px";
  };
  paint();

  const onMove = (ev) => {
    const at = (ev.clientY - clipTop + rightPane.scrollTop) / ROW_H;
    let n = 0;
    for (const p of levelPos) {
      if (p < at) n++;
    }
    target = n;
    paint();
  };

  const onUp = async () => {
    grip.removeEventListener("pointermove", onMove);
    grip.removeEventListener("pointerup", onUp);
    grip.removeEventListener("pointercancel", onUp);
    marker.remove();
    if (target === natural) return;
    const anchor = restLevel[target];
    const moved = state.tasks.filter((t) => unit.includes(t.id));
    const rest = state.tasks.filter((t) => !unit.includes(t.id));
    const at = anchor ? rest.findIndex((t) => t.id === anchor.id) : rest.length;
    rest.splice(at, 0, ...moved);
    state.tasks = rest;
    render();
    await api(`/api/projects/${state.projectId}/tasks/reorder`, {
      method: "PUT",
      body: JSON.stringify({ taskIds: state.tasks.map((t) => t.id) }),
    });
  };

  grip.addEventListener("pointermove", onMove);
  grip.addEventListener("pointerup", onUp);
  grip.addEventListener("pointercancel", onUp);
  grip.setPointerCapture(e.pointerId);
  grip.closest(".task-row").classList.add("dragging");
}

function caretOf(t, meta) {
  const caret = document.createElement("button");
  caret.className = "t-caret";
  if (!meta.group) {
    caret.hidden = true;
  } else {
    const collapsed = state.collapsed.includes(t.id);
    caret.textContent = collapsed ? "▸" : "▾";
    caret.title = collapsed ? tr("expandSubtasks") : tr("collapseSubtasks");
    caret.addEventListener("click", () => toggleCollapsed(t.id));
  }
  return caret;
}

function buildTaskRow(t, meta) {
  const row = document.createElement("div");
  row.className = "task-row";
  if (meta.child) row.classList.add("child");
  if (meta.group) row.classList.add("group");
  if (meta.firstChild) row.classList.add("child-first");
  if (meta.lastChild) row.classList.add("child-last");

  const name = document.createElement("input");
  name.className = "t-name";
  name.value = t.name;
  name.addEventListener("change", async () => {
    const v = name.value.trim();
    if (!v) {
      name.value = t.name;
      return;
    }
    const saved = await api(`/api/tasks/${t.id}`, {
      method: "PUT",
      body: JSON.stringify({ name: v }),
    });
    if (saved) {
      t.name = saved.name;
      render();
    }
  });

  const dates = document.createElement("div");
  dates.className = "task-dates";
  const start = document.createElement("input");
  start.type = "date";
  start.value = t.start;
  const end = document.createElement("input");
  end.type = "date";
  end.value = t.end;

  const commit = async () => {
    if (start.value > end.value) {
      toast(tr("endBeforeStart"));
      start.value = t.start;
      end.value = t.end;
      return;
    }
    const saved = await api(`/api/tasks/${t.id}`, {
      method: "PUT",
      body: JSON.stringify({ start: start.value, end: end.value }),
    });
    if (saved) {
      t.start = saved.start;
      t.end = saved.end;
      render();
    }
  };
  start.addEventListener("change", commit);
  end.addEventListener("change", commit);

  const del = document.createElement("button");
  del.className = "t-del";
  del.title = tr("deleteTask");
  del.textContent = "✕";
  del.addEventListener("click", () => removeTask(t));

  const menu = document.createElement("button");
  menu.className = "t-menu";
  menu.title = tr("taskActions");
  menu.textContent = "⋯";
  menu.addEventListener("click", () => openTaskMenu(menu, t));

  dates.append(
    start,
    Object.assign(document.createElement("span"), { className: "dash", textContent: "—" }),
    end,
    del,
    menu,
  );
  const col = document.createElement("div");
  col.className = "t-col";
  col.append(name, dates);
  row.append(gripOf(t), caretOf(t, meta), col);
  return row;
}

let menuOwner = null;
let menuAnchor = null;

function closeTaskMenu() {
  const menu = $("#task-menu");
  menu.hidden = true;
  menu.innerHTML = "";
  menuOwner = null;
  menuAnchor = null;
}

function placeTaskMenu() {
  if (!menuAnchor) return;
  const menu = $("#task-menu");
  const box = menuAnchor.getBoundingClientRect();
  menu.style.left = Math.max(8, Math.min(box.right - 200, innerWidth - 208)) + "px";
  menu.style.top = box.bottom + 4 + "px";
  menu.hidden = false;
}

function menuItem(label, run) {
  const item = document.createElement("button");
  item.textContent = label;
  item.addEventListener("click", async () => {
    const anchor = menuAnchor;
    closeTaskMenu();
    await run(anchor);
  });
  $("#task-menu").append(item);
}

function openTaskMenu(anchor, t) {
  const was = menuOwner === t.id;
  closeTaskMenu();
  if (was) return;
  menuOwner = t.id;
  menuAnchor = anchor;
  if (t.parentId == null) menuItem(tr("addSubtask"), () => addSubtask(t));
  if (t.parentId != null) menuItem(tr("ungroup"), () => setParent(t, null));
  if (t.parentId != null || !isGroup(t)) menuItem(tr("toGroup"), (anchor) => showGroupPicker(t, anchor));
  if (state.projects.length > 1) menuItem(tr("toProject"), (anchor) => showProjectPicker(t, anchor));
  menuItem(tr("delete"), () => removeTask(t));
  placeTaskMenu();
}

function showProjectPicker(t, anchor) {
  closeTaskMenu();
  menuOwner = t.id;
  menuAnchor = anchor;
  menuItem(tr("menuBack"), () => openTaskMenu(anchor, t));
  for (const p of state.projects) {
    if (p.id === state.projectId) continue;
    menuItem(tr("projectTo").replace("%s", p.name), () => moveTaskToProject(t, p));
  }
  placeTaskMenu();
}

function showGroupPicker(t, anchor) {
  closeTaskMenu();
  menuOwner = t.id;
  menuAnchor = anchor;
  menuItem(tr("menuBack"), () => openTaskMenu(anchor, t));
  for (const g of state.tasks) {
    if (g.parentId != null || g.id === t.id) continue;
    menuItem(tr("groupTo").replace("%s", g.name), () => setParent(t, g.id));
  }
  placeTaskMenu();
}

async function addSubtask(group) {
  const created = await api(`/api/projects/${state.projectId}/tasks`, {
    method: "POST",
    body: JSON.stringify({
      name: tr("subtaskName"),
      start: group.start,
      end: group.end,
      parentId: group.id,
    }),
  });
  if (!created) return;
  if (state.collapsed.includes(group.id)) toggleCollapsed(group.id);
  await loadTasks();
  render();
}

async function setParent(t, parentId) {
  const saved = await api(`/api/tasks/${t.id}/parent`, {
    method: "PUT",
    body: JSON.stringify({ parentId }),
  });
  if (!saved) {
    toast(tr("groupChangeFailed"));
    return;
  }
  await loadTasks();
  render();
}

async function moveTaskToProject(t, project) {
  let message;
  if (t.parentId != null) {
    message = tr("moveTaskConfirm").replace("%s", t.name).replace("%s", project.name) + tr("moveSubtaskNote");
  } else if (isGroup(t)) {
    message = tr("moveGroupConfirm").replace("%s", t.name).replace("%s", project.name);
  } else {
    message = tr("moveTaskConfirm").replace("%s", t.name).replace("%s", project.name);
  }
  if (!await openDialog({ message, okText: tr("moveOk") })) return;
  const saved = await api(`/api/tasks/${t.id}/project`, {
    method: "PUT",
    body: JSON.stringify({ projectId: project.id }),
  });
  if (!saved) {
    toast(tr("projectChangeFailed"));
    return;
  }
  await loadProjects();
  await loadTasks();
  render();
}

async function removeTask(t) {
  const extra = isGroup(t) ? tr("groupRemains") : "";
  if (!await confirmDialog(tr("deleteTaskConfirm").replace("%s", t.name) + extra)) return;
  await api(`/api/tasks/${t.id}`, { method: "DELETE" });
  await loadTasks();
  renderProjects();
  render();
}

document.addEventListener("pointerdown", (e) => {
  if (menuOwner && !e.target.closest("#task-menu") && !e.target.closest(".t-menu")) {
    closeTaskMenu();
  }
});
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && dialog.hidden) closeTaskMenu();
});

function attachDrag(bar, t) {
  bar.addEventListener("pointerdown", (e) => {
    const rect = bar.getBoundingClientRect();
    const mode =
      e.clientX - rect.left < 8 ? "l" :
      rect.right - e.clientX < 8 ? "r" : "m";
    bar.setPointerCapture(e.pointerId);
    const px = VIEWS[state.view].px;
    const startX = e.clientX;
    const s0 = pd(t.start);
    const e0 = pd(t.end);
    let s = s0;
    let en = e0;

    const onMove = (ev) => {
      const dd = Math.round((ev.clientX - startX) / px);
      if (mode === "m") {
        s = new Date(s0.getTime() + dd * DAY);
        en = new Date(e0.getTime() + dd * DAY);
        if (s < state.rangeStart) {
          const shift = daysBetween(state.rangeStart, s) * DAY;
          s = new Date(s.getTime() - shift);
          en = new Date(en.getTime() - shift);
        }
        if (en >= state.rangeEnd) {
          const shift = daysBetween(en, state.rangeEnd) * DAY + DAY;
          s = new Date(s.getTime() + shift);
          en = new Date(en.getTime() + shift);
        }
      } else if (mode === "l") {
        s = new Date(Math.min(s0.getTime() + dd * DAY, e0.getTime()));
        if (s < state.rangeStart) s = state.rangeStart;
      } else {
        en = new Date(Math.max(e0.getTime() + dd * DAY, s0.getTime()));
        if (en >= state.rangeEnd) en = new Date(state.rangeEnd.getTime() - DAY);
      }
      bar.style.left = daysBetween(state.rangeStart, s) * px + 1 + "px";
      bar.style.width = (daysBetween(s, en) + 1) * px - 2 + "px";
    };

    const onUp = async () => {
      bar.removeEventListener("pointermove", onMove);
      bar.removeEventListener("pointerup", onUp);
      bar.removeEventListener("pointercancel", onUp);
      if (fmt(s) === t.start && fmt(en) === t.end) return;
      const saved = await api(`/api/tasks/${t.id}`, {
        method: "PUT",
        body: JSON.stringify({ start: fmt(s), end: fmt(en) }),
      });
      if (saved) {
        t.start = saved.start;
        t.end = saved.end;
      }
      render();
    };

    bar.addEventListener("pointermove", onMove);
    bar.addEventListener("pointerup", onUp);
    bar.addEventListener("pointercancel", onUp);
    e.preventDefault();
  });
}

const LIST_MIN_W = 340;
const CHART_MIN_W = 420;

let listWidth = localStorage.getItem(LIST_W_KEY) || "auto";

const textWidth = (() => {
  const ctx = document.createElement("canvas").getContext("2d");
  return (text, font) => {
    ctx.font = font;
    return ctx.measureText(text).width;
  };
})();

const cssPx = (cs, prop) => parseFloat(cs[prop]) || 0;

function autoListWidth() {
  const rows = [...leftRows.querySelectorAll(".task-row")];
  if (!rows.length) return LIST_MIN_W;

  const grip = rows[0].querySelector(".t-grip");
  const caret = rows[0].querySelector(".t-caret");
  const name = rows[0].querySelector(".t-name");
  const dates = rows[0].querySelector(".task-dates");
  const nameCs = getComputedStyle(name);
  const font = `${nameCs.fontWeight} ${nameCs.fontSize} ${nameCs.fontFamily}`;
  const gripW = cssPx(getComputedStyle(grip), "width");
  const caretW = cssPx(getComputedStyle(caret), "width");
  const nameBox = cssPx(nameCs, "paddingLeft") + cssPx(nameCs, "paddingRight") +
    cssPx(nameCs, "borderLeftWidth") + cssPx(nameCs, "borderRightWidth");
  const datesW = [...dates.children].reduce((w, el) => w + el.offsetWidth, 0) +
    cssPx(getComputedStyle(dates), "gap") * (dates.children.length - 1);

  let need = LIST_MIN_W;
  for (const row of rows) {
    const rowCs = getComputedStyle(row);
    let w = cssPx(rowCs, "paddingLeft") + cssPx(rowCs, "paddingRight") + gripW +
      cssPx(rowCs, "gap");
    if (!row.querySelector(".t-caret").hidden) w += caretW + cssPx(rowCs, "gap");
    const nameW = textWidth(row.querySelector(".t-name").value, font) + nameBox;
    need = Math.max(need, w + Math.max(nameW, datesW));
  }
  return Math.round(need);
}

const maxListWidth = () => Math.max(LIST_MIN_W, innerWidth - splitter.offsetWidth - CHART_MIN_W);

function appliedListWidth() {
  const want = listWidth === "auto" ? autoListWidth() : Number(listWidth);
  return Math.min(maxListWidth(), Math.max(LIST_MIN_W, Math.round(want)));
}

function applyListWidth() {
  document.documentElement.style.setProperty("--left-w", appliedListWidth() + "px");
}

splitter.addEventListener("pointerdown", (e) => {
  const startW = appliedListWidth();
  const startX = e.clientX;
  splitter.setPointerCapture(e.pointerId);
  splitter.classList.add("dragging");
  document.body.classList.add("resizing");

  const onMove = (ev) => {
    listWidth = String(startW + (ev.clientX - startX));
    applyListWidth();
    updateRangeLabel();
  };
  const onUp = () => {
    splitter.removeEventListener("pointermove", onMove);
    splitter.removeEventListener("pointerup", onUp);
    splitter.removeEventListener("pointercancel", onUp);
    splitter.classList.remove("dragging");
    document.body.classList.remove("resizing");
    localStorage.setItem(LIST_W_KEY, listWidth);
  };
  splitter.addEventListener("pointermove", onMove);
  splitter.addEventListener("pointerup", onUp);
  splitter.addEventListener("pointercancel", onUp);
  e.preventDefault();
});

splitter.addEventListener("dblclick", () => {
  listWidth = "auto";
  localStorage.setItem(LIST_W_KEY, listWidth);
  applyListWidth();
  updateRangeLabel();
  toast(tr("listWidthReset"));
});

addEventListener("resize", () => {
  applyListWidth();
  updateRangeLabel();
});

function updateRangeLabel() {
  const px = VIEWS[state.view].px;
  const d1 = new Date(state.rangeStart.getTime() + Math.floor(rightPane.scrollLeft / px) * DAY);
  const d2 = new Date(state.rangeStart.getTime() +
    Math.floor((rightPane.scrollLeft + rightPane.clientWidth) / px) * DAY);
  const l1 = `${MONTHS_SHORT[d1.getUTCMonth()]} ${d1.getUTCDate()}`;
  const l2 = `${MONTHS_SHORT[d2.getUTCMonth()]} ${d2.getUTCDate()} ${d2.getUTCFullYear()}`;
  $("#range-label").textContent = `${l1} — ${l2}`;
}

function dateAtFocus() {
  const px = VIEWS[state.view].px;
  return new Date(state.rangeStart.getTime() +
    Math.round((rightPane.scrollLeft + rightPane.clientWidth / 3) / px) * DAY);
}

function scrollToFocus(date, smooth = false) {
  const px = VIEWS[state.view].px;
  const left = Math.max(0, daysBetween(state.rangeStart, date) * px - rightPane.clientWidth / 3);
  if (smooth) rightPane.scrollTo({ left, behavior: "smooth" });
  else rightPane.scrollLeft = left;
}

function pan(dir) {
  const at = dateAtFocus();
  const target = state.view === "day"
    ? new Date(at.getTime() + dir * DAY)
    : state.view === "week"
      ? weekStart(new Date(at.getTime() + dir * 7 * DAY))
      : addMonths(monthStart(at), dir);
  scrollToFocus(target, true);
}

$("#prev").addEventListener("click", () => pan(-1));
$("#next").addEventListener("click", () => pan(1));
$("#today").addEventListener("click", () => scrollToFocus(today(), true));

document.querySelectorAll("#views button").forEach((b) => {
  b.classList.toggle("active", b.dataset.view === state.view);
  b.addEventListener("click", () => {
    if (b.dataset.view === state.view) return;
    const focus = dateAtFocus();
    state.view = b.dataset.view;
    localStorage.setItem(VIEW_KEY, state.view);
    document.querySelectorAll("#views button").forEach((x) => x.classList.toggle("active", x === b));
    render(focus);
  });
});

rightPane.addEventListener("scroll", () => {
  $("#left-rows").style.transform = `translateY(${-rightPane.scrollTop}px)`;
  updateRangeLabel();
});

document.addEventListener("keydown", (e) => {
  if (e.target.tagName === "INPUT" || !dialog.hidden) return;
  if (e.key === "ArrowLeft") pan(-1);
  if (e.key === "ArrowRight") pan(1);
});

$("#project-select").addEventListener("change", () => {
  const id = Number($("#project-select").value);
  if (!id) {
    renderProjects();
    return;
  }
  selectProject(id);
});
$("#project-add").addEventListener("click", addProject);
$("#project-rename").addEventListener("click", renameProject);
$("#project-delete").addEventListener("click", deleteProject);

$("#add-task").addEventListener("click", async () => {
  if (!state.projectId) {
    toast(tr("createProjectFirst"));
    return;
  }
  let start = today();
  const roots = state.tasks.filter((t) => t.parentId == null);
  const last = roots[roots.length - 1];
  if (last && pd(last.end) >= today()) {
    start = new Date(pd(last.end).getTime() + DAY);
  }
  const created = await api(`/api/projects/${state.projectId}/tasks`, {
    method: "POST",
    body: JSON.stringify({
      name: tr("newTaskName"),
      start: fmt(start),
      end: fmt(new Date(start.getTime() + 6 * DAY)),
    }),
  });
  if (!created) return;
  await loadTasks();
  render(pd(created.start));
});

(async () => {
  await loadProjects();
  await loadTasks();
  render();
})();
