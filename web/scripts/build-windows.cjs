"use strict";

const { execFile } = require("node:child_process");
const fs = require("node:fs");
const Module = require("node:module");
const path = require("node:path");
const util = require("node:util");

const execFileAsync = util.promisify(execFile);
const originalLoad = Module._load;
Module._load = function patchedLoad(request, parent, isMain) {
  if (request === "extract-zip") {
    return async function extractZip(zipPath, options) {
      await execFileAsync("unzip", ["-q", zipPath, "-d", options.dir], { maxBuffer: 64 * 1024 * 1024 });
    };
  }
  return originalLoad.call(this, request, parent, isMain);
};

const packager = require("@electron/packager");

async function main() {
  const root = path.resolve(__dirname, "..");
  const dataFile = path.join(root, "data", "gantt-box.db");
  if (!fs.existsSync(dataFile)) {
    console.error(`Database not found at ${dataFile}. Run "npm run start:server" once to create it.`);
    process.exit(2);
  }

  const outputPaths = await packager({
    dir: root,
    out: path.join(root, "dist"),
    name: "gantt-box",
    executableName: "gantt-box",
    appVersion: require(path.join(root, "package.json")).version,
    platform: "win32",
    arch: "x64",
    icon: path.join(root, "assets", "icon.ico"),
    overwrite: true,
    prune: true,
    asar: false,
    win32metadata: {
      ProductName: "Gantt Box",
      FileDescription: "Gantt Box",
    },
    ignore: [
      /^\/dist(?:\/|$)/,
      /^\/data(?:\/|$)/,
      /^\/node_modules(?:\/|$)/,
    ],
  });

  const appDir = outputPaths[0];
  if (!appDir) {
    console.error("Packager did not return an output directory");
    process.exit(1);
  }

  fs.mkdirSync(path.join(appDir, "data"), { recursive: true });
  fs.copyFileSync(dataFile, path.join(appDir, "data", "gantt-box.db"));
  console.log(appDir);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
