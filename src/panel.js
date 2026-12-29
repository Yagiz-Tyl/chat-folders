(async () => {
  const { SITES, COLORS, folders, chats, chatKey, lower, plainText, clean, parseChatUrl, call, t } = SK;
  const site = SK.siteForHost(location.host);
  if (!site || window.top !== window) return;

  const PAGE = 50; // how many chats of a list are drawn at first
  const MAX_BACKUP_BYTES = 5 * 1024 * 1024;
  const ICONS = {
    folder: "M1.5 4.2c0-.8.6-1.4 1.4-1.4h3.3c.4 0 .7.2 1 .4l1 1.1h4.9c.8 0 1.4.6 1.4 1.4v6.1c0 .8-.6 1.4-1.4 1.4H2.9c-.8 0-1.4-.6-1.4-1.4z",
    close: "M4 4l8 8M12 4l-8 8",
    chevron: "M6 3l5 5-5 5",
    more: "M3.5 8h.01M8 8h.01M12.5 8h.01",
    check: "M3 8.5l3.2 3.2L13 4.8",
    plus: "M8 3v10M3 8h10",
    pin: "M5.5 2h5M6.3 2v4.2L4 9h8L9.7 6.2V2M8 9v5",
  };

  // ---- State ----
  const seen = new Map(); // chats fetched with the button (in memory only)
  const collapsed = new Set(); // folder ids and "pinned"; kept across page reloads
  const showAll = new Set(); // long lists that were opened to the end
  const picked = new Map(); // chats selected for a bulk action
  let selecting = false;
  let copies = null; // earlier copies (read when settings open)
  let index = null; // word index for folder suggestions
  let hints = new Map(); // title -> suggested folder; emptied when the index is rebuilt
  const declined = new Set(); // suggestions the user unchecked
  const activeTags = new Set();
  let ui = { open: false, accepted: false, tabHidden: false, shortcut: "" };
  let view = "folders"; // "folders" | "loose"
  let sheet = null; // { kind: "chat", chat } | { kind: "bulk" } | { kind: "suggest" } | { kind: "folder", id, confirm } | { kind: "menu", confirm }
  let returnFocus = null;
  let adding = false;
  let query = "";
  let words = []; // the words of the query, ready to compare
  let problem = "";
  let current = null;
  let toastTimer;

  // ---- DOM helpers ----
  // A closed shadow tree: the site's scripts cannot read the titles in the panel.
  const host = document.createElement("div");
  host.id = "sohbet-klasorleri";
  const shadow = host.attachShadow({ mode: "closed" });
  const styles = new CSSStyleSheet();
  styles.replaceSync(SK.css);
  shadow.adoptedStyleSheets = [styles];

  function h(tag, props, ...children) {
    const el = document.createElement(tag);
    for (const [name, value] of Object.entries(props || {})) {
      if (value === undefined || value === null || value === false) continue;
      if (name.startsWith("on")) el.addEventListener(name.slice(2), value);
      else if (name === "value") el.value = value;
      else el.setAttribute(name, value === true ? "" : value);
    }
    el.append(...children.flat().filter((c) => c !== null && c !== undefined && c !== false));
    return el;
  }

  function icon(name, props = {}) {
    const NS = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(NS, "svg");
    svg.setAttribute("viewBox", "0 0 16 16");
    svg.setAttribute("aria-hidden", "true");
    svg.setAttribute("class", props.class || name);
    if (props.color) svg.style.color = props.color;
    if (name === "more") svg.style.strokeWidth = "2.6";
    const path = document.createElementNS(NS, "path");
    path.setAttribute("d", ICONS[name]);
    svg.append(path);
    return svg;
  }

  const folderIcon = (folder) => icon("folder", { color: folder.color });
  const iconButton = (name, label, onclick, focusKey) =>
    h("button", { type: "button", class: "icon", title: label, "aria-label": label, "data-focus": focusKey, onclick }, icon(name));
  const button = (label, onclick, kind = "", focusKey) =>
    h("button", { type: "button", class: `btn ${kind}`, onclick, "data-focus": focusKey }, label);

  function textForm({ placeholder, action, focusKey, submit, value = "" }) {
    const input = h("input", { class: "field", placeholder, "aria-label": placeholder, "data-focus": focusKey, value });
    return h("form", {
      class: "form",
      onsubmit: (event) => {
        event.preventDefault();
        const text = clean(input.value);
        if (!text) return input.focus();
        input.value = "";
        submit(text);
      },
    }, input, h("button", { class: "btn" }, action));
  }

  // What is typed or dragged in the panel must not reach the site, so these events are
  // caught and stopped before the site sees them. They don't reach the panel's own
  // elements either, so the ones we need are handled here.
  const PRIVATE_EVENTS = [
    "keydown", "keypress", "keyup", "beforeinput", "input", "compositionstart", "compositionupdate",
    "compositionend", "copy", "cut", "paste", "dragstart", "drag", "dragend", "dragenter", "dragover", "dragleave", "drop",
  ];
  for (const type of PRIVATE_EVENTS) {
    window.addEventListener(type, (event) => {
      if (event.target !== host) return;
      event.stopImmediatePropagation();
      if (type === "keydown") onKey(event);
      else if (type === "input" && shadow.activeElement === search) onSearch();
      else if (type === "input" && shadow.activeElement?.dataset.focus === "sheet-folder") filterFolders();
      else if (type === "dragover" || type === "dragleave" || type === "drop") onDrag(event);
    }, true);
  }

  function onKey(event) {
    if (event.key === "Escape") {
      if (sheet) closeSheet();
      else if (selecting) stopSelecting();
      else if (adding) { adding = false; render(); focus("new-folder-button"); }
      else if (query || activeTags.size) clearSearch();
      else setOpen(false);
    } else if (event.key === "Tab" && sheet) {
      // While a sheet is open, focus stays inside it.
      const items = [...sheetBox.querySelectorAll("button, input, select, a")];
      const edge = event.shiftKey ? items[0] : items.at(-1);
      if (shadow.activeElement === edge || !sheetBox.contains(shadow.activeElement)) {
        event.preventDefault();
        (event.shiftKey ? items.at(-1) : items[0]).focus();
      }
    } else if ((event.key === "ArrowLeft" || event.key === "ArrowRight") && shadow.activeElement?.role === "tab") {
      event.preventDefault();
      showView(view === "folders" ? "loose" : "folders");
      focus(`view:${view}`);
    }
  }

  // ---- Actions ----
  async function sync() {
    try {
      if (ui.version !== chrome.runtime.getManifest().version) {
        throw new Error(t("error.halfUpdated"));
      }
      await SK.reload();
      index = null;
      problem = "";
    } catch (error) {
      problem = error.message;
    }
    render();
  }

  // Runs an operation and reads the data again. Returns the result, or undefined on failure.
  async function run(op, args) {
    try {
      const value = await call(op, args);
      await sync();
      return value;
    } catch (error) {
      toast(error.message);
    }
  }

  const name = (chat) => chat.title || chats.get(chatKey(chat))?.title || t("untitled");
  const short = (text) => (text.length > 40 ? `${text.slice(0, 39)}…` : text);

  async function place(chat, folderId) {
    const before = chats.get(chatKey(chat));
    if (await run("saveChat", { chat, patch: { folderId } }) === undefined) return;
    const undo = () => run("saveChat", { chat, patch: { folderId: before?.folderId ?? null, tags: before?.tags ?? [] } });
    const folder = folders.get(folderId);
    toast(folder ? t("placed", short(name(chat)), pathName(folder)) : t("unplaced", short(name(chat))), t("undo"), undo);
  }

  // For a thread whose name cannot be read from the page.
  async function rename(chat, title) {
    chat.title = title;
    seen.set(chatKey(chat), { ...seen.get(chatKey(chat)), site: chat.site, id: chat.id, title });
    if (chats.has(chatKey(chat))) await run("saveChat", { chat, patch: {} });
    else render();
  }

  // Applies the same change to every selected chat. Can be undone with one press.
  async function changePicked(patchFor, message) {
    const items = [...picked.values()].map((chat) => ({ chat, patch: patchFor(chats.get(chatKey(chat))) }));
    if (await saveMany(items, message)) stopSelecting();
  }

  async function saveMany(items, message) {
    const undo = items.map(({ chat }) => {
      const { folderId = null, tags = [] } = chats.get(chatKey(chat)) ?? {};
      return { chat, patch: { folderId, tags } };
    });
    closeSheet();
    if (await run("saveMany", { items }) === undefined) return false;
    toast(message, t("undo"), () => run("saveMany", { items: undo }));
    return true;
  }

  const placePicked = (folderId) => changePicked(() => ({ folderId }),
    folderId ? t("manyPlaced", picked.size, pathName(folders.get(folderId))) : t("manyUnplaced", picked.size));

  function startSelecting(chosen = []) {
    selecting = true;
    picked.clear();
    for (const chat of chosen) picked.set(chatKey(chat), chat);
    render();
  }

  function stopSelecting() {
    selecting = false;
    picked.clear();
    render();
    focus("select");
  }

  // onCreated, if given, is called with the new folder's id (e.g. to put the chat in it).
  async function createFolder(text, onCreated, parentId = null) {
    const id = await run("createFolder", { name: text, parentId });
    if (!id) return;
    if (onCreated) {
      closeSheet();
      await onCreated(id);
    } else {
      adding = false;
      render();
      focus("new-folder-button");
    }
  }

  async function deleteFolder(folder) {
    closeSheet();
    const removed = await run("deleteFolder", { id: folder.id });
    if (removed) toast(t("folderDeleted", folder.name, removed.folders.length > 1), t("undo"), () => run("put", removed));
  }

  // ---- Sheets ----
  function openSheet(next) {
    returnFocus = shadow.activeElement?.dataset?.focus ?? null;
    sheet = next;
    toastBox.hidden = true;
    render();
    sheetBox.querySelector("[data-first]")?.focus();
  }

  function closeSheet() {
    sheet = null;
    render();
    if (returnFocus) focus(returnFocus);
  }

  const sheetHead = (title) => h("div", { class: "sheet-head" },
    h("h2", { id: "sheet-title" }, title), iconButton("close", t("close"), closeSheet));

  // The list for choosing a folder. A suggested folder comes first, and typing in the
  // field below narrows the list down.
  function folderPicker({ chosenId, suggestedId, onPick }) {
    const suggested = folders.get(suggestedId);
    const list = folderTree();
    const option = (f, first, hint) => {
      const chosen = chosenId === f.id;
      return h("button", {
        type: "button", class: `option ${f.parentId && !hint ? "sub" : ""}`, "data-name": plainText(pathName(f)), "aria-pressed": String(chosen), "data-first": first,
        onclick: () => { if (chosen) closeSheet(); else onPick(f.id); },
      }, folderIcon(f), h("span", { class: "cut" }, hint ? pathName(f) : f.name), hint && h("span", { class: "hint" }, hint), chosen && icon("check"));
    };
    return h("div", null,
      h("h3", null, list.length ? t("whichFolder") : t("firstFolder")),
      list.length > 0 && h("div", { class: "options" },
        suggested && option(suggested, true, t("suggested")),
        list.filter((f) => f !== suggested).map((f, i) => option(f, !suggested && i === 0))),
      textForm({
        placeholder: list.length ? t("findOrCreate") : t("folderName"), action: t("createAndAdd"), focusKey: "sheet-folder",
        // A name that belongs to one existing folder, even a subfolder, means that folder.
        submit: (text) => {
          const same = list.filter((f) => lower(f.name) === lower(text));
          if (same.length !== 1) createFolder(text, onPick);
          else if (same[0].id === chosenId) closeSheet();
          else onPick(same[0].id);
        },
      }));
  }

  function filterFolders() {
    const field = sheetBox.querySelector('[data-focus="sheet-folder"]');
    if (!field) return;
    const wanted = searchWords(field.value);
    for (const el of sheetBox.querySelectorAll(".options .option")) el.hidden = !wanted.every((word) => el.dataset.name.includes(word));
  }

  function bulkSheet() {
    const saved = [...picked.keys()].map((key) => chats.get(key));
    return [
      sheetHead(t("bulkTitle", picked.size)),
      folderPicker({ onPick: placePicked }),
      h("div", null,
        h("h3", null, t("tagAll")),
        textForm({
          placeholder: t("typeTag"), action: t("add"), focusKey: "sheet-tag",
          submit: (text) => changePicked((old) => ({ tags: [...(old?.tags ?? []), ...text.split(",")] }), t("manyTagged", picked.size)),
        })),
      saved.some((c) => c?.folderId) && button(t("removeFromFolder"), () => placePicked(null)),
    ];
  }

  // Shows the suggestions folder by folder. No chat moves until the user confirms.
  function suggestSheet() {
    const groups = Map.groupBy(suggestions(), (s) => s.folderId);
    const chosen = [...groups.values()].flat().filter((s) => !declined.has(chatKey(s.chat)));
    let room = PAGE * 2; // so that a very long list doesn't freeze the panel
    const shown = folderTree().filter((f) => groups.has(f.id)).map((f) => [f, groups.get(f.id).slice(0, Math.max(0, room)), room -= groups.get(f.id).length]);
    const visible = shown.flatMap(([, list]) => list);
    const ready = chosen.filter((s) => visible.includes(s));
    return [
      sheetHead(t("hintsTitle")),
      h("p", { class: "soft" }, t("hintsText")),
      h("div", { class: "review" }, shown.filter(([, list]) => list.length).map(([folder, list]) => h("section", null,
        h("h3", { class: "place" }, folderIcon(folder), h("span", { class: "cut" }, pathName(folder))),
        list.map(({ chat }, i) => {
          const key = chatKey(chat);
          return h("label", { class: "option", title: name(chat) },
            h("input", {
              type: "checkbox", checked: !declined.has(key), "data-focus": `hint:${key}`, "data-first": i === 0,
              onchange: () => { declined.has(key) ? declined.delete(key) : declined.add(key); render(); },
            }), h("span", { class: "cut" }, name(chat)));
        })))),
      h("button", {
        type: "button", class: "btn main", disabled: !ready.length, "data-focus": "hint-apply",
        onclick: () => saveMany(ready.map(({ chat, folderId }) => ({ chat, patch: { folderId } })), t("manySuggested", ready.length)),
      }, t("hintsApply", ready.length)),
    ];
  }

  function chatSheet({ chat }) {
    const saved = chats.get(chatKey(chat));
    const tags = saved?.tags ?? [];
    const setTags = (next) => run("saveChat", { chat, patch: { tags: next } });
    const unread = current?.unread && chatKey(current) === chatKey(chat);
    return [
      sheetHead(name(chat)),
      unread && h("div", null,
        h("h3", null, t("threadName")),
        h("p", { class: "soft", style: "margin-bottom:8px" }, t("threadNameHint")),
        textForm({ placeholder: t("threadName"), action: t("save"), focusKey: "sheet-name", submit: (text) => rename(chat, text) })),
      folderPicker({
        chosenId: saved?.folderId, suggestedId: saved?.folderId ? null : suggest(chat),
        onPick: (id) => { closeSheet(); return place(chat, id); },
      }),
      h("div", null,
        h("h3", null, t("tags")),
        tags.length > 0 && h("div", { class: "chips", style: "margin-bottom:8px" }, tags.map((tag) =>
          h("button", {
            type: "button", class: "chip", "aria-label": t("removeTag", tag),
            onclick: () => setTags(tags.filter((other) => other !== tag)),
          }, tag, icon("close")))),
        textForm({
          placeholder: t("typeTag"), action: t("add"), focusKey: "sheet-tag",
          submit: (text) => setTags([...tags, ...text.split(",")]),
        }),
      ),
      h("div", { class: "form" },
        button(saved?.pinned ? t("unpin") : t("pin"), () => { closeSheet(); run("saveChat", { chat, patch: { pinned: !saved?.pinned } }); }),
        saved?.folderId && button(t("removeFromFolder"), () => { closeSheet(); place(chat, null); })),
    ];
  }

  function folderSheet({ id, confirm }) {
    const folder = folders.get(id);
    if (!folder) return [sheetHead(t("folderGone"))];
    const hasChildren = childrenOf(id).length > 0;
    const parents = childrenOf(null).filter((f) => f.id !== id);
    const move = h("select", {
      class: "field", "aria-label": t("parentFolder"), "data-focus": "parent",
      onchange: () => run("updateFolder", { id, patch: { parentId: move.value || null } }),
    }, h("option", { value: "" }, t("noParent")), parents.map((f) => h("option", { value: f.id, selected: f.id === folder.parentId }, f.name)));
    return [
      sheetHead(t("folderTitle", folder.name)),
      h("div", null,
        h("h3", null, t("nameLabel")),
        textForm({
          placeholder: t("folderName"), action: t("save"), focusKey: "sheet-rename", value: folder.name,
          submit: (text) => { closeSheet(); run("updateFolder", { id, patch: { name: text } }); },
        })),
      h("div", null,
        h("h3", null, t("colorLabel")),
        h("div", { class: "swatches" }, COLORS.map((color, i) =>
          h("button", {
            type: "button", class: "swatch", "aria-label": t("colorOf", i + 1), "aria-pressed": String(color === folder.color),
            "data-focus": `color:${i}`, onclick: () => run("updateFolder", { id, patch: { color } }),
          }, icon("folder", { color }))))),
      !folder.parentId && h("div", null,
        h("h3", null, t("addSubfolder")),
        textForm({
          placeholder: t("subfolderName"), action: t("add"), focusKey: "sheet-sub",
          submit: (text) => createFolder(text, () => { collapsed.delete(id); saveCollapsed(); render(); }, id),
        })),
      !hasChildren && parents.length > 0 && h("div", null, h("h3", null, t("insideLabel")), move),
      confirm
        ? button(t("deleteFolderConfirm"), () => deleteFolder(folder), "danger", "confirm")
        : button(t("deleteFolder"), () => { sheet.confirm = true; render(); focus("confirm"); }, "danger"),
    ];
  }

  function menuSheet({ confirm }) {
    const language = h("select", {
      class: "field", "aria-label": t("language"), "data-focus": "language", onchange: () => setLanguage(language.value),
    }, h("option", { value: "en", lang: "en", selected: SK.lang() === "en" }, "English"), h("option", { value: "tr", lang: "tr", selected: SK.lang() === "tr" }, "Türkçe"));
    return [
      sheetHead(t("settingsTitle")),
      h("div", null, h("h3", null, t("language")), language),
      h("div", null,
        h("h3", null, t("opening")),
        h("p", { class: "soft", style: "margin-bottom:8px" }, openingHint()),
        ui.tabHidden
          ? button(t("showEdgeButton"), () => setTabHidden(false), "wide", "edge-toggle")
          : button(t("hideEdgeButton"), () => setTabHidden(true), "wide", "edge-toggle")),
      h("div", null,
        h("h3", null, t("backup")),
        h("p", { class: "soft", style: "margin-bottom:8px" }, t("backupHint")),
        h("div", { class: "form" }, button(t("downloadBackup"), download), button(t("loadBackup"), () => file.click()))),
      copies?.length > 0 && h("div", null,
        h("h3", null, t("history")),
        h("p", { class: "soft", style: "margin-bottom:4px" }, t("historyHint")),
        h("div", { class: "copies" }, copies.map((copy) => h("button", {
          type: "button", class: "option", onclick: () => restore(copy.at),
        }, h("span", null, when(copy.at)), h("span", { class: "soft" }, t("copySize", copy.folders, copy.chats)))))),
      h("div", null,
        h("h3", null, t("privacy")),
        h("p", { class: "soft", style: "margin-bottom:8px" }, t("privacyHint")),
        h("div", { class: "form" },
          button(t("privacyPolicy"), () => call("openPrivacy")),
          !confirm && button(t("wipe"), () => { sheet.confirm = true; render(); focus("confirm"); }, "danger")),
        confirm && h("div", { style: "display:grid;gap:8px;margin-top:10px" },
          h("p", null, t("wipeWarning")),
          button(t("wipeConfirm"), wipe, "danger", "confirm"))),
    ];
  }

  // ---- Lists ----
  let compare; // set by applyLanguage
  const byTitle = (a, b) => compare(a.title, b.title);
  const childrenOf = (parentId) => [...folders.values()].filter((f) => (f.parentId ?? null) === parentId).sort((a, b) => compare(a.name, b.name));
  // Each top folder, followed by its subfolders.
  const folderTree = () => childrenOf(null).flatMap((f) => [f, ...childrenOf(f.id)]);
  const pathName = (folder) => (folders.has(folder.parentId) ? `${folders.get(folder.parentId).name} / ${folder.name}` : folder.name);
  const when = (time) => new Date(time).toLocaleString(SK.lang(), { day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" });

  function suggest(chat) {
    if (!index) {
      index = SK.suggestionIndex(folders.values(), chats.values());
      hints = new Map();
    }
    const title = name(chat);
    if (!hints.has(title)) hints.set(title, SK.suggestFolder(index, title));
    return hints.get(title);
  }

  const suggestions = () => (folders.size ? looseChats() : []).map((chat) => ({ chat, folderId: suggest(chat) })).filter((s) => s.folderId);

  function saveCollapsed() {
    call("setCollapsed", { ids: [...collapsed] }).catch(() => {});
  }

  function toggleFold(id) {
    collapsed.has(id) ? collapsed.delete(id) : collapsed.add(id);
    saveCollapsed();
    render();
  }

  // Long lists draw only their first page, so thousands of chats don't freeze the panel.
  function chatList(list, id, options) {
    const rest = showAll.has(id) ? 0 : list.length - PAGE;
    return [
      h("ul", null, (rest > 0 ? list.slice(0, PAGE) : list).map((c) => chatRow(c, options))),
      rest > 0 && h("button", {
        type: "button", class: "link rest", onclick: () => { showAll.add(id); render(); },
      }, t("showRest", rest)),
    ];
  }

  function looseChats() {
    const saved = [...chats.values()].filter((c) => !c.folderId).sort(byTitle);
    return [...[...seen.values()].filter((c) => !chats.has(chatKey(c))), ...saved];
  }

  // The words can be in any order: "homework physics" finds "Physics homework".
  const searchWords = (text) => plainText(text).split(/\s+/).filter(Boolean);

  function matches(chat) {
    const tags = chat.tags ?? [];
    if (activeTags.size && ![...activeTags].every((tag) => tags.some((own) => lower(own) === tag))) return false;
    if (!words.length) return true;
    const folder = folders.has(chat.folderId) ? pathName(folders.get(chat.folderId)) : "";
    const text = plainText(`${chat.title} ${tags.map((tag) => `#${tag}`).join(" ")} ${folder}`);
    return words.every((word) => text.includes(word));
  }

  function chatRow(chat, { showFolder } = {}) {
    const key = chatKey(chat);
    const title = name(chat);
    const folder = folders.get(chat.folderId);
    const other = chat.site !== site;
    const meta = [
      showFolder && folder && h("span", { class: "place" }, folderIcon(folder), h("span", { class: "cut" }, pathName(folder))),
      other && h("span", null, SITES[chat.site].label),
      chat.tags?.length > 0 && h("span", { class: "cut" }, chat.tags.map((tag) => `#${tag}`).join(" ")),
    ].filter(Boolean);
    if (selecting) {
      return h("li", { class: "row" }, h("label", null,
        h("input", {
          type: "checkbox", checked: picked.has(key), "data-focus": `pick:${key}`,
          onchange: () => { picked.has(key) ? picked.delete(key) : picked.set(key, chat); render(); },
        }),
        h("span", { class: "text" }, h("span", { class: "cut", style: "display:block" }, title), meta.length > 0 && h("span", { class: "meta" }, meta))));
    }
    const edit = () => openSheet({ kind: "chat", chat });
    return h("li", { class: "row" },
      h("div", { class: "text" },
        h("a", {
          class: "cut", href: SITES[chat.site].url(chat.id), title, draggable: "true",
          target: other ? "_blank" : null, rel: other ? "noopener noreferrer" : null,
          "aria-current": current && chatKey(current) === key ? "page" : null,
        }, title),
        meta.length > 0 && h("div", { class: "meta" }, meta)),
      folder
        ? iconButton("more", t("editChatOf", title), edit, `row:${key}`)
        : h("button", { type: "button", class: "btn small", "aria-label": t("addToFolderOf", title), "data-focus": `row:${key}`, onclick: edit }, t("addToFolder")),
    );
  }

  function groupHead(id, mark, label, count) {
    return h("button", {
      type: "button", class: "fold", "aria-expanded": String(!collapsed.has(id)), "data-focus": `fold:${id}`, onclick: () => toggleFold(id),
    }, mark, h("span", { class: "cut" }, label), h("span", { class: "count" }, String(count)), icon("chevron"));
  }

  // byFolder: folder id -> its chats, so that the whole list isn't scanned for every folder.
  function folderGroup(folder, byFolder) {
    const list = byFolder.get(folder.id) ?? [];
    const children = folder.parentId ? [] : childrenOf(folder.id);
    const total = children.reduce((sum, f) => sum + (byFolder.get(f.id)?.length ?? 0), list.length);
    return h("section", { class: "group", "data-folder": folder.id },
      h("div", { class: "head" },
        groupHead(folder.id, folderIcon(folder), folder.name, total),
        !selecting && iconButton("more", t("editFolderOf", folder.name), () => openSheet({ kind: "folder", id: folder.id }), `folder:${folder.id}`)),
      !collapsed.has(folder.id) && [
        children.map((f) => folderGroup(f, byFolder)),
        list.length ? chatList(list.sort(byTitle), folder.id) : !children.length && h("p", { class: "none" }, t("emptyFolder")),
      ].flat(),
    );
  }

  function pinnedGroup() {
    const list = [...chats.values()].filter((c) => c.pinned).sort(byTitle);
    if (!list.length) return null;
    return h("section", { class: "group" },
      h("div", { class: "head" }, groupHead("pinned", icon("pin"), t("pinned"), list.length)),
      !collapsed.has("pinned") && chatList(list, "pinned", { showFolder: true }));
  }

  function foldersView() {
    if (!folders.size) {
      return h("div", { class: "guide" },
        h("h2", null, t("firstFolder")),
        h("p", { class: "soft" }, t("firstFolderHint")),
        h("div", { class: "chips" }, t("starters").map((text) =>
          h("button", { type: "button", class: "chip", onclick: () => createFolder(text) }, icon("plus"), text))),
        textForm({ placeholder: t("folderName"), action: t("create"), focusKey: "new-folder", submit: (text) => createFolder(text) }));
    }
    const byFolder = Map.groupBy(chats.values(), (c) => c.folderId);
    return h("div", null,
      pinnedGroup(),
      childrenOf(null).map((f) => folderGroup(f, byFolder)),
      !selecting && h("div", { class: "add" }, adding
        ? textForm({ placeholder: t("folderName"), action: t("create"), focusKey: "new-folder", submit: (text) => createFolder(text) })
        : h("button", {
            type: "button", class: "btn wide", "data-focus": "new-folder-button",
            onclick: () => { adding = true; render(); focus("new-folder"); },
          }, icon("plus"), t("newFolder"))));
  }

  function looseView() {
    const list = looseChats();
    if (!seen.size && !list.length) {
      return h("div", { class: "guide" },
        h("h2", null, t("looseTitle")),
        h("p", { class: "soft" }, t("looseHint")),
        button(t("getChats"), listPage, "main"));
    }
    const hinted = selecting ? 0 : suggestions().length;
    const project = SK.projectOf(site);
    const own = project ? list.filter((c) => seen.get(chatKey(c))?.project === project) : [];
    const unknown = project && SK.projectName(site) && !unlisted.has(project) && ![...seen.values()].some((c) => c.project === project);
    return h("div", null,
      hinted > 0 && button(t("hints", hinted), () => { declined.clear(); openSheet({ kind: "suggest" }); }, "wide hinted", "hints"),
      unknown && !selecting && button(t("getProjectChats"), listPage, "main wide top", "project"),
      own.length > 0 && [
        h("div", { class: "part" }, h("h3", { class: "cut" }, projectNames.get(project) || t("thisProject")),
          !selecting && h("button", { type: "button", class: "link", "data-focus": "select-project", onclick: () => startSelecting(own) }, t("selectAll", own.length))),
        chatList(own, `project:${project}`),
        own.length < list.length && h("div", { class: "part" }, h("h3", null, t("otherChats"))),
      ].flat(),
      list.length
        ? chatList(own.length ? list.filter((c) => !own.includes(c)) : list, "loose")
        : h("p", { class: "guide" }, t("allFiled")),
      !selecting && h("div", { class: "guide" },
        button(seen.size ? t("refreshList") : t("getChats"), listPage, "wide", "list"),
        h("p", { class: "soft" }, t("moreChatsHint"))));
  }

  const results = () => [...looseChats(), ...[...chats.values()].filter((c) => c.folderId).sort(byTitle)].filter(matches);

  function resultsView() {
    const list = results();
    return h("div", { style: "padding-top:10px" }, toolRow(list), list.length
      ? chatList(list, "results", { showFolder: true })
      : h("div", { class: "guide" },
          h("p", { class: "soft" }, t("noResults")),
          !seen.size && h("p", { class: "soft" }, t("looseNotSearched")),
          !seen.size && button(t("getChats"), listPage, "wide", "list")));
  }

  // "Select several" and, while selecting, "Select all".
  function toolRow(list) {
    if (list.length < 2) return null;
    if (!selecting) return h("div", { class: "tools" }, h("button", { type: "button", class: "link", "data-focus": "select", onclick: () => startSelecting() }, t("selectSeveral")));
    const all = list.every((c) => picked.has(chatKey(c)));
    return h("div", { class: "tools" }, h("button", {
      type: "button", class: "link", "data-focus": "select-all",
      onclick: () => {
        for (const chat of list) all ? picked.delete(chatKey(chat)) : picked.set(chatKey(chat), chat);
        render();
      },
    }, all ? t("selectNone") : t("selectAll", list.length)));
  }

  function nowBox() {
    if (!current) return h("p", { class: "now" }, t("noOpenChat"));
    const saved = chats.get(chatKey(current));
    const folder = folders.get(saved?.folderId);
    const edit = () => openSheet({ kind: "chat", chat: current });
    const suggested = !folder && folders.get(suggest(current));
    return h("div", { class: "now" },
      h("div", null, h("div", { class: "soft" }, t("openChat")), h("div", { class: "title" }, name(current))),
      folder
        ? h("div", { class: "line" }, h("span", { class: "place" }, folderIcon(folder), h("span", { class: "cut" }, pathName(folder))),
            button(t("change"), edit, "small", "now"))
        : suggested
          ? h("div", { class: "stack" },
              h("button", { type: "button", class: "btn main", "data-focus": "now-suggested", onclick: () => place(current, suggested.id) },
                h("span", { class: "cut" }, t("addToNamed", pathName(suggested)))),
              button(t("chooseOther"), edit, "", "now"))
        : button(t("addToFolder"), edit, "main", "now"),
      saved?.tags.length > 0 && h("div", { class: "soft" }, saved.tags.map((tag) => `#${tag}`).join(" ")));
  }

  // ---- Frame ----
  // These elements stay in place, so applyLanguage writes their texts.
  const root = h("div", { class: "root" });
  const edgeOpen = h("button", { type: "button", class: "edge-open", onclick: () => setOpen(true) }, icon("folder"));
  const edgeClose = h("button", { type: "button", class: "edge-close", onclick: () => setTabHidden(true) }, icon("close"));
  const edge = h("div", { class: "edge", hidden: true }, edgeOpen, edgeClose);
  const note = h("div", { class: "toast note", role: "status", hidden: true });

  const search = h("input", { class: "field", type: "search", "data-focus": "search" });
  const tagBox = h("div", { class: "chips", role: "group" });
  const searchBox = h("div", { class: "search" }, search, tagBox);
  const nowSlot = h("div", { class: "now-slot" }); // outside the scrolling part, so it is always in view
  const listSlot = h("div");
  const toastBox = h("div", { class: "toast", role: "status", hidden: true });
  const shade = h("div", { class: "shade", hidden: true, onclick: closeSheet });
  const sheetBox = h("div", { class: "sheet", role: "dialog", "aria-modal": "true", "aria-labelledby": "sheet-title", hidden: true });
  const barCount = h("span", { role: "status" });
  const barButton = button("", () => openSheet({ kind: "bulk" }), "main", "bulk");
  const barCancel = button("", () => stopSelecting());
  const bar = h("div", { class: "bar", hidden: true }, barCount, barCancel, barButton);
  const file = h("input", { type: "file", accept: "application/json,.json", hidden: true, onchange: importBackup });
  const main = h("div", null, searchBox, listSlot);
  const intro = h("div", { class: "guide", hidden: true });
  const menuButton = iconButton("more", "", () => openMenu(), "menu");
  const closeButton = iconButton("close", "", () => setOpen(false));
  const heading = h("h1");
  const panel = h("aside", { class: "panel", hidden: true },
    h("header", null, heading, menuButton, closeButton),
    nowSlot,
    h("div", { class: "body" }, intro, main),
    bar, shade, sheetBox, toastBox, file);
  root.append(edge, note, panel);
  shadow.append(root);

  function applyLanguage(lang) {
    SK.setLang(lang);
    root.lang = SK.lang();
    compare = new Intl.Collator(SK.lang(), { numeric: true }).compare;
    const label = (el, text) => { el.title = text; el.setAttribute("aria-label", text); };
    label(edgeOpen, t("openPanel"));
    label(edgeClose, t("hideEdge"));
    label(menuButton, t("settings"));
    label(closeButton, t("closePanel"));
    heading.textContent = t("appName");
    panel.setAttribute("aria-label", t("appName"));
    search.placeholder = t("search");
    search.setAttribute("aria-label", t("search"));
    tagBox.setAttribute("aria-label", t("filterByTag"));
    barButton.textContent = t("addToFolder");
    barCancel.textContent = t("cancel");
    intro.replaceChildren();
  }

  async function setLanguage(lang) {
    applyLanguage(lang);
    render();
    await call("setLang", { lang }).catch(() => {});
  }

  // Store rule: what gets stored is explained in the panel and accepted before anything is saved.
  function renderIntro() {
    const other = SK.lang() === "tr" ? "en" : "tr";
    intro.replaceChildren(
      h("button", { type: "button", class: "link", lang: other, "data-focus": "other-language", onclick: () => { setLanguage(other); focus("other-language"); } }, t("otherLanguage")),
      h("h2", null, ui.returning ? t("newsTitle") : t("introTitle")),
      ui.returning ? h("div", { class: "stack" }, t("news").map((text) => h("p", null, text))) : h("ol", { class: "steps", style: "list-style:none;margin:0;padding:0" }, t("introSteps").map((text, i) => h("li", null, h("b", null, String(i + 1)), text))),
      h("h2", null, t("storedTitle")),
      h("p", null, t("storedText")),
      h("p", null, t("readText")),
      button(t("accept"), async () => { await call("accept"); ui.accepted = true; scan(); await sync(); focus("menu"); }, "main", "accept"),
      button(t("readPrivacy"), () => call("openPrivacy")),
      h("p", { class: "soft" }, t("independent")));
  }

  // ---- Drawing ----
  function render() {
    edge.hidden = ui.open || ui.tabHidden;
    panel.hidden = !ui.open;
    if (!ui.open) return;
    intro.hidden = ui.accepted;
    main.hidden = menuButton.hidden = !ui.accepted;
    nowSlot.hidden = !ui.accepted || Boolean(problem) || selecting;
    if (!ui.accepted) {
      sheetBox.hidden = shade.hidden = bar.hidden = true;
      if (!intro.childElementCount) renderIntro();
      return;
    }
    keepFocus(() => {
      if (problem) {
        main.hidden = true;
        intro.hidden = false;
        intro.replaceChildren(
          h("h2", null, t("problemTitle")),
          h("p", null, t("problemText", problem)),
          button(t("retry"), sync), button(t("settings"), openMenu));
      } else intro.replaceChildren();
      nowSlot.replaceChildren(nowBox());
      renderSearch();
      renderList();
      panel.classList.toggle("selecting", selecting);
      bar.hidden = !selecting || Boolean(problem);
      barCount.textContent = t("selected", picked.size);
      barButton.disabled = !picked.size;
      const content = sheet && { chat: chatSheet, bulk: bulkSheet, suggest: suggestSheet, folder: folderSheet, menu: menuSheet }[sheet.kind](sheet);
      sheetBox.replaceChildren(...(content || []).filter(Boolean));
      sheetBox.hidden = shade.hidden = !sheet;
    });
    filterFolders(); // keepFocus has put a half-typed folder name back
  }

  function renderSearch() {
    const tags = new Map();
    for (const chat of chats.values()) for (const tag of chat.tags) if (!tags.has(lower(tag))) tags.set(lower(tag), tag);
    for (const tag of activeTags) if (!tags.has(tag)) activeTags.delete(tag);
    searchBox.hidden = !chats.size && !seen.size;
    tagBox.hidden = !tags.size;
    tagBox.replaceChildren(...[...tags].sort((a, b) => compare(a[1], b[1])).map(([id, tag]) =>
      h("button", {
        type: "button", class: "chip", "aria-pressed": String(activeTags.has(id)), "data-focus": `filter:${id}`,
        onclick: () => {
          activeTags.has(id) ? activeTags.delete(id) : activeTags.add(id);
          render();
        },
      }, `#${tag}`)));
  }

  function renderList() {
    if (query || activeTags.size) return listSlot.replaceChildren(resultsView());
    const loose = looseChats().length;
    const tab = (id, label, count) => h("button", {
      type: "button", role: "tab", "aria-selected": String(view === id), tabindex: view === id ? "0" : "-1",
      "data-focus": `view:${id}`, onclick: () => showView(id),
    }, label, " ", count > 0 && h("span", { class: "count" }, String(count)));
    const visible = view === "loose" ? looseChats() : [...chats.values()].filter((c) => c.folderId || c.pinned);
    listSlot.replaceChildren(
      h("div", { class: "tabs", role: "tablist" }, tab("folders", t("folders"), folders.size), tab("loose", t("loose"), loose)),
      toolRow(visible) ?? "",
      view === "folders" ? foldersView() : looseView());
  }

  function showView(next) {
    view = next;
    render();
  }

  function clearSearch() {
    search.value = query = "";
    words = [];
    activeTags.clear();
    render();
    focus("search");
  }

  function onSearch() {
    query = search.value.trim();
    words = searchWords(query);
    renderList();
  }

  // Redrawing must not lose the focus or half-typed text.
  function keepFocus(draw) {
    const inputs = () => [...shadow.querySelectorAll("input[data-focus]:not([type=checkbox])")];
    const values = new Map(inputs().map((el) => [el.dataset.focus, el.value]));
    const active = shadow.activeElement?.dataset?.focus;
    const caret = shadow.activeElement?.selectionStart;
    const rowKeys = () => [...listSlot.querySelectorAll('[data-focus^="row:"]')].map((el) => el.dataset.focus);
    const place = rowKeys().indexOf(active);
    // Lists in a sheet must not jump back to the top when redrawn.
    const scrollers = () => [...sheetBox.querySelectorAll(".review, .options, .copies")];
    const offsets = scrollers().map((el) => el.scrollTop);
    const kind = sheetBox.dataset.kind;
    draw();
    sheetBox.dataset.kind = sheet?.kind ?? "";
    if (kind === sheetBox.dataset.kind) scrollers().forEach((el, i) => { el.scrollTop = offsets[i] ?? 0; });
    for (const el of inputs()) if (values.has(el.dataset.focus)) el.value = values.get(el.dataset.focus);
    if (!active || focus(active, caret, true) || place < 0) return;
    // If the focused row left the list (e.g. it went into a folder), move to the next one.
    const left = rowKeys();
    focus(left[Math.min(place, left.length - 1)] ?? `view:${view}`, undefined, true);
  }

  // Returns false if there is no such element. still: don't scroll to it.
  function focus(key, caret, still = false) {
    const el = [...shadow.querySelectorAll("[data-focus]")].find((e) => e.dataset.focus === key);
    if (!el) return false;
    if (el === shadow.activeElement) return true;
    el.focus({ preventScroll: still });
    if (typeof caret === "number" && el.matches("input:not([type=checkbox])")) el.setSelectionRange(caret, caret);
    return true;
  }

  function toast(message, action, onAction, box = toastBox) {
    clearTimeout(toastTimer);
    toastBox.hidden = note.hidden = true;
    box.replaceChildren(h("span", null, message), ...(action
      ? [h("button", { type: "button", onclick: () => { box.hidden = true; onAction(); } }, action)]
      : []));
    box.hidden = false;
    toastTimer = setTimeout(() => (box.hidden = true), 8000);
  }

  // ---- Panel, edge button, data ----
  async function setOpen(open) {
    ui.open = open;
    sheet = null;
    selecting = false;
    note.hidden = true;
    call("setOpen", { open }).catch(() => {});
    nav.href = null; // what happened while the panel was closed is not known
    if (open && ui.accepted) scan();
    root.classList.toggle("dark", isDark());
    render();
    if (open && ui.accepted) await sync();
  }

  function openingHint() {
    return t("openingHint", ui.shortcut);
  }

  async function setTabHidden(hidden) {
    ui.tabHidden = hidden;
    render();
    await call("setTabHidden", { hidden });
    if (hidden && !ui.open) toast(t("edgeHidden", openingHint()), t("bringBack"), () => setTabHidden(false), note);
  }

  async function importBackup() {
    const chosen = file.files[0];
    if (!chosen) return;
    try {
      if (chosen.size > MAX_BACKUP_BYTES) throw new Error(t("error.tooBig"));
      const count = await run("put", { ...SK.parseBackup(await chosen.text()), backup: true });
      if (count === undefined) return;
      closeSheet();
      toast(t("loaded", count));
    } catch (error) {
      closeSheet();
      toast(error.message);
    } finally {
      file.value = "";
    }
  }

  async function openMenu() {
    copies = await call("history").catch(() => []);
    openSheet({ kind: "menu" });
  }

  async function restore(at) {
    closeSheet();
    const result = await run("restore", { at });
    if (result) toast(t("restored", when(at)), result.undo && t("undo"), () => run("restore", { at: result.undo }));
  }

  function download() {
    const url = URL.createObjectURL(new Blob([SK.backup()], { type: "application/json" }));
    h("a", { href: url, download: `${t("backupFile")}-${new Date().toLocaleDateString("sv")}.json` }).click();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
  }

  async function wipe() {
    await call("wipe");
    folders.clear();
    chats.clear();
    seen.clear();
    sheet = null;
    problem = "";
    ui.accepted = ui.returning = false;
    collapsed.clear();
    selecting = false;
    copies = null;
    index = null;
    intro.replaceChildren();
    render();
    toast(t("wiped"));
  }

  function onDrag(event) {
    const section = shadow.elementFromPoint(event.clientX, event.clientY)?.closest("section[data-folder]");
    for (const el of shadow.querySelectorAll(".group.over")) if (el !== section || event.type === "dragleave") el.classList.remove("over");
    if (!section || event.type === "dragleave" || !event.dataTransfer.types.includes("text/uri-list")) return;
    event.preventDefault();
    section.classList.toggle("over", event.type === "dragover");
    if (event.type !== "drop") return;
    const ref = parseChatUrl(event.dataTransfer.getData("text/uri-list").split(/\r?\n/)[0]);
    if (!ref) return toast(t("error.notChat"));
    const known = seen.get(chatKey(ref)) || chats.get(chatKey(ref));
    // For a dragged chat that isn't in the list, the title is the text of the dragged link.
    place({ ...ref, title: known?.title || SK.draggedTitle(event.dataTransfer) }, section.dataset.folder);
  }

  // ---- Watching the page ----
  function isDark() {
    for (const el of [document.body, document.documentElement]) {
      const [r, g, b, a = 1] = (getComputedStyle(el).backgroundColor.match(/[\d.]+/g) || []).map(Number);
      if (b !== undefined && a > 0.5) return r * 0.299 + g * 0.587 + b * 0.114 < 128;
    }
    return matchMedia("(prefers-color-scheme: dark)").matches;
  }

  // When moving within the site, the address changes at once and the tab title a bit later.
  // Until the title changes or 3 seconds pass, the old chat's name isn't given to the new one.
  const nav = { href: null, title: "", at: 0 };
  const projectNames = new Map(); // of the projects opened in this tab, in memory only
  const unlisted = new Set(); // projects whose threads could not be listed
  let lastSignature = "";

  const pageTitle = () => (SK.inProject(site) ? SK.threadTitle() : document.title);

  function trackNavigation() {
    if (nav.href === location.href) return;
    Object.assign(nav, { href: location.href, title: nav.href === null ? "" : pageTitle(), at: Date.now() });
  }

  // Looks only at the open chat's address and tab title. Does not read the chat list.
  // Runs only while the panel is open and the notice was accepted, as the privacy policy says.
  function scan() {
    trackNavigation();
    const ref = parseChatUrl(location.href);
    if (ref) {
      const waited = Date.now() - nav.at > 3000;
      const settled = pageTitle() !== nav.title || waited;
      const thread = SK.isThread(ref);
      let read = settled ? (thread ? SK.threadTitle() : SK.documentTitle(site)) : "";
      const before = seen.get(chatKey(ref))?.title || chats.get(chatKey(ref))?.title;
      if (before && read.endsWith(` - ${before}`)) read = before; // the tab can also name the project
      const known = seen.get(chatKey(ref))?.title || (thread && (chats.get(chatKey(ref))?.title || SK.documentTitle(site))) || "";
      current = { ...ref, title: read || known, unread: thread && settled && !read };
      // The title can still be the previous chat's when the panel opens right after a move,
      // so a stored title is only replaced once the page has had time to settle.
      if (read && waited) refreshTitles([current]);
    } else current = null;
    root.classList.toggle("dark", isDark());
    const project = SK.projectOf(site);
    const projectName = SK.projectName(site);
    if (project && projectName) projectNames.set(project, projectName);
    const signature = JSON.stringify([current, root.className, project, projectName]);
    const changed = signature !== lastSignature;
    lastSignature = signature;
    return changed;
  }

  // Updates the stored title of chats that were renamed on the site.
  function refreshTitles(list) {
    const stale = list.filter((c) => c.title && chats.has(chatKey(c)) && chats.get(chatKey(c)).title !== c.title);
    if (stale.length) call("refreshTitles", { chats: stale }).catch(() => {});
  }

  // When the user presses the button, reads the chats loaded on the page at that moment, once.
  function listPage() {
    const listed = SK.visibleChats(site);
    if (SK.inProject(site) && !listed.some(SK.isThread)) {
      unlisted.add(SK.projectOf(site));
      toast(t("threadsNotListed"));
    } else if (!listed.length) toast(t("noChatsFound"));
    if (!listed.length) return render();
    // What was just read comes first, in the page's order.
    const before = new Map(seen);
    seen.clear();
    for (const chat of listed) seen.set(chatKey(chat), { ...chat, project: chat.project ?? before.get(chatKey(chat))?.project });
    for (const [key, chat] of before) if (!seen.has(key)) seen.set(key, chat);
    refreshTitles(listed);
    render();
  }

  // ---- Start ----
  ui = await call("hello");
  applyLanguage(ui.lang);
  for (const id of ui.collapsed) collapsed.add(id);
  if (document.readyState === "loading") {
    await new Promise((done) => document.addEventListener("DOMContentLoaded", done, { once: true }));
  }

  chrome.runtime.onMessage.addListener((message, _sender, reply) => {
    if (message?.type === "toggle-panel") {
      setOpen(!ui.open);
      reply(true);
    } else if (message?.type === "changed") {
      // Whether the panel is open is up to each tab; other settings and the data are shared.
      call("hello").then(async (next) => {
        if (ui.accepted && !next.accepted) { folders.clear(); chats.clear(); seen.clear(); sheet = null; }
        ui = { ...next, open: ui.open };
        applyLanguage(ui.lang);
        if (ui.open && ui.accepted) await sync();
        else render();
      }).catch(() => {});
    }
  });
  document.documentElement.append(host);
  root.classList.toggle("dark", isDark());
  if (ui.open) setOpen(true);
  else render();

  const timer = setInterval(() => {
    // After the extension is updated or removed, the old panel must not stay on the page.
    if (!chrome.runtime?.id) {
      clearInterval(timer);
      host.remove();
      return;
    }
    // If the site redraws the whole page, the panel can fall off it.
    if (!host.isConnected) document.documentElement.append(host);
    if (ui.open && ui.accepted && !document.hidden && scan()) render();
  }, 1000);
})();
