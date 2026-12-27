// How the panel talks to the background. The data itself is managed in service-worker-<version>.js.
(() => {
  const folders = new Map();
  const chats = new Map();

  async function call(op, args) {
    const answer = await chrome.runtime.sendMessage({ op, args });
    if (!answer) throw new Error(SK.t("error.halfUpdated"));
    if (answer.error) throw new Error(SK.errorText(answer.error));
    return answer.value;
  }

  async function reload() {
    const data = await call("read");
    folders.clear();
    chats.clear();
    for (const f of data.folders) folders.set(f.id, f);
    for (const c of data.chats) chats.set(SK.chatKey(c), c);
  }

  function parseBackup(text) {
    let data;
    try {
      data = JSON.parse(text);
    } catch {
      throw new Error(SK.t("error.notJson"));
    }
    if (data?.format !== "sohbet-klasorleri" || !Array.isArray(data.folders) || !Array.isArray(data.chats)) {
      throw new Error(SK.t("error.notBackup"));
    }
    return { folders: data.folders, chats: data.chats };
  }

  const backup = () => JSON.stringify(
    { format: "sohbet-klasorleri", version: 2, folders: [...folders.values()], chats: [...chats.values()] },
  );

  Object.assign(SK, { folders, chats, call, reload, backup, parseBackup });
})();
