// Klasör ve sohbet kayıtlarının biçimi. Hem panel hem arka plan kullanır.
(() => {
  const { SITES, UUID, clean } = SK;
  const COLORS = ["#d1495b", "#d97b29", "#b8960c", "#3f9142", "#1f8a8a", "#3b76d1", "#7d5fd3", "#b0508f"];
  const ID = new RegExp(`^${UUID}$`, "i");

  const lower = (text) => text.toLocaleLowerCase("tr");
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
    return { id: f.id, name, color, createdAt: Number(f.createdAt) || Date.now() };
  }

  // Klasörü de etiketi de olmayan sohbet saklanmaz; onun için de null döner.
  function cleanChat(c, hasFolder) {
    if (typeof c?.site !== "string" || !Object.hasOwn(SITES, c.site) || !ID.test(c.id)) return null;
    const chat = {
      site: c.site,
      id: c.id.toLowerCase(),
      title: clean(String(c.title ?? "")),
      folderId: hasFolder(c.folderId) ? c.folderId : null,
      tags: cleanTags(c.tags),
    };
    return chat.folderId || chat.tags.length ? chat : null;
  }

  Object.assign(SK, { COLORS, lower, chatKey, cleanTags, cleanFolder, cleanChat });
})();
