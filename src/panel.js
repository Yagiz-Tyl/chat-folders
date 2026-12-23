(async () => {
  const { SITES, COLORS, folders, chats, chatKey, lower, plainText, clean, parseChatUrl, call } = SK;
  const site = SK.siteForHost(location.host);
  if (!site || window.top !== window) return;

  const PAGE = 50; // bir listede ilk anda çizilen sohbet sayısı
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

  // ---- Durum ----
  const seen = new Map(); // düğmeyle getirilen sohbetler (yalnızca bellekte)
  const collapsed = new Set(); // klasör kimlikleri ve "pinned"; sayfa yenilenince de korunur
  const showAll = new Set(); // uzun listelerden sonuna kadar açılanlar
  const picked = new Map(); // toplu işlem için seçilen sohbetler
  let selecting = false;
  let copies = null; // eski kopyaların listesi (ayarlar açılınca okunur)
  let index = null; // klasör önerisi için kelime dizini
  let hints = new Map(); // başlık -> önerilen klasör; dizin yenilenince boşalır
  const declined = new Set(); // toplu öneride işareti kaldırılanlar
  const activeTags = new Set();
  let ui = { open: false, accepted: false, tabHidden: false, shortcut: "" };
  let view = "folders"; // "folders" | "loose"
  let sheet = null; // { kind: "chat", chat } | { kind: "bulk" } | { kind: "suggest" } | { kind: "folder", id, confirm } | { kind: "menu", confirm }
  let returnFocus = null;
  let adding = false;
  let query = "";
  let problem = "";
  let current = null;
  let toastTimer;

  // ---- DOM yardımcıları ----
  // Kapalı gölge ağacı: site betikleri paneldeki başlıkları okuyamaz.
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

  // Panelde yazılan ve sürüklenen içerik siteye ulaşmasın: bu olayları siteden önce
  // yakalayıp durduruyoruz. Panelin içine de inmedikleri için gerekenleri burada işliyoruz.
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
      // Alt pencere açıkken odak onun içinde dolaşır.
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

  // ---- İşlemler ----
  async function sync() {
    try {
      if (ui.version !== chrome.runtime.getManifest().version) {
        throw new Error("Eklenti yarım güncellendi. chrome://extensions sayfasında yenile simgesine bas, sonra bu sekmeyi yenile.");
      }
      await SK.reload();
      index = null;
      problem = "";
    } catch (error) {
      problem = error.message;
    }
    render();
  }

  // İşlemi yapar, kayıtları yeniden okur. Sonucu, hata olursa undefined döndürür.
  async function run(op, args) {
    try {
      const value = await call(op, args);
      await sync();
      return value;
    } catch (error) {
      toast(error.message);
    }
  }

  const name = (chat) => chat.title || chats.get(chatKey(chat))?.title || "Adsız sohbet";
  const short = (text) => (text.length > 40 ? `${text.slice(0, 39)}…` : text);

  async function place(chat, folderId) {
    const before = chats.get(chatKey(chat));
    if (await run("saveChat", { chat, patch: { folderId } }) === undefined) return;
    const undo = () => run("saveChat", { chat, patch: { folderId: before?.folderId ?? null, tags: before?.tags ?? [] } });
    const folder = folders.get(folderId);
    toast(folder ? `“${short(name(chat))}” ${pathName(folder)} klasörüne kondu.` : `“${short(name(chat))}” klasörden çıkarıldı.`, "Geri al", undo);
  }

  // Seçilen sohbetlerin hepsine aynı değişikliği uygular; tek dokunuşla geri alınır.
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
    toast(`${items.length} sohbet ${message}`, "Geri al", () => run("saveMany", { items: undo }));
    return true;
  }

  const placePicked = (folderId) => changePicked(() => ({ folderId }),
    folderId ? `${pathName(folders.get(folderId))} klasörüne kondu.` : "klasörden çıkarıldı.");

  function startSelecting() {
    selecting = true;
    picked.clear();
    render();
  }

  function stopSelecting() {
    selecting = false;
    picked.clear();
    render();
    focus("select");
  }

  // onCreated verilirse yeni klasörün kimliğiyle çağrılır (ör. sohbeti içine koymak için).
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
    if (removed) toast(`${folder.name} klasörü silindi. Sohbetlerin sitede duruyor.${removed.folders.length > 1 ? " Alt klasörleri en üste taşındı." : ""}`, "Geri al", () => run("put", removed));
  }

  // ---- Alt pencereler ----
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
    h("h2", { id: "sheet-title" }, title), iconButton("close", "Kapat", closeSheet));

  // Klasör seçme listesi. Önerilen klasör en başta durur.
  function folderPicker({ chosenId, suggestedId, onPick }) {
    const suggested = folders.get(suggestedId);
    const list = folderTree();
    const option = (f, first, hint) => {
      const chosen = chosenId === f.id;
      return h("button", {
        type: "button", class: `option ${f.parentId && !hint ? "sub" : ""}`, "aria-pressed": String(chosen), "data-first": first,
        onclick: () => { if (chosen) closeSheet(); else onPick(f.id); },
      }, folderIcon(f), h("span", { class: "cut" }, hint ? pathName(f) : f.name), hint && h("span", { class: "hint" }, hint), chosen && icon("check"));
    };
    return h("div", null,
      h("h3", null, list.length ? "Hangi klasöre?" : "İlk klasörünü oluştur"),
      list.length > 0 && h("div", { class: "options" },
        suggested && option(suggested, true, "Önerilen"),
        list.filter((f) => f !== suggested).map((f, i) => option(f, !suggested && i === 0))),
      textForm({
        placeholder: "Yeni klasör adı", action: "Oluştur ve koy", focusKey: "sheet-folder",
        submit: (text) => createFolder(text, onPick),
      }));
  }

  function bulkSheet() {
    const saved = [...picked.keys()].map((key) => chats.get(key));
    return [
      sheetHead(`${picked.size} sohbet seçildi`),
      folderPicker({ onPick: placePicked }),
      h("div", null,
        h("h3", null, "Hepsine etiket ekle"),
        textForm({
          placeholder: "Etiket yaz", action: "Ekle", focusKey: "sheet-tag",
          submit: (text) => changePicked((old) => ({ tags: [...(old?.tags ?? []), ...text.split(",")] }), "etiketlendi."),
        })),
      saved.some((c) => c?.folderId) && button("Klasörden çıkar", () => placePicked(null)),
    ];
  }

  // Önerileri klasör klasör gösterir. Kullanıcı onaylamadan hiçbir sohbet taşınmaz.
  function suggestSheet() {
    const groups = Map.groupBy(suggestions(), (s) => s.folderId);
    const chosen = [...groups.values()].flat().filter((s) => !declined.has(chatKey(s.chat)));
    let room = PAGE * 2; // çok uzun öneri listesi paneli dondurmasın
    const shown = folderTree().filter((f) => groups.has(f.id)).map((f) => [f, groups.get(f.id).slice(0, Math.max(0, room)), room -= groups.get(f.id).length]);
    const visible = shown.flatMap(([, list]) => list);
    const ready = chosen.filter((s) => visible.includes(s));
    return [
      sheetHead("Klasör önerileri"),
      h("p", { class: "soft" }, "Başlıklara bakılarak tarayıcında hesaplandı. Uymayanların işaretini kaldır."),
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
        onclick: () => saveMany(ready.map(({ chat, folderId }) => ({ chat, patch: { folderId } })), "önerilen klasörlere kondu."),
      }, `${ready.length} sohbeti yerleştir`),
    ];
  }

  function chatSheet({ chat }) {
    const saved = chats.get(chatKey(chat));
    const tags = saved?.tags ?? [];
    const setTags = (next) => run("saveChat", { chat, patch: { tags: next } });
    return [
      sheetHead(name(chat)),
      folderPicker({
        chosenId: saved?.folderId, suggestedId: saved?.folderId ? null : suggest(chat),
        onPick: (id) => { closeSheet(); return place(chat, id); },
      }),
      h("div", null,
        h("h3", null, "Etiketler (isteğe bağlı)"),
        tags.length > 0 && h("div", { class: "chips", style: "margin-bottom:8px" }, tags.map((tag) =>
          h("button", {
            type: "button", class: "chip", "aria-label": `${tag} etiketini kaldır`,
            onclick: () => setTags(tags.filter((t) => t !== tag)),
          }, tag, icon("close")))),
        textForm({
          placeholder: "Etiket yaz", action: "Ekle", focusKey: "sheet-tag",
          submit: (text) => setTags([...tags, ...text.split(",")]),
        }),
      ),
      h("div", { class: "form" },
        button(saved?.pinned ? "Sabitlemeyi kaldır" : "Üste sabitle", () => { closeSheet(); run("saveChat", { chat, patch: { pinned: !saved?.pinned } }); }),
        saved?.folderId && button("Klasörden çıkar", () => { closeSheet(); place(chat, null); })),
    ];
  }

  function folderSheet({ id, confirm }) {
    const folder = folders.get(id);
    if (!folder) return [sheetHead("Bu klasör artık yok")];
    const hasChildren = childrenOf(id).length > 0;
    const parents = childrenOf(null).filter((f) => f.id !== id);
    const move = h("select", {
      class: "field", "aria-label": "Üst klasör", "data-focus": "parent",
      onchange: () => run("updateFolder", { id, patch: { parentId: move.value || null } }),
    }, h("option", { value: "" }, "Yok, en üstte dursun"), parents.map((f) => h("option", { value: f.id, selected: f.id === folder.parentId }, f.name)));
    return [
      sheetHead(`${folder.name} klasörü`),
      h("div", null,
        h("h3", null, "Adı"),
        textForm({
          placeholder: "Klasör adı", action: "Kaydet", focusKey: "sheet-rename", value: folder.name,
          submit: (text) => { closeSheet(); run("updateFolder", { id, patch: { name: text } }); },
        })),
      h("div", null,
        h("h3", null, "Rengi"),
        h("div", { class: "swatches" }, COLORS.map((color, i) =>
          h("button", {
            type: "button", class: "swatch", "aria-label": `Renk ${i + 1}`, "aria-pressed": String(color === folder.color),
            "data-focus": `color:${i}`, onclick: () => run("updateFolder", { id, patch: { color } }),
          }, icon("folder", { color }))))),
      !folder.parentId && h("div", null,
        h("h3", null, "Alt klasör ekle"),
        textForm({
          placeholder: "Alt klasör adı", action: "Ekle", focusKey: "sheet-sub",
          submit: (text) => createFolder(text, () => { collapsed.delete(id); saveCollapsed(); render(); }, id),
        })),
      !hasChildren && parents.length > 0 && h("div", null, h("h3", null, "Hangi klasörün içinde?"), move),
      confirm
        ? button("Evet, klasörü sil", () => deleteFolder(folder), "danger", "confirm")
        : button("Klasörü sil", () => { sheet.confirm = true; render(); focus("confirm"); }, "danger"),
    ];
  }

  function menuSheet({ confirm }) {
    return [
      sheetHead("Ayarlar ve verilerin"),
      h("div", null,
        h("h3", null, "Paneli açma"),
        h("p", { class: "soft", style: "margin-bottom:8px" }, openingHint()),
        ui.tabHidden
          ? button("Kenar düğmesini göster", () => setTabHidden(false), "wide", "edge-toggle")
          : button("Kenar düğmesini gizle", () => setTabHidden(true), "wide", "edge-toggle")),
      h("div", null,
        h("h3", null, "Yedek"),
        h("p", { class: "soft", style: "margin-bottom:8px" }, "Yedek dosyası şifresizdir, güvenli bir yerde sakla."),
        h("div", { class: "form" }, button("Yedek indir", download), button("Yedek yükle", () => file.click()))),
      copies?.length > 0 && h("div", null,
        h("h3", null, "Eski bir hale dön"),
        h("p", { class: "soft", style: "margin-bottom:4px" }, "Kopyalar kendiliğinden alınır. Birine dönersen şimdiki hal de burada saklanır."),
        h("div", { class: "copies" }, copies.map((copy) => h("button", {
          type: "button", class: "option", onclick: () => restore(copy.at),
        }, h("span", null, when(copy.at)), h("span", { class: "soft" }, `${copy.folders} klasör, ${copy.chats} sohbet`))))),
      h("div", null,
        h("h3", null, "Gizlilik"),
        h("p", { class: "soft", style: "margin-bottom:8px" }, "Kayıtların yalnızca bu tarayıcıda, şifreli durur. Hiçbir yere gönderilmez."),
        h("div", { class: "form" },
          button("Gizlilik politikası", () => call("openPrivacy")),
          !confirm && button("Tüm verileri sil", () => { sheet.confirm = true; render(); focus("confirm"); }, "danger")),
        confirm && h("div", { style: "display:grid;gap:8px;margin-top:10px" },
          h("p", null, "Bütün klasörlerin ve etiketlerin kalıcı olarak silinir. Sohbetlerin sitede kalır."),
          button("Evet, hepsini sil", wipe, "danger", "confirm"))),
    ];
  }

  // ---- Listeler ----
  const compare = new Intl.Collator("tr", { numeric: true }).compare;
  const byTitle = (a, b) => compare(a.title, b.title);
  const childrenOf = (parentId) => [...folders.values()].filter((f) => (f.parentId ?? null) === parentId).sort((a, b) => compare(a.name, b.name));
  // Her üst klasör, hemen ardından alt klasörleri.
  const folderTree = () => childrenOf(null).flatMap((f) => [f, ...childrenOf(f.id)]);
  const pathName = (folder) => (folders.has(folder.parentId) ? `${folders.get(folder.parentId).name} / ${folder.name}` : folder.name);
  const when = (time) => new Date(time).toLocaleString("tr", { day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" });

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

  // Uzun listelerde önce ilk sayfa çizilir; binlerce sohbet paneli dondurmasın.
  function chatList(list, id, options) {
    const rest = showAll.has(id) ? 0 : list.length - PAGE;
    return [
      h("ul", null, (rest > 0 ? list.slice(0, PAGE) : list).map((c) => chatRow(c, options))),
      rest > 0 && h("button", {
        type: "button", class: "link rest", onclick: () => { showAll.add(id); render(); },
      }, `Kalan ${rest} sohbeti göster`),
    ];
  }

  function looseChats() {
    const saved = [...chats.values()].filter((c) => !c.folderId).sort(byTitle);
    return [...[...seen.values()].filter((c) => !chats.has(chatKey(c))), ...saved];
  }

  function matches(chat) {
    const tags = chat.tags ?? [];
    if (activeTags.size && ![...activeTags].every((tag) => tags.some((t) => lower(t) === tag))) return false;
    const folder = folders.has(chat.folderId) ? pathName(folders.get(chat.folderId)) : "";
    return !query || plainText(`${chat.title} ${tags.join(" ")} ${folder}`).includes(plainText(query));
  }

  function chatRow(chat, { showFolder } = {}) {
    const key = chatKey(chat);
    const title = name(chat);
    const folder = folders.get(chat.folderId);
    const other = chat.site !== site;
    const meta = [
      showFolder && folder && h("span", { class: "place" }, folderIcon(folder), h("span", { class: "cut" }, pathName(folder))),
      other && h("span", null, SITES[chat.site].label),
      chat.tags?.length > 0 && h("span", { class: "cut" }, chat.tags.map((t) => `#${t}`).join(" ")),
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
        ? iconButton("more", `Taşı ya da etiketle: ${title}`, edit, `row:${key}`)
        : h("button", { type: "button", class: "btn small", "aria-label": `Klasöre koy: ${title}`, "data-focus": `row:${key}`, onclick: edit }, "Klasöre koy"),
    );
  }

  function groupHead(id, mark, label, count) {
    return h("button", {
      type: "button", class: "fold", "aria-expanded": String(!collapsed.has(id)), "data-focus": `fold:${id}`, onclick: () => toggleFold(id),
    }, mark, h("span", { class: "cut" }, label), h("span", { class: "count" }, String(count)), icon("chevron"));
  }

  // byFolder: klasör kimliği -> sohbetleri. Her klasör için bütün listeyi yeniden taramayalım.
  function folderGroup(folder, byFolder) {
    const list = byFolder.get(folder.id) ?? [];
    const children = folder.parentId ? [] : childrenOf(folder.id);
    const total = children.reduce((sum, f) => sum + (byFolder.get(f.id)?.length ?? 0), list.length);
    return h("section", { class: "group", "data-folder": folder.id },
      h("div", { class: "head" },
        groupHead(folder.id, folderIcon(folder), folder.name, total),
        !selecting && iconButton("more", `Klasörü düzenle: ${folder.name}`, () => openSheet({ kind: "folder", id: folder.id }), `folder:${folder.id}`)),
      !collapsed.has(folder.id) && [
        children.map((f) => folderGroup(f, byFolder)),
        list.length ? chatList(list.sort(byTitle), folder.id) : !children.length && h("p", { class: "none" }, "Bu klasör boş."),
      ].flat(),
    );
  }

  function pinnedGroup() {
    const list = [...chats.values()].filter((c) => c.pinned).sort(byTitle);
    if (!list.length) return null;
    return h("section", { class: "group" },
      h("div", { class: "head" }, groupHead("pinned", icon("pin"), "Sabitlenenler", list.length)),
      !collapsed.has("pinned") && chatList(list, "pinned", { showFolder: true }));
  }

  function foldersView() {
    if (!folders.size) {
      return h("div", { class: "guide" },
        h("h2", null, "İlk klasörünü oluştur"),
        h("p", { class: "soft" }, "Birini seç ya da kendi adını yaz."),
        h("div", { class: "chips" }, ["İş", "Okul", "Kişisel"].map((text) =>
          h("button", { type: "button", class: "chip", onclick: () => createFolder(text) }, icon("plus"), text))),
        textForm({ placeholder: "Klasör adı", action: "Oluştur", focusKey: "new-folder", submit: (text) => createFolder(text) }));
    }
    const byFolder = Map.groupBy(chats.values(), (c) => c.folderId);
    return h("div", null,
      pinnedGroup(),
      childrenOf(null).map((f) => folderGroup(f, byFolder)),
      !selecting && h("div", { class: "add" }, adding
        ? textForm({ placeholder: "Klasör adı", action: "Oluştur", focusKey: "new-folder", submit: (text) => createFolder(text) })
        : h("button", {
            type: "button", class: "btn wide", "data-focus": "new-folder-button",
            onclick: () => { adding = true; render(); focus("new-folder"); },
          }, icon("plus"), "Yeni klasör")));
  }

  function looseView() {
    const list = looseChats();
    if (!seen.size && !list.length) {
      return h("div", { class: "guide" },
        h("h2", null, "Sohbetlerini klasörlere dağıt"),
        h("p", { class: "soft" }, "Bu sayfada görünen sohbetlerin burada listelenir. Her birinin yanındaki “Klasöre koy” ile yerini seçersin."),
        button("Sohbetlerimi getir", listPage, "main"));
    }
    const hinted = selecting ? 0 : suggestions().length;
    return h("div", null,
      hinted > 0 && button(`${hinted} sohbet için klasör önerisi var`, () => { declined.clear(); openSheet({ kind: "suggest" }); }, "wide hinted", "hints"),
      list.length
        ? chatList(list, "loose")
        : h("p", { class: "guide" }, "Getirdiğin bütün sohbetler klasörlerde."),
      !selecting && h("div", { class: "guide" },
        button(seen.size ? "Listeyi yenile" : "Sohbetlerimi getir", listPage, "wide", "list"),
        h("p", { class: "soft" }, "Eski sohbetlerin eksikse sitenin sohbet listesini aşağı kaydır, sonra yenile.")));
  }

  const results = () => [...looseChats(), ...[...chats.values()].filter((c) => c.folderId).sort(byTitle)].filter(matches);

  function resultsView() {
    const list = results();
    return h("div", { style: "padding-top:10px" }, toolRow(list), list.length
      ? chatList(list, "results", { showFolder: true })
      : h("div", { class: "guide" },
          h("p", { class: "soft" }, "Eşleşen sohbet yok. Başka bir kelime dene."),
          !seen.size && h("p", { class: "soft" }, "Klasöre koymadığın sohbetler ancak listeye getirince aranır."),
          !seen.size && button("Sohbetlerimi getir", listPage, "wide", "list")));
  }

  // "Birden çok seç" ve seçim sırasında "Tümünü seç".
  function toolRow(list) {
    if (list.length < 2) return null;
    if (!selecting) return h("div", { class: "tools" }, h("button", { type: "button", class: "link", "data-focus": "select", onclick: startSelecting }, "Birden çok seç"));
    const all = list.every((c) => picked.has(chatKey(c)));
    return h("div", { class: "tools" }, h("button", {
      type: "button", class: "link", "data-focus": "select-all",
      onclick: () => {
        for (const chat of list) all ? picked.delete(chatKey(chat)) : picked.set(chatKey(chat), chat);
        render();
      },
    }, all ? "Hiçbirini seçme" : `Tümünü seç (${list.length})`));
  }

  function nowBox() {
    if (!current) return h("p", { class: "now" }, "Bir sohbet açtığında buradan klasöre koyabilirsin.");
    const saved = chats.get(chatKey(current));
    const folder = folders.get(saved?.folderId);
    const edit = () => openSheet({ kind: "chat", chat: current });
    const suggested = !folder && folders.get(suggest(current));
    return h("div", { class: "now" },
      h("div", null, h("div", { class: "soft" }, "Açık sohbet"), h("div", { class: "title" }, name(current))),
      folder
        ? h("div", { class: "line" }, h("span", { class: "place" }, folderIcon(folder), h("span", { class: "cut" }, pathName(folder))),
            button("Değiştir", edit, "small", "now"))
        : suggested
          ? h("div", { class: "stack" },
              h("button", { type: "button", class: "btn main", "data-focus": "now-suggested", onclick: () => place(current, suggested.id) },
                h("span", { class: "cut" }, `${pathName(suggested)} klasörüne koy`)),
              button("Başka klasör seç", edit, "", "now"))
        : button("Klasöre koy", edit, "main", "now"),
      saved?.tags.length > 0 && h("div", { class: "soft" }, saved.tags.map((t) => `#${t}`).join(" ")));
  }

  // ---- İskelet ----
  const root = h("div", { class: "root" });
  const edge = h("div", { class: "edge", hidden: true },
    h("button", {
      type: "button", class: "edge-open", title: "Sohbet klasörlerini aç", "aria-label": "Sohbet klasörlerini aç", onclick: () => setOpen(true),
    }, icon("folder")),
    h("button", {
      type: "button", class: "edge-close", title: "Bu düğmeyi gizle", "aria-label": "Bu düğmeyi gizle", onclick: () => setTabHidden(true),
    }, icon("close")));
  const note = h("div", { class: "toast note", role: "status", hidden: true });

  const search = h("input", {
    class: "field", type: "search", placeholder: "Sohbet ya da etiket ara", "aria-label": "Sohbet ya da etiket ara", "data-focus": "search",
  });
  const tagBox = h("div", { class: "chips", role: "group", "aria-label": "Etikete göre süz" });
  const searchBox = h("div", { class: "search" }, search, tagBox);
  const nowSlot = h("div");
  const listSlot = h("div");
  const toastBox = h("div", { class: "toast", role: "status", hidden: true });
  const shade = h("div", { class: "shade", hidden: true, onclick: closeSheet });
  const sheetBox = h("div", { class: "sheet", role: "dialog", "aria-modal": "true", "aria-labelledby": "sheet-title", hidden: true });
  const barCount = h("span", { role: "status" });
  const barButton = button("Klasöre koy", () => openSheet({ kind: "bulk" }), "main", "bulk");
  const bar = h("div", { class: "bar", hidden: true }, barCount, button("Vazgeç", () => stopSelecting()), barButton);
  const file = h("input", { type: "file", accept: "application/json,.json", hidden: true, onchange: importBackup });
  const main = h("div", null, nowSlot, searchBox, listSlot);
  const intro = h("div", { class: "guide", hidden: true });
  const menuButton = iconButton("more", "Ayarlar ve veriler", () => openMenu(), "menu");
  const panel = h("aside", { class: "panel", "aria-label": "Sohbet Klasörleri", hidden: true },
    h("header", null, h("h1", null, "Sohbet Klasörleri"), menuButton, iconButton("close", "Paneli kapat", () => setOpen(false))),
    h("div", { class: "body" }, intro, main),
    bar, shade, sheetBox, toastBox, file);
  root.append(edge, note, panel);
  shadow.append(root);

  // Mağaza kuralı: neyin saklandığı, kayıt başlamadan önce panelde anlatılır ve onaylanır.
  function renderIntro() {
    const steps = ["Bir sohbet aç ya da sohbetlerini listeye getir.", "“Klasöre koy”a basıp klasörü seç.", "Sohbetlerini burada klasör klasör bul."];
    const news = [
      "Birden çok sohbeti seçip tek seferde klasöre koyabilirsin.",
      "Klasörlerin içine alt klasör açabilir, önemli sohbetleri üste sabitleyebilirsin.",
      "Kayıtlarının eski halleri kendiliğinden tutulur; ayarlardan geri dönebilirsin.",
    ];
    intro.replaceChildren(
      h("h2", null, ui.returning ? "Yeni sürümde neler var?" : "Sohbetlerini klasörlere ayır"),
      ui.returning ? h("div", { class: "stack" }, news.map((text) => h("p", null, text))) : h("ol", { class: "steps", style: "list-style:none;margin:0;padding:0" }, steps.map((text, i) => h("li", null, h("b", null, String(i + 1)), text))),
      h("h2", null, "Hangi bilgilerin saklanıyor?"),
      h("p", null, "Klasöre koyduğun, etiketlediğin ya da sabitlediğin sohbetlerin kimliği, başlığı, klasörü, etiketleri ve sabitlenip sabitlenmediği. Kayıtlarının son 10 eski hali de tutulur. Hepsi yalnızca panelde düzenlemek için, bu tarayıcıda şifreli saklanır."),
      h("p", null, "Panel açıkken açık sohbetin adresi ve başlığı okunur. Sohbet listesi yalnızca sen isteyince okunur. Mesajların okunmaz, hiçbir bilgi dışarı gönderilmez."),
      button("Kabul et ve başla", async () => { await call("accept"); ui.accepted = true; scan(); await sync(); focus("menu"); }, "main", "accept"),
      button("Gizlilik politikasını oku", () => call("openPrivacy")),
      h("p", { class: "soft" }, "Bağımsız bir eklentidir. OpenAI ya da Anthropic ile bağlantısı yoktur."));
  }

  // ---- Çizim ----
  function render() {
    edge.hidden = ui.open || ui.tabHidden;
    panel.hidden = !ui.open;
    if (!ui.open) return;
    intro.hidden = ui.accepted;
    main.hidden = menuButton.hidden = !ui.accepted;
    if (!ui.accepted) {
      if (!intro.childElementCount) renderIntro();
      return;
    }
    keepFocus(() => {
      if (problem) {
        main.hidden = true;
        intro.hidden = false;
        intro.replaceChildren(
          h("h2", null, "Kayıtların açılamadı"),
          h("p", null, `${problem} Kayıtların silinmedi. Chrome'u yeniden başlatmayı dene. Düzelmezse verileri silip yedeğini yükleyebilirsin.`),
          button("Yeniden dene", sync), button("Ayarlar ve veriler", openMenu));
      } else intro.replaceChildren();
      nowSlot.replaceChildren(selecting ? "" : nowBox());
      renderSearch();
      renderList();
      panel.classList.toggle("selecting", selecting);
      bar.hidden = !selecting || Boolean(problem);
      barCount.textContent = `${picked.size} seçildi`;
      barButton.disabled = !picked.size;
      const content = sheet && { chat: chatSheet, bulk: bulkSheet, suggest: suggestSheet, folder: folderSheet, menu: menuSheet }[sheet.kind](sheet);
      sheetBox.replaceChildren(...(content || []).filter(Boolean));
      sheetBox.hidden = shade.hidden = !sheet;
    });
  }

  function renderSearch() {
    const tags = new Map();
    for (const chat of chats.values()) for (const tag of chat.tags) if (!tags.has(lower(tag))) tags.set(lower(tag), tag);
    for (const tag of activeTags) if (!tags.has(tag)) activeTags.delete(tag);
    searchBox.hidden = !chats.size && !seen.size;
    tagBox.hidden = !tags.size;
    tagBox.replaceChildren(...[...tags].sort((a, b) => a[1].localeCompare(b[1], "tr")).map(([id, tag]) =>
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
      h("div", { class: "tabs", role: "tablist" }, tab("folders", "Klasörler", folders.size), tab("loose", "Klasörsüz sohbetler", loose)),
      toolRow(visible) ?? "",
      view === "folders" ? foldersView() : looseView());
  }

  function showView(next) {
    view = next;
    render();
  }

  function clearSearch() {
    search.value = query = "";
    activeTags.clear();
    render();
    focus("search");
  }

  function onSearch() {
    query = search.value.trim();
    renderList();
  }

  // Yeniden çizimde odak ve yarım yazılmış metin kaybolmasın.
  function keepFocus(draw) {
    const inputs = () => [...shadow.querySelectorAll("input[data-focus]:not([type=checkbox])")];
    const values = new Map(inputs().map((el) => [el.dataset.focus, el.value]));
    const active = shadow.activeElement?.dataset?.focus;
    const caret = shadow.activeElement?.selectionStart;
    const rowKeys = () => [...listSlot.querySelectorAll('[data-focus^="row:"]')].map((el) => el.dataset.focus);
    const place = rowKeys().indexOf(active);
    // Alt penceredeki listeler yeniden çizilince başa sarmasın.
    const scrollers = () => [...sheetBox.querySelectorAll(".review, .options, .copies")];
    const offsets = scrollers().map((el) => el.scrollTop);
    const kind = sheetBox.dataset.kind;
    draw();
    sheetBox.dataset.kind = sheet?.kind ?? "";
    if (kind === sheetBox.dataset.kind) scrollers().forEach((el, i) => { el.scrollTop = offsets[i] ?? 0; });
    for (const el of inputs()) if (values.has(el.dataset.focus)) el.value = values.get(el.dataset.focus);
    if (!active || focus(active, caret, true) || place < 0) return;
    // Odaktaki satır listeden çıktıysa (ör. klasöre kondu) sıradaki satıra geç.
    const left = rowKeys();
    focus(left[Math.min(place, left.length - 1)] ?? `view:${view}`, undefined, true);
  }

  // Öğe bulunamazsa false döner. still: sayfayı öğeye kaydırmaz.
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

  // ---- Panel, düğme, veriler ----
  async function setOpen(open) {
    ui.open = open;
    sheet = null;
    selecting = false;
    note.hidden = true;
    call("setOpen", { open }).catch(() => {});
    if (open && ui.accepted) scan();
    root.classList.toggle("dark", isDark());
    render();
    if (open && ui.accepted) await sync();
  }

  function openingHint() {
    const key = ui.shortcut ? `${ui.shortcut} tuşlarına` : "chrome://extensions/shortcuts sayfasından atayacağın kısayola";
    return `Paneli açıp kapatmak için ${key} ya da Chrome araç çubuğundaki eklenti simgesine bas.`;
  }

  async function setTabHidden(hidden) {
    ui.tabHidden = hidden;
    render();
    await call("setTabHidden", { hidden });
    if (hidden && !ui.open) toast(`Düğme gizlendi. ${openingHint()}`, "Geri getir", () => setTabHidden(false), note);
  }

  async function importBackup() {
    const chosen = file.files[0];
    if (!chosen) return;
    try {
      if (chosen.size > MAX_BACKUP_BYTES) throw new Error("Dosya çok büyük. Yedek en fazla 5 MB olabilir.");
      const count = await run("put", { ...SK.parseBackup(await chosen.text()), backup: true });
      if (count === undefined) return;
      closeSheet();
      toast(`${count} sohbet yüklendi.`);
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
    if (result) toast(`${when(at)} haline dönüldü.`, result.undo && "Geri al", () => run("restore", { at: result.undo }));
  }

  function download() {
    const url = URL.createObjectURL(new Blob([SK.backup()], { type: "application/json" }));
    h("a", { href: url, download: `sohbet-klasorleri-${new Date().toLocaleDateString("sv")}.json` }).click();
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
    sheetBox.hidden = shade.hidden = true;
    render();
    toast("Eklentideki bütün veriler silindi.");
  }

  function onDrag(event) {
    const section = shadow.elementFromPoint(event.clientX, event.clientY)?.closest("section[data-folder]");
    for (const el of shadow.querySelectorAll(".group.over")) if (el !== section || event.type === "dragleave") el.classList.remove("over");
    if (!section || event.type === "dragleave" || !event.dataTransfer.types.includes("text/uri-list")) return;
    event.preventDefault();
    section.classList.toggle("over", event.type === "dragover");
    if (event.type !== "drop") return;
    const ref = parseChatUrl(event.dataTransfer.getData("text/uri-list").split(/\r?\n/)[0]);
    if (!ref) return toast("Bu bağlantı bir ChatGPT ya da Claude sohbeti değil.");
    const known = seen.get(chatKey(ref)) || chats.get(chatKey(ref));
    // Getirilmemiş bir sohbet sürüklendiyse başlığı sürüklenen bağlantının kendi metnidir.
    place({ ...ref, title: known?.title || SK.draggedTitle(event.dataTransfer) }, section.dataset.folder);
  }

  // ---- Sayfayı izleme ----
  function isDark() {
    for (const el of [document.body, document.documentElement]) {
      const [r, g, b, a = 1] = (getComputedStyle(el).backgroundColor.match(/[\d.]+/g) || []).map(Number);
      if (b !== undefined && a > 0.5) return r * 0.299 + g * 0.587 + b * 0.114 < 128;
    }
    return matchMedia("(prefers-color-scheme: dark)").matches;
  }

  // Site içi geçişte adres hemen, sekme başlığı biraz sonra değişir. Başlık
  // değişene ya da 3 saniye geçene kadar eski sohbetin adını yenisine yazmayız.
  const nav = { href: null, title: "", at: 0 };
  let lastSignature = "";

  function trackNavigation() {
    if (nav.href === location.href) return;
    Object.assign(nav, { href: location.href, title: nav.href === null ? "" : document.title, at: Date.now() });
  }

  // Yalnızca açık sohbetin adresine ve sekme başlığına bakar; sohbet listesini okumaz.
  function scan() {
    trackNavigation();
    const ref = parseChatUrl(location.href);
    if (ref) {
      const settled = document.title !== nav.title || Date.now() - nav.at > 3000;
      const title = (settled && SK.documentTitle(site)) || seen.get(chatKey(ref))?.title || "";
      current = { ...ref, title };
      refreshTitles([current]);
    } else current = null;
    root.classList.toggle("dark", isDark());
    const signature = JSON.stringify([current, root.className]);
    const changed = signature !== lastSignature;
    lastSignature = signature;
    return changed;
  }

  // Sitede adı değişen sohbetlerin kayıtlı başlığını yeniler.
  function refreshTitles(list) {
    const stale = list.filter((c) => c.title && chats.has(chatKey(c)) && chats.get(chatKey(c)).title !== c.title);
    if (stale.length) call("refreshTitles", { chats: stale }).catch(() => {});
  }

  // Kullanıcı düğmeye basınca, o an sayfada yüklü olan sohbetleri bir kez okur.
  function listPage() {
    const listed = SK.visibleChats(site);
    if (!listed.length) return toast("Bu sayfada sohbet listesi bulunamadı. Bir sohbeti açıp yukarıdan klasöre koyabilirsin.");
    for (const chat of listed) seen.set(chatKey(chat), chat);
    refreshTitles(listed);
    render();
  }

  // ---- Başlangıç ----
  ui = await call("hello");
  for (const id of ui.collapsed) collapsed.add(id);
  if (document.readyState === "loading") {
    await new Promise((done) => document.addEventListener("DOMContentLoaded", done, { once: true }));
  }

  chrome.runtime.onMessage.addListener((message, _sender, reply) => {
    if (message?.type === "toggle-panel") {
      setOpen(!ui.open);
      reply(true);
    } else if (message?.type === "changed") {
      // Panelin açık olup olmadığı sekmeye özeldir; diğer ayarlar ve kayıtlar ortaktır.
      call("hello").then(async (next) => {
        if (ui.accepted && !next.accepted) { folders.clear(); chats.clear(); seen.clear(); sheet = null; }
        ui = { ...next, open: ui.open };
        intro.replaceChildren();
        if (ui.open && ui.accepted) await sync();
        else render();
      }).catch(() => {});
    }
  });
  document.documentElement.append(host);
  trackNavigation();
  root.classList.toggle("dark", isDark());
  if (ui.open) setOpen(true);
  else render();

  const timer = setInterval(() => {
    // Eklenti güncellenince ya da kaldırılınca eski panel sayfada asılı kalmasın.
    if (!chrome.runtime?.id) {
      clearInterval(timer);
      host.remove();
      return;
    }
    // Site sayfayı baştan çizerse panel yerinden düşebilir.
    if (!host.isConnected) document.documentElement.append(host);
    trackNavigation();
    if (ui.open && ui.accepted && !document.hidden && scan()) render();
  }, 1000);
})();
