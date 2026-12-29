// Everything specific to a site is in this file. If a site changes its pages, only this needs updating.
(() => {
  const THREAD = /^chan_[A-Za-z0-9]{8,64}\/cmsg_[A-Za-z0-9]{8,96}$/;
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
      projectPath: /^\/g\/(g-p-[0-9a-f]+)/i, // on the project's page and on its chats
    },
    claude: {
      label: "Claude",
      host: "claude.ai",
      path: new RegExp(`^/chat/(${UUID})/?$`, "i"),
      // Newer projects: /code/project/<project>?thread=<thread>. Such a chat's id here is
      // "<project>/<thread>", because its address needs both.
      project: /^\/code\/project\/(chan_[A-Za-z0-9]+)\/?$/,
      url: (id) => (THREAD.test(id) ? `https://claude.ai/code/project/${id.replace("/", "?thread=")}` : `https://claude.ai/chat/${id}`),
      linkSelector: 'a[href*="/chat/"], a[href*="thread=cmsg_"]',
      titleSelector: null,
      titleSuffix: /\s*[-–|]\s*Claude(?: Code| Cowork)?\s*$/i,
      listPage: new RegExp(`^/(?:recents|project/${UUID})/?$`, "i"),
      projectPath: new RegExp(`^/(?:code/project/(?=chan_)|project/)([\\w-]+)/?$`),
    },
  };

  const GENERIC_TITLES = /^(chatgpt.*|claude|new chat|yeni sohbet|untitled|adsız)$/i;

  const clean = (text) => (text || "").replace(/\s+/g, " ").trim().slice(0, 300);

  function siteForHost(host) {
    return Object.keys(SITES).find((key) => SITES[key].host === host) || null;
  }

  // The id in the form we store, or null if it is not a chat of that site. Thread ids are
  // case-sensitive.
  function chatId(site, id) {
    if (typeof id !== "string") return null;
    if (new RegExp(`^${UUID}$`, "i").test(id)) return id.toLowerCase();
    return SITES[site].project && THREAD.test(id) ? id : null;
  }

  const isThread = ({ id }) => THREAD.test(id);

  // Turns an address into { site, id }, or null if it is not a chat.
  function parseChatUrl(href, base) {
    let url;
    try {
      url = new URL(href, base);
    } catch {
      return null;
    }
    const site = url.protocol === "https:" ? siteForHost(url.host) : null;
    if (!site) return null;
    const chat = url.pathname.match(SITES[site].path);
    const project = SITES[site].project?.exec(url.pathname);
    const id = chatId(site, chat ? chat[1] : project && `${project[1]}/${url.searchParams.get("thread")}`);
    return id && { site, id };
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

  // Which project an address belongs to, or null.
  function projectOf(site, href = location.href) {
    return new URL(href).pathname.match(SITES[site].projectPath)?.[1] ?? null;
  }

  // Its name, from the tab title. Only on the project's page: elsewhere the title is a chat's.
  function projectName(site) {
    if (!inProject(site) && !SITES[site].listPage?.test(location.pathname)) return "";
    const title = clean(document.title.replace(SITES[site].titleSuffix, "").replace(/^ChatGPT\s*[-–|]\s*/, ""));
    return GENERIC_TITLES.test(title) ? "" : title;
  }

  // Whether a newer Claude project is open.
  const inProject = (site) => Boolean(SITES[site].project?.test(location.pathname));

  // Links in the site's own chat lists: the sidebar, plus the whole page where the page
  // itself is a list (listPage: recent chats, a project). Links inside messages don't
  // count, because their text is not the chat's title. A newer project shows its messages
  // and its threads on one page; there, links that run along with text are left out.
  // On a project's page, its own chats are marked with "project".
  function visibleChats(site) {
    const { linkSelector, listPage } = SITES[site];
    const newer = inProject(site);
    const wholePage = newer || listPage?.test(location.pathname);
    const project = projectOf(site);
    const found = new Map();
    for (const link of document.querySelectorAll(linkSelector)) {
      const inList = link.closest("nav, aside, [role=navigation], [role=complementary]");
      if (!inList && (!wholePage || (newer && getComputedStyle(link).display === "inline"))) continue;
      const ref = parseChatUrl(link.href);
      if (!ref || ref.site !== site) continue;
      const title = linkTitle(link, site);
      if (!title) continue;
      const own = project && (projectOf(site, link.href) === project || (!newer && !inList) || found.get(ref.id)?.project);
      found.set(ref.id, { ...ref, title, ...(own && { project }) });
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

  // In a newer project the tab shows the project's name. The open thread's name is in the
  // heading next to the "back" button of its pane; "" if there is no such heading.
  function threadTitle() {
    const project = projectName("claude");
    for (const button of document.querySelectorAll("button[aria-label], a[aria-label]")) {
      if (!/\b(back|geri)\b/i.test(button.getAttribute("aria-label"))) continue;
      for (let box = button.parentElement, level = 0; box && level < 3; box = box.parentElement, level++) {
        const text = box.innerText.replace(button.innerText, "").split("\n").map(clean).find(Boolean);
        if (text === project) break; // the project's own heading
        if (text) return text;
      }
    }
    return "";
  }

  function documentTitle(site) {
    const title = clean(document.title.replace(SITES[site].titleSuffix, ""));
    return GENERIC_TITLES.test(title) ? "" : title;
  }

  globalThis.SK = Object.assign(globalThis.SK || {}, {
    SITES, UUID, clean, chatId, isThread, inProject, projectOf, projectName, siteForHost, parseChatUrl, visibleChats, draggedTitle, documentTitle, threadTitle,
  });
})();
