// Everything specific to a site is in this file. If a site changes its pages, only this needs updating.
(() => {
  const UUID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";

  const SITES = {
    chatgpt: {
      label: "ChatGPT",
      host: "chatgpt.com",
      // /c/<id>, and /g/<gpt or project>/c/<id>. The temporary "WEB:" and "local-chatgpt:"
      // ids of new chats are left out on purpose.
      path: new RegExp(`^(?:/g/[^/]+)?/c/(${UUID})/?$`, "i"),
      url: (id) => `https://chatgpt.com/c/${id}`,
      linkSelector: 'a[href*="/c/"]',
      titleSelector: '[data-thread-title="true"]',
      titleSuffix: /\s*[-–|]\s*ChatGPT\s*$/i,
      listPage: /^\/g\/[^/]+\/project\/?$/,
    },
    claude: {
      label: "Claude",
      host: "claude.ai",
      path: new RegExp(`^/chat/(${UUID})/?$`, "i"),
      url: (id) => `https://claude.ai/chat/${id}`,
      linkSelector: 'a[href*="/chat/"]',
      titleSelector: null,
      titleSuffix: /\s*[-–|]\s*Claude\s*$/i,
      listPage: new RegExp(`^/(?:recents|project/${UUID})/?$`, "i"),
    },
  };

  const GENERIC_TITLES = /^(chatgpt.*|claude|new chat|yeni sohbet|untitled|adsız)$/i;

  const clean = (text) => (text || "").replace(/\s+/g, " ").trim().slice(0, 300);

  function siteForHost(host) {
    return Object.keys(SITES).find((key) => SITES[key].host === host) || null;
  }

  // Turns an address into { site, id }, or null if it is not a chat.
  function parseChatUrl(href, base) {
    let url;
    try {
      url = new URL(href, base);
    } catch {
      return null;
    }
    const site = url.protocol === "https:" ? siteForHost(url.host) : null;
    const match = site && url.pathname.match(SITES[site].path);
    return match ? { site, id: match[1].toLowerCase() } : null;
  }

  function firstText(node) {
    const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      const text = clean(walker.currentNode.data);
      if (text) return text;
    }
    return "";
  }

  // The first text in a row is the title. Extras such as "Includes an artifact" can follow it.
  function linkTitle(link, site) {
    const { titleSelector } = SITES[site];
    const marked = titleSelector && link.querySelector(titleSelector);
    return clean(marked?.textContent) || firstText(link) || clean(link.getAttribute("aria-label"));
  }

  // Links in the site's own chat lists: the sidebar, plus the whole page where the page
  // itself is a list (listPage: recent chats, a project). Links inside messages don't
  // count, because their text is not the chat's title.
  function visibleChats(site) {
    const { linkSelector, listPage } = SITES[site];
    const wholePage = listPage?.test(location.pathname);
    const found = new Map();
    for (const link of document.querySelectorAll(linkSelector)) {
      if (!wholePage && !link.closest("nav, aside, [role=navigation], [role=complementary]")) continue;
      const ref = parseChatUrl(link.href);
      if (!ref || ref.site !== site || found.has(ref.id)) continue;
      const title = linkTitle(link, site);
      if (title) found.set(ref.id, { ...ref, title });
    }
    return [...found.values()];
  }

  function draggedTitle(dataTransfer) {
    const html = dataTransfer.getData("text/html");
    if (!html) return "";
    // Scripts and images don't run in a DOMParser document; only its text is used.
    const link = new DOMParser().parseFromString(html, "text/html").querySelector("a");
    return link ? firstText(link) : "";
  }

  function documentTitle(site) {
    const title = clean(document.title.replace(SITES[site].titleSuffix, ""));
    return GENERIC_TITLES.test(title) ? "" : title;
  }

  globalThis.SK = Object.assign(globalThis.SK || {}, {
    SITES, UUID, clean, siteForHost, parseChatUrl, visibleChats, draggedTitle, documentTitle,
  });
})();
