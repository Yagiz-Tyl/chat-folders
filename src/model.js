// Klasör ve sohbet kayıtlarının biçimi. Hem panel hem arka plan kullanır.
(() => {
  const { SITES, UUID, clean } = SK;
  const COLORS = ["#d1495b", "#d97b29", "#b8960c", "#3f9142", "#1f8a8a", "#3b76d1", "#7d5fd3", "#b0508f"];
  const ID = new RegExp(`^${UUID}$`, "i");

  // Karşılaştırma için: "AI" ile "ai", "İZMİR" ile "izmir" aynı sayılır. Türkçe kural tek
  // başına yetmez, çünkü İngilizce başlıklardaki büyük I'yı "ı" yapar.
  const lower = (text) => text.normalize("NFC").toLocaleLowerCase("tr").replaceAll("ı", "i");
  // Arama için ayrıca işaretleri de atar: "ozvektor" yazınca "Özvektör" bulunur.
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

  // Geçersiz kayıtta null döner.
  function cleanFolder(f) {
    const name = clean(String(f?.name ?? "")).slice(0, 80);
    if (!ID.test(f?.id) || !name) return null;
    const color = COLORS.includes(f.color) ? f.color : COLORS[0];
    const parentId = ID.test(f.parentId) && f.parentId !== f.id ? f.parentId : null;
    return { id: f.id, name, color, parentId, createdAt: Number(f.createdAt) || Date.now() };
  }

  // Klasörler en çok iki kat olur: üst klasör ve alt klasör. Üstü olmayan, kendisi
  // alt klasör olan ya da döngü kuran bağlar koparılır; klasör en üste çıkar.
  function fixParents(folders) {
    for (const [id, f] of folders) {
      if (!f.parentId) continue;
      const parent = folders.get(f.parentId);
      if (!parent || parent.parentId) folders.set(id, { ...f, parentId: null });
    }
  }

  // Klasörü ve etiketi olmayan, sabitlenmemiş sohbet saklanmaz; onun için de null döner.
  function cleanChat(c, hasFolder) {
    if (typeof c?.site !== "string" || !Object.hasOwn(SITES, c.site) || !ID.test(c.id)) return null;
    const chat = {
      site: c.site,
      id: c.id.toLowerCase(),
      title: clean(String(c.title ?? "")),
      folderId: hasFolder(c.folderId) ? c.folderId : null,
      tags: cleanTags(c.tags),
      pinned: c.pinned === true,
    };
    return chat.folderId || chat.tags.length || chat.pinned ? chat : null;
  }

  // ---- Klasör önerisi ----
  // Başlıktaki kelimeleri, klasör adları ve klasörlerdeki başlıklarla karşılaştırır.
  // Türkçe ekler ("rapor", "raporu") aynı sayılsın diye kelimelerin ilk 5 harfine bakar.
  const COMMON = new Set(["nasıl", "nedir", "neden", "hangi", "için", "daha", "olan", "olarak", "yeni", "sohbet", "about", "with", "what", "from", "your", "this", "that", "help", "chat"].map(plainText));
  const stems = (text) => new Set(
    (plainText(text).match(/[\p{L}\p{N}]{4,}/gu) || []).filter((word) => !COMMON.has(word)).map((word) => word.slice(0, 5)),
  );

  function suggestionIndex(folders, chats) {
    const index = new Map(); // kök -> Map(klasör -> puan)
    const add = (stem, id, points, max) => {
      if (!index.has(stem)) index.set(stem, new Map());
      const scores = index.get(stem);
      scores.set(id, Math.min((scores.get(id) || 0) + points, max));
    };
    for (const chat of chats) if (chat.folderId) for (const stem of stems(chat.title)) add(stem, chat.folderId, 1, 3);
    for (const folder of folders) for (const stem of stems(folder.name)) add(stem, folder.id, 3, 6);
    return index;
  }

  // Yeterince güçlü ve tek bir aday yoksa null döner.
  function suggestFolder(index, title) {
    const totals = new Map();
    for (const stem of stems(title)) {
      const scores = index.get(stem);
      if (scores) for (const [id, points] of scores) totals.set(id, (totals.get(id) || 0) + points / scores.size);
    }
    const [best, second] = [...totals].sort((a, b) => b[1] - a[1]);
    return best && best[1] >= 2 && best[1] > (second?.[1] ?? 0) ? best[0] : null;
  }

  Object.assign(SK, { COLORS, lower, plainText, chatKey, cleanTags, cleanFolder, cleanChat, fixParents, suggestionIndex, suggestFolder });
})();
