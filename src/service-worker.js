// Kayıtların tek sahibi. Paneller yalnızca aşağıdaki işlemleri isteyebilir.
importScripts("sites.js", "model.js", "vault.js");

const { COLORS, clean, lower, chatKey, cleanTags, cleanFolder, cleanChat, vault } = SK;
const store = chrome.storage.local;
const CONSENT = 1; // Neyin saklandığı değişirse artır: bilgilendirme yeniden gösterilir.

// Site sekmelerinde çalışan kod depoya doğrudan erişemesin.
const ready = store.setAccessLevel({ accessLevel: "TRUSTED_CONTEXTS" });

let state = null; // { folders: Map, chats: Map }

async function load() {
  if (state) return state;
  await ready;
  const all = await store.get(null);
  const saved = all.vault ? await vault.open(all.vault) : { folders: [], chats: [] };
  const next = {
    folders: new Map(saved.folders.map((f) => [f.id, f])),
    chats: new Map(saved.chats.map((c) => [chatKey(c), c])),
  };
  await migrate(all, next);
  state = next;
  return state;
}

// 0.1.x sürümleri kayıtları şifresiz ve tek tek saklıyordu. Eski kayıtlar ancak
// şifreli kopya geri okunup doğrulandıktan sonra silinir.
async function migrate(all, next) {
  const oldKeys = Object.keys(all).filter((key) => /^(folder|chat):/.test(key));
  if (oldKeys.length) {
    merge(next, {
      folders: oldKeys.filter((k) => k.startsWith("folder:")).map((k) => all[k]),
      chats: oldKeys.filter((k) => k.startsWith("chat:")).map((k) => all[k]),
    });
    await persist(next);
    const check = await vault.open((await store.get("vault")).vault);
    if (check.folders.length !== next.folders.size || check.chats.length !== next.chats.size) {
      throw new Error("Eski kayıtlar taşınamadı.");
    }
    await store.remove(oldKeys);
  }
  if ("ui:open" in all) {
    await store.set({ ui: { ...all.ui, open: all["ui:open"] === true } });
    await store.remove("ui:open");
  }
}

async function persist(next) {
  const value = { folders: [...next.folders.values()], chats: [...next.chats.values()] };
  await store.set({ vault: await vault.seal(value) });
}

// Gelen kayıtları denetleyip ekler; eklenen sohbet sayısını döndürür.
function merge(target, { folders, chats }) {
  for (const f of folders.map(cleanFolder)) if (f) target.folders.set(f.id, f);
  let count = 0;
  for (const raw of chats) {
    const chat = cleanChat(raw, (id) => target.folders.has(id));
    if (!chat) continue;
    target.chats.set(chatKey(chat), chat);
    count++;
  }
  return count;
}

// Her işlem verinin kopyası üzerinde çalışır; kopya kaydedilince geçerli olur.
const mutations = {
  saveChat(next, { chat, patch }) {
    const key = chatKey(chat);
    const old = next.chats.get(key);
    const merged = cleanChat(
      { folderId: old?.folderId, tags: old?.tags, ...patch, site: chat.site, id: chat.id, title: chat.title || old?.title },
      (id) => next.folders.has(id),
    );
    if (merged) next.chats.set(key, merged);
    else next.chats.delete(key);
  },
  refreshTitles(next, { chats }) {
    let changed = false;
    for (const { site, id, title } of chats) {
      const old = next.chats.get(chatKey({ site, id }));
      if (!old || !clean(title) || old.title === clean(title)) continue;
      next.chats.set(chatKey(old), { ...old, title: clean(title) });
      changed = true;
    }
    return { unchanged: !changed };
  },
  createFolder(next, { name }) {
    const list = [...next.folders.values()];
    const existing = list.find((f) => lower(f.name) === lower(clean(name)));
    if (existing) return existing.id;
    const count = (color) => list.filter((f) => f.color === color).length;
    const color = COLORS.reduce((best, c) => (count(c) < count(best) ? c : best));
    const folder = cleanFolder({ id: crypto.randomUUID(), name, color, createdAt: Date.now() });
    if (!folder) throw new Error("Klasör adı boş olamaz.");
    next.folders.set(folder.id, folder);
    return folder.id;
  },
  updateFolder(next, { id, patch }) {
    const old = next.folders.get(id);
    const folder = old && cleanFolder({ ...old, ...patch, id });
    if (folder) next.folders.set(id, folder);
  },
  // Geri alınabilsin diye silinen klasörü ve sohbetlerin eski halini döndürür.
  deleteFolder(next, { id }) {
    const folder = next.folders.get(id);
    if (!folder) return null;
    const affected = [...next.chats.values()].filter((c) => c.folderId === id);
    next.folders.delete(id);
    for (const chat of affected) {
      if (chat.tags.length) next.chats.set(chatKey(chat), { ...chat, folderId: null });
      else next.chats.delete(chatKey(chat));
    }
    return { folders: [folder], chats: affected };
  },
  put(next, data) {
    if (!Array.isArray(data?.folders) || !Array.isArray(data?.chats)) throw new Error("Kayıt biçimi tanınmadı.");
    return merge(next, data);
  },
};

