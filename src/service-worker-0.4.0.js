// Kayıtların tek sahibi. Paneller yalnızca aşağıdaki işlemleri isteyebilir.
// Dosya adı her sürümde değişmeli: ad aynı kalırsa Chrome eski kodu çalıştırmaya devam edebiliyor.
const VERSION = "0.4.0";
importScripts("sites.js", "model.js", "vault.js");

const { COLORS, clean, lower, chatKey, cleanTags, cleanFolder, cleanChat, fixParents, vault } = SK;
const store = chrome.storage.local;
const CONSENT = 2; // Neyin saklandığı değişirse artır: bilgilendirme yeniden gösterilir.
const HISTORY_LIMIT = 10;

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

const plain = ({ folders, chats }) => ({ folders: [...folders.values()], chats: [...chats.values()] });

async function persist(next) {
  await store.set({ vault: await vault.seal(plain(next)) });
}

// ---- Eski kopyalar ----
// Kayıtların önceki halleri de şifreli durur: günün ilk değişikliğinden, klasör
// silmeden, yedek yüklemeden ve eski bir kopyaya dönmeden önce birer tane alınır.
const getHistory = async () => (await store.get("history")).history || [];
const day = (time) => new Date(time).toDateString();

// Yer kalmayınca önce aynı güne ait fazla kopyalar gider; böylece bir günde yapılan
// çok sayıda silme, önceki günlerin kopyalarını yok etmez.
function trimHistory(history) {
  const list = [...history];
  while (list.length > HISTORY_LIMIT) {
    const extra = list.findLastIndex((copy, i) => i > 0 && day(copy.at) === day(list[i - 1].at));
    list.splice(extra > 0 ? extra : -1, 1);
  }
  return list;
}

async function keepCopy(current, always) {
  if (!current.folders.size && !current.chats.size) return null;
  const history = await getHistory();
  if (!always && history.length && day(history[0].at) === day(Date.now())) return null;
  const at = Math.max(Date.now(), (history[0]?.at ?? 0) + 1);
  const copy = { at, folders: current.folders.size, chats: current.chats.size, vault: await vault.seal(plain(current)) };
  await store.set({ history: trimHistory([copy, ...history]) });
  return at;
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
  fixParents(target.folders);
  return count;
}

// Yedekteki bir klasörün adı ve yeri buradaki bir klasörle aynıysa ikincisi açılmaz,
// sohbetleri var olana eklenir.
function matchFolders(target, { folders, chats }) {
  const ids = new Map(); // yedekteki kimlik -> buradaki kimlik
  const place = (f) => `${f.parentId ?? ""}/${lower(f.name)}`;
  const known = new Map([...target.folders.values()].map((f) => [place(f), f.id]));
  const incoming = folders.map(cleanFolder).filter(Boolean);
  const kept = [];
  for (const f of [...incoming.filter((x) => !x.parentId), ...incoming.filter((x) => x.parentId)]) {
    const folder = { ...f, parentId: ids.get(f.parentId) ?? f.parentId };
    const existing = target.folders.has(f.id) ? f.id : known.get(place(folder)) ?? f.id;
    ids.set(f.id, existing);
    if (existing === f.id) kept.push(folder);
  }
  return { folders: kept, chats: chats.map((c) => (c && ids.has(c.folderId) ? { ...c, folderId: ids.get(c.folderId) } : c)) };
}

