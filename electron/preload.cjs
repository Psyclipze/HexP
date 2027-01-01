const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("electronAPI", {
  getLayout: () => ipcRenderer.invoke("honeycomb-layout"),
  onLayout: (callback) => ipcRenderer.on("honeycomb-layout", (_event, layout) => callback(layout)),
  drawn: () => ipcRenderer.send("honeycomb-drawn"),
  minimizeWindow: () => ipcRenderer.send("window-minimize"),
  openToolbox: () => ipcRenderer.send("open-toolbox"),
  splitModule: (module) => ipcRenderer.send("split-module", module),
  joinModule: (module) => ipcRenderer.send("join-module", module),
  closeModule: (module) => ipcRenderer.send("close-module", module),
  updateModuleContent: (module, content) => ipcRenderer.send("module-content-change", module, content),
  toggleMaximize: () => ipcRenderer.send("toggle-maximize"),
  // The module is the one grabbed.
  startDrag: (edges, module) => ipcRenderer.send("drag-start", edges, module),
  moveDrag: () => ipcRenderer.send("drag-move"),
  endDrag: () => ipcRenderer.send("drag-end"),
});
