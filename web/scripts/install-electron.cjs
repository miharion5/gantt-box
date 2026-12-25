"use strict";

const { execFile } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { promisify } = require("node:util");
const { downloadArtifact } = require("@electron/get");

const execFileAsync = promisify(execFile);
const electronDir = path.join(__dirname, "..", "node_modules", "electron");
const distDir = path.join(electronDir, "dist");
const pathTxt = path.join(electronDir, "path.txt");
const { version } = require(path.join(electronDir, "package.json"));
const executable = process.platform === "win32" ? "electron.exe" : "electron";

function installed() {
  try {
    return (
      fs.readFileSync(path.join(distDir, "version"), "utf-8").trim() === version &&
      fs.readFileSync(pathTxt, "utf-8").trim() === executable &&
      fs.existsSync(path.join(distDir, executable))
    );
  } catch {
    return false;
  }
}

async function main() {
  if (installed()) return;

  const zipPath = await downloadArtifact({
    version,
    artifactName: "electron",
    platform: process.platform,
    arch: process.arch,
    cacheRoot: path.join(os.homedir(), ".cache", "electron"),
  });

  fs.rmSync(distDir, { recursive: true, force: true });
  fs.mkdirSync(distDir, { recursive: true });
  await execFileAsync("unzip", ["-q", zipPath, "-d", distDir], { maxBuffer: 64 * 1024 * 1024 });
  fs.writeFileSync(pathTxt, executable);
  console.log(`Electron ${version} installed`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