// Her işlem verinin kopyası üzerinde çalışır; kopya kaydedilince geçerli olur.
const mutations = {
  saveChat(next, { chat, patch }) {
    const key = chatKey(chat);
    const old = next.chats.get(key);
    const merged = cleanChat(
      { folderId: old?.folderId, tags: old?.tags, pinned: old?.pinned, ...patch, site: chat.site, id: chat.id, title: chat.title || old?.title },
      (id) => next.folders.has(id),
    );
    if (merged) next.chats.set(key, merged);
    else next.chats.delete(key);
  },
  // Toplu işlem: hepsi birlikte kaydedilir ya da hiçbiri kaydedilmez.
  saveMany(next, { items }) {
    for (const item of items) mutations.saveChat(next, item);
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
  createFolder(next, { name, parentId = null }) {
    const list = [...next.folders.values()];
    const parent = next.folders.get(parentId);
    if (parentId && (!parent || parent.parentId)) throw new Error("Alt klasör buraya eklenemiyor.");
    const existing = list.find((f) => (f.parentId ?? null) === parentId && lower(f.name) === lower(clean(name)));
    if (existing) return existing.id;
    const count = (color) => list.filter((f) => f.color === color).length;
    const color = COLORS.reduce((best, c) => (count(c) < count(best) ? c : best));
    const folder = cleanFolder({ id: crypto.randomUUID(), name, color, parentId, createdAt: Date.now() });
    if (!folder) throw new Error("Klasör adı boş olamaz.");
    next.folders.set(folder.id, folder);
    return folder.id;
  },
  updateFolder(next, { id, patch }) {
    const old = next.folders.get(id);
    const folder = old && cleanFolder({ ...old, ...patch, id });
    if (!folder) return;
    const hasChildren = [...next.folders.values()].some((f) => f.parentId === id);
    if (folder.parentId && hasChildren) throw new Error("Alt klasörleri olan bir klasör başka klasöre taşınamaz.");
    next.folders.set(id, folder);
    fixParents(next.folders);
  },
  // Alt klasörler silinmez, en üste çıkar. Geri alınabilsin diye silinen klasörü,
  // alt klasörlerin ve sohbetlerin eski halini döndürür.
  deleteFolder(next, { id }) {
    const folder = next.folders.get(id);
    if (!folder) return null;
    const affected = [...next.chats.values()].filter((c) => c.folderId === id);
    const children = [...next.folders.values()].filter((f) => f.parentId === id);
    next.folders.delete(id);
    fixParents(next.folders);
    for (const chat of affected) {
      if (chat.tags.length || chat.pinned) next.chats.set(chatKey(chat), { ...chat, folderId: null });
      else next.chats.delete(chatKey(chat));
    }
    return { folders: [folder, ...children], chats: affected };
  },
  put(next, data) {
    if (!Array.isArray(data?.folders) || !Array.isArray(data?.chats)) throw new Error("Kayıt biçimi tanınmadı.");
    return merge(next, data.backup === true ? matchFolders(next, data) : data);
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
      version: VERSION,
      open: ui.open === true,
      accepted: ui.consent === CONSENT,
      returning: ui.consent > 0 && ui.consent < CONSENT,
      collapsed: ui.collapsed || [],
      tabHidden: ui.tabHidden === true,
      shortcut: command?.shortcut || "",
    };
  },
  setOpen: async ({ open }) => store.set({ ui: { ...(await getUi()), open: open === true } }),
  setTabHidden: async ({ hidden }) => {
    await store.set({ ui: { ...(await getUi()), tabHidden: hidden === true } });
    notify();
  },
  setCollapsed: async ({ ids }) => {
    const { folders } = await load();
    await store.set({ ui: { ...(await getUi()), collapsed: ids.filter((id) => id === "pinned" || folders.has(id)) } });
  },
  accept: async () => store.set({ ui: { ...(await getUi()), consent: CONSENT } }),
  read: async () => {
    return plain(await load());
  },
  history: async () => (await getHistory()).map(({ at, folders, chats }) => ({ at, folders, chats })),
  // Asıl kayıt açılamıyorsa da çalışır. Şimdiki halin kopyasının zamanını döndürür.
  restore: async ({ at }) => {
    const copy = (await getHistory()).find((c) => c.at === at);
    if (!copy) throw new Error("Bu kopya artık yok.");
    const next = { folders: new Map(), chats: new Map() };
    merge(next, await vault.open(copy.vault));
    const current = await load().catch(() => null);
    const undo = current && await keepCopy(current, true);
    await persist(next);
    state = next;
    notify();
    return { undo };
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
  await keepCopy(now, op === "deleteFolder" || (op === "put" && args.backup === true));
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