const getUi = async () => (await store.get("ui")).ui || {};

const actions = {
  hello: async () => {
    await ready;
    await store.get("ui:open").then(async (old) => {
      if ("ui:open" in old) await load().catch(() => {});
    });
    const ui = await getUi();
    const command = (await chrome.commands.getAll()).find((c) => c.name === "_execute_action");
    return {
      open: ui.open === true,
      accepted: ui.consent === CONSENT,
      tabHidden: ui.tabHidden === true,
      shortcut: command?.shortcut || "",
    };
  },
  setOpen: async ({ open }) => store.set({ ui: { ...(await getUi()), open: open === true } }),
  setTabHidden: async ({ hidden }) => {
    await store.set({ ui: { ...(await getUi()), tabHidden: hidden === true } });
    notify();
  },
  accept: async () => store.set({ ui: { ...(await getUi()), consent: CONSENT } }),
  read: async () => {
    const { folders, chats } = await load();
    return { folders: [...folders.values()], chats: [...chats.values()] };
  },
  wipe: async () => {
    const { tabHidden = false } = await getUi();
    await store.clear();
    await vault.forgetKey();
    state = null;
    await store.set({ ui: { open: true, tabHidden } });
    notify();
  },
  openPrivacy: () => chrome.tabs.create({ url: chrome.runtime.getURL("gizlilik.html") }),
};

async function mutate(op, args) {
  if ((await getUi()).consent !== CONSENT) throw new Error("Önce bilgilendirmeyi onayla.");
  const now = await load();
  const next = { folders: new Map(now.folders), chats: new Map(now.chats) };
  const result = mutations[op](next, args);
  if (result?.unchanged) return null;
  await persist(next);
  state = next;
  notify();
  return result ?? null;
}

// Açık panellere yalnızca "değişti" haberi gider; içeriği isteyen panel kendisi okur.
async function notify() {
  for (const tab of await chrome.tabs.query({})) {
    chrome.tabs.sendMessage(tab.id, { type: "changed" }).catch(() => {});
  }
}

// İşlemler sırayla yürür; iki sekme aynı anda yazınca birbirini ezmez.
let queue = Promise.resolve();
chrome.runtime.onMessage.addListener((message, sender, reply) => {
  if (sender.id !== chrome.runtime.id) return;
  const { op, args = {} } = message || {};
  const run = Object.hasOwn(actions, op) ? () => actions[op](args) : Object.hasOwn(mutations, op) ? () => mutate(op, args) : null;
  if (!run) return;
  const job = queue.then(run);
  queue = job.catch(() => {});
  job.then((value) => reply({ value: value ?? null }), (error) => reply({ error: error.message || "Bilinmeyen hata" }));
  return true;
});

chrome.action.onClicked.addListener(async (tab) => {
  try {
    await chrome.tabs.sendMessage(tab.id, { type: "toggle-panel" });
    await chrome.action.setBadgeText({ tabId: tab.id, text: "" });
  } catch {
    // Bu sekmede panel yok: desteklenmeyen bir site ya da kurulumdan önce açılmış bir sekme.
    await chrome.action.setBadgeText({ tabId: tab.id, text: "!" });
    await chrome.action.setTitle({
      tabId: tab.id,
      title: "Panel ChatGPT ve Claude sekmelerinde açılır. Böyle bir sekmedeysen sayfayı yenile.",
    });
  }
});
