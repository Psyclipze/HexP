import { app, BrowserWindow, ipcMain } from "electron";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { applyHoneycomb } from "./honeycomb-window.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

function createMainWindow() {
  const window = new BrowserWindow({
    frame: false,
    transparent: true,
    backgroundColor: "#00000000",
    hasShadow: false,
    resizable: false,
    maximizable: false,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, "preload.cjs"),
      nodeIntegration: false,
      contextIsolation: true,
    },
  });
  applyHoneycomb(window, "main");
  window.once("ready-to-show", () => window.show());
  window.loadFile(path.join(__dirname, "../ui/index.html")).catch((error) => {
    console.error("Could not load main window:", error);
    if (!window.isDestroyed()) window.close();
  });
}

ipcMain.on("window-close", (event) => BrowserWindow.fromWebContents(event.sender)?.close());
ipcMain.on("window-minimize", (event) => BrowserWindow.fromWebContents(event.sender)?.minimize());

app.whenReady().then(createMainWindow);

app.on("window-all-closed", () => app.quit());
