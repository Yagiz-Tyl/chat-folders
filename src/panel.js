(async () => {
  const { SITES, COLORS, folders, chats, chatKey, lower, clean, parseChatUrl, call } = SK;
  const site = SK.siteForHost(location.host);
  if (!site || window.top !== window) return;

  const MAX_BACKUP_BYTES = 5 * 1024 * 1024;
  const ICONS = {
    folder: "M1.5 4.2c0-.8.6-1.4 1.4-1.4h3.3c.4 0 .7.2 1 .4l1 1.1h4.9c.8 0 1.4.6 1.4 1.4v6.1c0 .8-.6 1.4-1.4 1.4H2.9c-.8 0-1.4-.6-1.4-1.4z",
    close: "M4 4l8 8M12 4l-8 8",
    chevron: "M6 3l5 5-5 5",
    more: "M3.5 8h.01M8 8h.01M12.5 8h.01",
    check: "M3 8.5l3.2 3.2L13 4.8",
    plus: "M8 3v10M3 8h10",
  };

  // ---- Durum ----
  const seen = new Map(); // düğmeyle getirilen sohbetler (yalnızca bellekte)
  const collapsed = new Set();
  const activeTags = new Set();
  let ui = { open: false, accepted: false, tabHidden: false, shortcut: "" };
  let view = "folders"; // "folders" | "loose"
  let sheet = null; // { kind: "chat", chat } | { kind: "folder", id, confirm } | { kind: "menu", confirm }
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
      else if (adding) { adding = false; render(); focus("new-folder-button"); }
      else setOpen(false);
    } else if (event.key === "Tab" && sheet) {
      // Alt pencere açıkken odak onun içinde dolaşır.
      const items = [...sheetBox.querySelectorAll("button, input, a")];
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
      await SK.reload();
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
    toast(folder ? `“${short(name(chat))}” ${folder.name} klasörüne kondu.` : `“${short(name(chat))}” klasörden çıkarıldı.`, "Geri al", undo);
  }

  async function createFolder(text, chat) {
    const id = await run("createFolder", { name: text });
    if (!id) return;
    if (chat) {
      closeSheet();
      await place(chat, id);
    } else {
      adding = false;
      render();
      focus("new-folder-button");
    }
  }

  async function deleteFolder(folder) {
    closeSheet();
    const removed = await run("deleteFolder", { id: folder.id });
    if (removed) toast(`${folder.name} klasörü silindi. Sohbetlerin sitede duruyor.`, "Geri al", () => run("put", removed));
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

  function chatSheet({ chat }) {
    const saved = chats.get(chatKey(chat));
    const tags = saved?.tags ?? [];
    const setTags = (next) => run("saveChat", { chat, patch: { tags: next } });
    const list = sortedFolders();
    return [
      sheetHead(name(chat)),
      h("div", null,
        h("h3", null, list.length ? "Hangi klasöre?" : "İlk klasörünü oluştur"),
        list.length > 0 && h("div", { class: "options" }, list.map((f, i) => {
          const chosen = saved?.folderId === f.id;
          return h("button", {
            type: "button", class: "option", "aria-pressed": String(chosen), "data-first": i === 0,
            onclick: () => { closeSheet(); if (!chosen) place(chat, f.id); },
          }, folderIcon(f), h("span", { class: "cut" }, f.name), chosen && icon("check"));
        })),
        textForm({
          placeholder: "Yeni klasör adı", action: "Oluştur ve koy", focusKey: "sheet-folder",
          submit: (text) => createFolder(text, chat),
        }),
      ),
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
      saved?.folderId && button("Klasörden çıkar", () => { closeSheet(); place(chat, null); }),
    ];
  }

  function folderSheet({ id, confirm }) {
    const folder = folders.get(id);
    if (!folder) return [sheetHead("Bu klasör artık yok")];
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
  const sortedFolders = () => [...folders.values()].sort((a, b) => a.name.localeCompare(b.name, "tr"));
  const byTitle = (a, b) => a.title.localeCompare(b.title, "tr");

  function looseChats() {
    const saved = [...chats.values()].filter((c) => !c.folderId).sort(byTitle);
    return [...[...seen.values()].filter((c) => !chats.has(chatKey(c))), ...saved];
  }

  function matches(chat) {
    const tags = (chat.tags ?? []).map(lower);
    if (![...activeTags].every((tag) => tags.includes(tag))) return false;
    const folder = folders.get(chat.folderId)?.name ?? "";
    return !query || lower(`${chat.title} ${tags.join(" ")} ${folder}`).includes(lower(query));
  }

  function chatRow(chat, { showFolder } = {}) {
    const key = chatKey(chat);
    const title = name(chat);
    const folder = folders.get(chat.folderId);
    const other = chat.site !== site;
    const meta = [
      showFolder && folder && h("span", { class: "place" }, folderIcon(folder), folder.name),
      other && h("span", null, SITES[chat.site].label),
      chat.tags?.length > 0 && h("span", { class: "cut" }, chat.tags.map((t) => `#${t}`).join(" ")),
    ].filter(Boolean);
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

  function folderGroup(folder) {
    const list = [...chats.values()].filter((c) => c.folderId === folder.id).sort(byTitle);
    const expanded = !collapsed.has(folder.id);
    return h("section", { class: "group", "data-folder": folder.id },
      h("div", { class: "head" },
        h("button", {
          type: "button", class: "fold", "aria-expanded": String(expanded), "data-focus": `fold:${folder.id}`,
          onclick: () => {
            expanded ? collapsed.add(folder.id) : collapsed.delete(folder.id);
            render();
          },
        }, folderIcon(folder), h("span", { class: "cut" }, folder.name), h("span", { class: "count" }, String(list.length)), icon("chevron")),
        iconButton("more", `Klasörü düzenle: ${folder.name}`, () => openSheet({ kind: "folder", id: folder.id }), `folder:${folder.id}`)),
      expanded && (list.length ? h("ul", null, list.map((c) => chatRow(c))) : h("p", { class: "none" }, "Bu klasör boş.")),
    );
  }

  function foldersView() {
    if (!folders.size) {
      return h("div", { class: "guide" },
        h("h2", null, "İlk klasörünü oluştur"),
        h("p", { class: "soft" }, "Birini seç ya da kendi adını yaz."),
        h("div", { class: "chips" }, ["İş", "Okul", "Kişisel"].map((text) =>
          h("button", { type: "button", class: "chip", onclick: () => createFolder(text) }, icon("plus"), text))),
        textForm({ placeholder: "Klasör adı", action: "Oluştur", focusKey: "new-folder", submit: createFolder }));
    }
    return h("div", null,
      sortedFolders().map(folderGroup),
      h("div", { class: "add" }, adding
        ? textForm({ placeholder: "Klasör adı", action: "Oluştur", focusKey: "new-folder", submit: createFolder })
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
    return h("div", null,
      list.length
        ? h("ul", null, list.map((c) => chatRow(c)))
        : h("p", { class: "guide" }, "Getirdiğin bütün sohbetler klasörlerde."),
      h("div", { class: "guide" },
        button(seen.size ? "Listeyi yenile" : "Sohbetlerimi getir", listPage, "wide", "list"),
        h("p", { class: "soft" }, "Eski sohbetlerin eksikse sitenin sohbet listesini aşağı kaydır, sonra yenile.")));
  }

  function resultsView() {
    const list = [...looseChats(), ...[...chats.values()].filter((c) => c.folderId).sort(byTitle)].filter(matches);
    return h("div", { style: "padding-top:10px" }, list.length
      ? h("ul", null, list.map((c) => chatRow(c, { showFolder: true })))
      : h("p", { class: "guide soft" }, "Eşleşen sohbet yok. Başka bir kelime dene."));
  }

  function nowBox() {
    if (!current) return h("p", { class: "now" }, "Bir sohbet açtığında buradan klasöre koyabilirsin.");
    const saved = chats.get(chatKey(current));
    const folder = folders.get(saved?.folderId);
    const edit = () => openSheet({ kind: "chat", chat: current });
    return h("div", { class: "now" },
      h("div", null, h("div", { class: "soft" }, "Açık sohbet"), h("div", { class: "title" }, name(current))),
      folder
        ? h("div", { class: "line" }, h("span", { class: "place" }, folderIcon(folder), h("span", { class: "cut" }, folder.name)),
            button("Değiştir", edit, "small", "now"))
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
  const file = h("input", { type: "file", accept: "application/json,.json", hidden: true, onchange: importBackup });
  const main = h("div", null, nowSlot, searchBox, listSlot);
  const intro = h("div", { class: "guide", hidden: true });
  const menuButton = iconButton("more", "Ayarlar ve veriler", () => openSheet({ kind: "menu" }), "menu");
  const panel = h("aside", { class: "panel", "aria-label": "Sohbet Klasörleri", hidden: true },
    h("header", null, h("h1", null, "Sohbet Klasörleri"), menuButton, iconButton("close", "Paneli kapat", () => setOpen(false))),
    h("div", { class: "body" }, intro, main),
    shade, sheetBox, toastBox, file);
  root.append(edge, note, panel);
  shadow.append(root);

  // Mağaza kuralı: neyin saklandığı, kayıt başlamadan önce panelde anlatılır ve onaylanır.
  function renderIntro() {
    const steps = ["Bir sohbet aç ya da sohbetlerini listeye getir.", "“Klasöre koy”a basıp klasörü seç.", "Sohbetlerini burada klasör klasör bul."];
    intro.replaceChildren(
      h("h2", null, "Sohbetlerini klasörlere ayır"),
      h("ol", { class: "steps", style: "list-style:none;margin:0;padding:0" }, steps.map((text, i) => h("li", null, h("b", null, String(i + 1)), text))),
      h("h2", null, "Hangi bilgilerin saklanıyor?"),
      h("p", null, "Klasöre koyduğun ya da etiketlediğin sohbetlerin kimliği, başlığı, klasörü ve etiketleri. Yalnızca panelde düzenlemek için, bu tarayıcıda şifreli saklanır."),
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
          button("Yeniden dene", sync), button("Ayarlar ve veriler", () => openSheet({ kind: "menu" })));
      } else intro.replaceChildren();
      nowSlot.replaceChildren(nowBox());
      renderSearch();
      renderList();
      const content = sheet && { chat: chatSheet, folder: folderSheet, menu: menuSheet }[sheet.kind](sheet);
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
    listSlot.replaceChildren(
      h("div", { class: "tabs", role: "tablist" }, tab("folders", "Klasörler", folders.size), tab("loose", "Klasörsüz sohbetler", loose)),
      view === "folders" ? foldersView() : looseView());
  }

  function showView(next) {
    view = next;
    render();
  }

  function onSearch() {
    query = search.value.trim();
    renderList();
  }

  // Yeniden çizimde odak ve yarım yazılmış metin kaybolmasın.
  function keepFocus(draw) {
    const inputs = () => [...shadow.querySelectorAll("input[data-focus]")];
    const values = new Map(inputs().map((el) => [el.dataset.focus, el.value]));
    const active = shadow.activeElement?.dataset?.focus;
    const caret = shadow.activeElement?.selectionStart;
    draw();
    for (const el of inputs()) if (values.has(el.dataset.focus)) el.value = values.get(el.dataset.focus);
    if (active) focus(active, caret);
  }

  function focus(key, caret) {
    const el = [...shadow.querySelectorAll("[data-focus]")].find((e) => e.dataset.focus === key);
    if (!el || el === shadow.activeElement) return;
    el.focus();
    if (typeof caret === "number" && el.tagName === "INPUT") el.setSelectionRange(caret, caret);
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
    const picked = file.files[0];
    if (!picked) return;
    try {
      if (picked.size > MAX_BACKUP_BYTES) throw new Error("Dosya çok büyük. Yedek en fazla 5 MB olabilir.");
      const count = await run("put", SK.parseBackup(await picked.text()));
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
    ui.accepted = false;
    intro.replaceChildren();
    sheetBox.hidden = shade.hidden = true;
    render();
    toast("Eklentideki bütün veriler silindi.");
  }

  function onDrag(event) {
    const section = shadow.elementFromPoint(event.clientX, event.clientY)?.closest("section[data-folder]");
    for (const el of shadow.querySelectorAll(".group.over")) if (el !== section) el.classList.remove("over");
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
