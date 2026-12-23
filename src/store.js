// Panelin arka planla konuşması. Kayıtların kendisi service-worker-<sürüm>.js içinde yönetilir.
(() => {
  const folders = new Map();
  const chats = new Map();

  async function call(op, args) {
    const answer = await chrome.runtime.sendMessage({ op, args });
    if (!answer) throw new Error("Eklenti yarım güncellendi. chrome://extensions sayfasında yeniden yükle.");
    if (answer.error) throw new Error(answer.error);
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
      throw new Error("Dosya okunamadı: geçerli bir JSON değil.");
    }
    if (data?.format !== "sohbet-klasorleri" || !Array.isArray(data.folders) || !Array.isArray(data.chats)) {
      throw new Error("Bu dosya bir Sohbet Klasörleri yedeği değil.");
    }
    return { folders: data.folders, chats: data.chats };
  }

  const backup = () => JSON.stringify(
    { format: "sohbet-klasorleri", version: 2, folders: [...folders.values()], chats: [...chats.values()] }, null, 2,
  );

  Object.assign(SK, { folders, chats, call, reload, backup, parseBackup });
})();
