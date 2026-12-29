// The shape of folder and chat records. Used by both the panel and the background.
(() => {
  const { SITES, UUID, clean, chatId } = SK;
  const COLORS = ["#d1495b", "#d97b29", "#b8960c", "#3f9142", "#1f8a8a", "#3b76d1", "#7d5fd3", "#b0508f"];
  const ID = new RegExp(`^${UUID}$`, "i");

  // For comparing: "AI" equals "ai", and "İZMİR" equals "izmir". The Turkish rule alone is
  // not enough, because it turns the capital I of English titles into "ı". This must not
  // depend on the panel's language: stored tags and folders are matched with it.
  const lower = (text) => text.normalize("NFC").toLocaleLowerCase("tr").replaceAll("ı", "i");
  // For searching, also drops accents: "ozvektor" finds "Özvektör".
  const plainText = (text) => lower(text).normalize("NFD").replace(/\p{M}/gu, "");
  const chatKey = ({ site, id }) => `${site}:${id}`;

  function cleanTags(tags) {
    const seen = new Map();
    for (const raw of Array.isArray(tags) ? tags : []) {
      const tag = clean(String(raw)).replace(/^#+\s*/, "").slice(0, 40);
      if (tag && !seen.has(lower(tag))) seen.set(lower(tag), tag);
    }
    return [...seen.values()];
  }

  // Returns null for an invalid record.
  function cleanFolder(f) {
    const name = clean(String(f?.name ?? "")).slice(0, 80);
    if (!ID.test(f?.id) || !name) return null;
    const color = COLORS.includes(f.color) ? f.color : COLORS[0];
    const parentId = ID.test(f.parentId) && f.parentId !== f.id ? f.parentId : null;
    return { id: f.id, name, color, parentId, createdAt: Number(f.createdAt) || Date.now() };
  }

  // Folders go at most two levels deep. A link to a missing folder, to a subfolder or
  // back to itself is cut, and the folder moves to the top.
  function fixParents(folders) {
    for (const [id, f] of folders) {
      if (!f.parentId) continue;
      const parent = folders.get(f.parentId);
      if (!parent || parent.parentId) folders.set(id, { ...f, parentId: null });
    }
  }

  // A chat with no folder, tag or pin is not stored, so that returns null too.
  function cleanChat(c, hasFolder) {
    if (typeof c?.site !== "string" || !Object.hasOwn(SITES, c.site)) return null;
    const id = chatId(c.site, c.id);
    if (!id) return null;
    const chat = {
      site: c.site,
      id,
      title: clean(String(c.title ?? "")),
      folderId: hasFolder(c.folderId) ? c.folderId : null,
      tags: cleanTags(c.tags),
      pinned: c.pinned === true,
    };
    return chat.folderId || chat.tags.length || chat.pinned ? chat : null;
  }

  // ---- Folder suggestions ----
  // Compares the words of a title with folder names and with the titles already in folders.
  // Only the first 5 letters count, so "recipe" and "recipes" or "rapor" and "raporu" match.
  // Three-letter words ("SQL", "tax") count only when they are in a folder's name.
  const COMMON = new Set([
    "nasıl nedir neden hangi için daha olan olarak yeni sohbet bir ile ama çok var yok iki kaç",
    "about with what from your this that help chat when where which have make using into does need want best between",
    "the and for how are can you why who not new get use has was vs any all its out one two",
  ].join(" ").split(" ").map(plainText));
  const stems = (text, shortest = 4) => new Set(
    (plainText(text).match(/[\p{L}\p{N}]+/gu) || [])
      .filter((word) => word.length >= shortest && !COMMON.has(word)).map((word) => word.slice(0, 5)),
  );

  function suggestionIndex(folders, chats) {
    const index = new Map(); // stem -> Map(folder -> points)
    const add = (stem, id, points, max) => {
      if (!index.has(stem)) index.set(stem, new Map());
      const scores = index.get(stem);
      scores.set(id, Math.min((scores.get(id) || 0) + points, max));
    };
    for (const chat of chats) if (chat.folderId) for (const stem of stems(chat.title)) add(stem, chat.folderId, 1, 3);
    for (const folder of folders) for (const stem of stems(folder.name, 3)) add(stem, folder.id, 3, 6);
    return index;
  }

  // Returns null unless there is one candidate that is strong enough.
  function suggestFolder(index, title) {
    const totals = new Map();
    for (const stem of stems(title, 3)) {
      const scores = index.get(stem);
      if (scores) for (const [id, points] of scores) totals.set(id, (totals.get(id) || 0) + points / scores.size);
    }
    const [best, second] = [...totals].sort((a, b) => b[1] - a[1]);
    return best && best[1] >= 2 && best[1] > (second?.[1] ?? 0) ? best[0] : null;
  }

  Object.assign(SK, { COLORS, lower, plainText, chatKey, cleanTags, cleanFolder, cleanChat, fixParents, suggestionIndex, suggestFolder });
})();
