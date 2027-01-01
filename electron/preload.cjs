const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("electronAPI", {
  closeWindow: () => ipcRenderer.send("window-close"),
  getLayout: () => ipcRenderer.invoke("honeycomb-layout"),
  onLayout: (callback) => ipcRenderer.on("honeycomb-layout", (_event, layout) => callback(layout)),
  onFormation: (callback) => ipcRenderer.on("honeycomb-formation", (_event, formation) => callback(formation)),
  drawn: () => ipcRenderer.send("honeycomb-drawn"),
  minimizeWindow: () => ipcRenderer.send("window-minimize"),
  openToolbox: () => ipcRenderer.send("open-toolbox"),
  splitModule: (module) => ipcRenderer.send("split-module", module),
  joinModule: (module) => ipcRenderer.send("join-module", module),
  separateWindow: () => ipcRenderer.send("separate-window"),
  closeModule: (module) => ipcRenderer.send("close-module", module),
  updateModuleContent: (module, content) => ipcRenderer.send("module-content-change", module, content),
  toggleMaximize: () => ipcRenderer.send("toggle-maximize"),
  // The module is the one grabbed, in a window that hosts several.
  startDrag: (edges, module) => ipcRenderer.send("drag-start", edges, module),
  moveDrag: () => ipcRenderer.send("drag-move"),
  endDrag: () => ipcRenderer.send("drag-end"),
});
