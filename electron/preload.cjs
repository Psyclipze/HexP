const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("electronAPI", {
  closeWindow: () => ipcRenderer.send("window-close"),
  getLayout: () => ipcRenderer.invoke("honeycomb-layout"),
  onLayout: (callback) => ipcRenderer.on("honeycomb-layout", (_event, layout) => callback(layout)),
  onFormation: (callback) => ipcRenderer.on("honeycomb-formation", (_event, formation) => callback(formation)),
  drawn: () => ipcRenderer.send("honeycomb-drawn"),
  minimizeWindow: () => ipcRenderer.send("window-minimize"),
  openToolbox: () => ipcRenderer.send("open-toolbox"),
  separateWindow: () => ipcRenderer.send("separate-window"),
  toggleMaximize: () => ipcRenderer.send("toggle-maximize"),
  startDrag: (edges) => ipcRenderer.send("drag-start", edges),
  moveDrag: () => ipcRenderer.send("drag-move"),
  endDrag: () => ipcRenderer.send("drag-end"),
});
