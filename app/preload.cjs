const { contextBridge, ipcRenderer } = require("electron");
contextBridge.exposeInMainWorld("desk", {
  request: async (method, arg) => {
    const reply = await ipcRenderer.invoke("request", method, arg);
    if (reply.error) throw Error(reply.error);
    return reply.value;
  },
  subscribe: (fn) => ipcRenderer.on("event", (_, data) => fn(data)),
});
