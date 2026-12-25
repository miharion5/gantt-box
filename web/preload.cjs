"use strict";

const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("schedulerApp", {
  request: (request) => ipcRenderer.invoke("scheduler:request", {
    method: request.method || "GET",
    path: request.path,
    body: request.body,
  }),
});
