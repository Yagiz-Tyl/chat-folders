// The only owner of the data. Panels can only ask for the operations below.
// The file name must change with every version: if it stays the same, Chrome can keep running the old code.
// Errors carry message keys from i18n.js; the panel shows them in its own language.
const VERSION = "0.5.0";
importScripts("i18n.js", "sites.js", "model.js", "vault.js");

const { COLORS, clean, lower, chatKey, cleanTags, cleanFolder, cleanChat, fixParents, vault } = SK;
const store = chrome.storage.local;
const CONSENT = 2; // Raise this if what is stored changes: the notice is then shown again.
const HISTORY_LIMIT = 10;

// Code running in site tabs must not reach the storage directly.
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

// Versions 0.1.x stored records unencrypted, one by one. The old records are deleted
// only after the encrypted copy has been read back and checked.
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
      throw new Error("error.migration");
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

// ---- Earlier copies ----
// Earlier versions of the data are kept too, encrypted: one before the first change of the
// day, before deleting a folder, before loading a backup and before going back to a copy.
const getHistory = async () => (await store.get("history")).history || [];
const day = (time) => new Date(time).toDateString();

// When there is no room left, extra copies from the same day go first. That way many
// deletions in one day don't wipe out the copies of earlier days.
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

// Checks and adds the given records. Returns how many chats were added.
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

// If a folder in the backup has the same name and place as one here, no second folder is
// made; its chats go into the existing one.
function matchFolders(target, { folders, chats }) {
  const ids = new Map(); // id in the backup -> id here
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

// Each operation works on a copy of the data, which takes effect once it is saved.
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
  // All of them are saved together, or none.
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
    if (parentId && (!parent || parent.parentId)) throw new Error("error.subfolder");
    const existing = list.find((f) => (f.parentId ?? null) === parentId && lower(f.name) === lower(clean(name)));
    if (existing) return existing.id;
    const count = (color) => list.filter((f) => f.color === color).length;
    const color = COLORS.reduce((best, c) => (count(c) < count(best) ? c : best));
    const folder = cleanFolder({ id: crypto.randomUUID(), name, color, parentId, createdAt: Date.now() });
    if (!folder) throw new Error("error.folderName");
    next.folders.set(folder.id, folder);
    return folder.id;
  },
  updateFolder(next, { id, patch }) {
    const old = next.folders.get(id);
    const folder = old && cleanFolder({ ...old, ...patch, id });
    if (!folder) return;
    const hasChildren = [...next.folders.values()].some((f) => f.parentId === id);
    if (folder.parentId && hasChildren) throw new Error("error.hasSubfolders");
    next.folders.set(id, folder);
    fixParents(next.folders);
  },
  // Subfolders are not deleted; they move to the top. Returns the deleted folder and the
  // old state of its subfolders and chats, so that it can be undone.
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
    if (!Array.isArray(data?.folders) || !Array.isArray(data?.chats)) throw new Error("error.format");
    return merge(next, data.backup === true ? matchFolders(next, data) : data);
  },
};

const getUi = async () => (await store.get("ui")).ui || {};
const setUi = async (patch) => store.set({ ui: { ...(await getUi()), ...patch } });

// The panel starts in the browser's language. People who used a version before 0.5.0,
// which was only in Turkish, keep Turkish until they choose otherwise.
async function language() {
  const { lang, consent } = await getUi();
  if (Object.hasOwn(SK.MESSAGES, lang ?? "")) return lang;
  const known = consent > 0 || Object.keys(await store.get(null)).some((key) => /^(vault$|ui:open$|folder:|chat:)/.test(key));
  if (!known) return chrome.i18n.getUILanguage().toLowerCase().startsWith("tr") ? "tr" : "en";
  await setUi({ lang: "tr" });
  return "tr";
}

const text = async (key) => {
  SK.setLang(await language());
  return SK.t(key);
};

const actions = {
  hello: async () => {
    await ready;
    const lang = await language();
    await store.get("ui:open").then(async (old) => {
      if ("ui:open" in old) await load().catch(() => {});
    });
    const ui = await getUi();
    const command = (await chrome.commands.getAll()).find((c) => c.name === "_execute_action");
    return {
      version: VERSION,
      lang,
      open: ui.open === true,
      accepted: ui.consent === CONSENT,
      returning: ui.consent > 0 && ui.consent < CONSENT,
      collapsed: ui.collapsed || [],
      tabHidden: ui.tabHidden === true,
      shortcut: command?.shortcut || "",
    };
  },
  setOpen: ({ open }) => setUi({ open: open === true }),
  setLang: async ({ lang }) => {
    if (!Object.hasOwn(SK.MESSAGES, lang)) return;
    await setUi({ lang });
    notify();
  },
  setTabHidden: async ({ hidden }) => {
    await setUi({ tabHidden: hidden === true });
    notify();
  },
  setCollapsed: async ({ ids }) => {
    const { folders } = await load();
    await setUi({ collapsed: ids.filter((id) => id === "pinned" || folders.has(id)) });
  },
  accept: async () => setUi({ lang: await language(), consent: CONSENT }),
  read: async () => {
    return plain(await load());
  },
  history: async () => (await getHistory()).map(({ at, folders, chats }) => ({ at, folders, chats })),
  // Works even if the main record cannot be opened. Returns the time of the copy made of the current state.
  restore: async ({ at }) => {
    const copy = (await getHistory()).find((c) => c.at === at);
    if (!copy) throw new Error("error.copyGone");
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
    const lang = await language();
    const { tabHidden = false } = await getUi();
    await store.clear();
    await vault.forgetKey();
    state = null;
    await store.set({ ui: { open: true, tabHidden, lang } });
    notify();
  },
  openPrivacy: async () => chrome.tabs.create({ url: chrome.runtime.getURL(await text("privacyPage")) }),
};

async function mutate(op, args) {
  if ((await getUi()).consent !== CONSENT) throw new Error("error.consent");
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

// Open panels are only told that something changed; a panel that wants the content reads it itself.
async function notify() {
  for (const tab of await chrome.tabs.query({})) {
    chrome.tabs.sendMessage(tab.id, { type: "changed" }).catch(() => {});
  }
}

// Operations run one after another, so two tabs writing at once don't overwrite each other.
let queue = Promise.resolve();
chrome.runtime.onMessage.addListener((message, sender, reply) => {
  if (sender.id !== chrome.runtime.id) return;
  const { op, args = {} } = message || {};
  const run = Object.hasOwn(actions, op) ? () => actions[op](args) : Object.hasOwn(mutations, op) ? () => mutate(op, args) : null;
  if (!run) return;
  const job = queue.then(run);
  queue = job.catch(() => {});
  job.then((value) => reply({ value: value ?? null }), (error) => reply({ error: error.message || "error.unknown" }));
  return true;
});

chrome.action.onClicked.addListener(async (tab) => {
  try {
    await chrome.tabs.sendMessage(tab.id, { type: "toggle-panel" });
    await chrome.action.setBadgeText({ tabId: tab.id, text: "" });
  } catch {
    // No panel in this tab: an unsupported site, or a tab opened before the extension was installed.
    await chrome.action.setBadgeText({ tabId: tab.id, text: "!" });
    await chrome.action.setTitle({ tabId: tab.id, title: await text("openElsewhere") });
  }
});
