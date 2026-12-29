// Opens the extension in real Chrome, on sample pages that stand in for claude.ai and chatgpt.com.
// Every request is answered here; nothing ever connects to the real sites.
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const require = createRequire(process.env.PLAYWRIGHT_FROM || import.meta.url);
const { chromium } = require("playwright");
export const EXTENSION = process.env.EXTENSION || fileURLToPath(new URL("..", import.meta.url));

export const id = (n) => `${String(n).padStart(8, "0")}-1111-4222-8333-444444444444`;
const escape = (text) => text.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);

export const thread = (project, n) => `chan_${project}/cmsg_${project}Thread${n}x`;

// Claude's newer projects: messages on the left, threads on the right. In "LinksDemo" the
// threads are links and an open thread has a labelled back button; in "PlainDemo" neither is so.
function projectPage(url, titles, project) {
  const plain = project === "PlainDemo";
  const href = (n) => `/code/project/chan_${project}?thread=${thread(project, n).split("/")[1]}`;
  const open = url.searchParams.get("thread")?.match(/Thread(\d+)x$/)?.[1];
  const row = (title, n) => (plain ? `<button>${escape(title)}</button>` : `<a href="${href(n)}" style="display:flex"><span>${escape(title)}</span><span>Working on it</span></a>`);
  const pane = open === undefined
    ? titles.map(row).join("")
    : `<div><div><button ${plain ? "" : 'aria-label="Back to threads"'}><svg></svg></button></div><div>${escape(titles[open])}</div></div><p>First message of the thread</p>`;
  return `<!doctype html><title>Big project - Claude Code</title><body style="margin:0;background:#fff"><nav><a href="/chat/${id(90)}">Ordinary chat</a></nav>
    <header><button aria-label="Back to projects"><svg></svg></button><h1>Big project</h1></header><main><p>Done in <a href="${href(0)}">my draft</a>.</p></main><section>${pane}</section>`;
}

// Sidebar on every page. A project's page lists its chats in the middle instead, with a
// line of preview text. Other pages have a message containing a link to some chat.
function sitePage(url, titles) {
  const claude = url.host === "claude.ai";
  const project = url.pathname.match(/^\/code\/project\/chan_(\w+)$/)?.[1];
  if (project) return projectPage(url, titles, project);
  if (/^\/project\/|\/project$/.test(url.pathname)) {
    const base = claude ? "/chat/" : url.pathname.replace(/project$/, "c/");
    const side = [90, 91].map((n) => `<a href="${claude ? "/chat/" : "/c/"}${id(n)}">Ordinary chat ${n}</a>`).join("") + `<a href="${base}${id(0)}">${escape(titles[0] ?? "")}</a>`;
    const list = titles.map((title, n) => `<li><a href="${base}${id(n)}"><div>${escape(title)}</div><div>Preview of a message</div></a></li>`).join("");
    return `<!doctype html><title>${claude ? "Thesis - Claude" : "ChatGPT - Thesis"}</title><body style="margin:0;background:#fff"><nav>${side}</nav><main><ul>${list}</ul></main>`;
  }
  const links = titles.map((title, n) => claude
    ? `<a href="/chat/${id(n)}"><span>${escape(title)}</span></a>`
    : `<a href="/c/${id(n)}"><span data-thread-title="true">${escape(title)}</span></a>`).join("");
  const open = titles[Number(url.pathname.match(/\/(?:chat|c)\/(\d{8})/)?.[1])];
  const brand = claude ? "Claude" : "ChatGPT";
  return `<!doctype html><title>${escape(open ? `${open} - ${brand}` : brand)}</title>
    <body style="margin:0;background:#fff"><nav style="width:240px;display:grid">${links}</nav><main><p>See <a href="${claude ? "/chat/" : "/c/"}${id(777)}">this link in a message</a></p></main>
    <script>window.leaks=[];for(const t of ["keydown","keyup","input","paste","dragstart","drop"])addEventListener(t,e=>{if(e.target.id==="sohbet-klasorleri")leaks.push(t)},true)</script>`;
}

// lang: "en" or "tr" picks the panel's language; left out, nothing was chosen yet.
// browserLang: the language of Chrome itself.
export async function launch({ lang, browserLang = "en", titles = [], width = 1280, height = 800, colorScheme = "light" } = {}) {
  const context = await chromium.launchPersistentContext("", {
    headless: true, channel: "chromium", executablePath: process.env.CHROME || undefined,
    viewport: { width, height }, colorScheme, acceptDownloads: true,
    env: { ...process.env, LANGUAGE: browserLang },
    args: [`--lang=${browserLang}`, "--no-sandbox", "--no-proxy-server", "--host-resolver-rules=MAP * ~NOTFOUND", `--disable-extensions-except=${EXTENSION}`, `--load-extension=${EXTENSION}`],
  });
  const outside = [];
  await context.route(/^https?:/, (route) => {
    const url = new URL(route.request().url());
    if (["claude.ai", "chatgpt.com"].includes(url.host) && route.request().isNavigationRequest()) {
      return route.fulfill({ contentType: "text/html; charset=utf-8", body: sitePage(url, titles) });
    }
    if (url.pathname !== "/favicon.ico") outside.push(url.href);
    return route.abort();
  });
  const worker = context.serviceWorkers()[0] || await context.waitForEvent("serviceworker");
  if (lang) await worker.evaluate((value) => actions.setLang({ lang: value }), lang);
  return { context, worker, outside, titles, close: () => context.close() };
}

// The panel is in a closed shadow tree; tests reach it only through the debugging channel.
export async function openTab({ context }, url = "https://claude.ai/new") {
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto(url);
  const cdp = await context.newCDPSession(page);

  async function shadow() {
    const { root } = await cdp.send("DOM.getDocument", { depth: -1, pierce: true });
    const find = (node) => {
      if (node.attributes?.includes("sohbet-klasorleri")) return node.shadowRoots?.[0];
      for (const child of node.children || []) { const hit = find(child); if (hit) return hit; }
    };
    const hit = find(root);
    if (!hit) throw new Error("The panel is not on the page.");
    return (await cdp.send("DOM.resolveNode", { backendNodeId: hit.backendNodeId })).object.objectId;
  }

  async function ask(fn, ...args) {
    const { result, exceptionDetails } = await cdp.send("Runtime.callFunctionOn", {
      objectId: await shadow(), returnByValue: true, awaitPromise: true, arguments: args.map((value) => ({ value })),
      functionDeclaration: `function (...args) {
        const all = (q) => [...this.querySelectorAll(q)].filter((e) => e.getClientRects().length);
        const label = (e) => e.getAttribute("aria-label") || e.textContent.trim().replace(/\\s+/g, " ");
        const byLabel = (t) => { const open = all(".sheet").length > 0; const list = all("button, a, input, select, label").filter((e) => !open || e.closest(".sheet, .toast")); return list.find((e) => label(e) === t || e.textContent.trim() === t) || list.find((e) => label(e).startsWith(t)); };
        return (${fn}).call(this, { all, label, byLabel, root: this }, ...args); }`,
    });
    if (exceptionDetails) throw new Error(exceptionDetails.exception?.description || exceptionDetails.text);
    return result.value;
  }

  async function until(check, what = "condition", ms = 5000) {
    const end = Date.now() + ms;
    for (;;) {
      const value = await Promise.resolve().then(check).catch(() => false);
      if (value) return value;
      if (Date.now() > end) throw new Error(`Did not happen: ${what}`);
      await page.waitForTimeout(40);
    }
  }

  // A real mouse click: the test fails if the element is hidden or covered.
  async function click(text) {
    const point = await until(() => ask(({ byLabel, root }, t) => {
      const e = byLabel(t);
      if (!e || e.disabled) return null;
      e.scrollIntoView({ block: "nearest" });
      const r = e.getBoundingClientRect(), x = r.x + r.width / 2, y = r.y + r.height / 2;
      const top = root.elementFromPoint(x, y);
      return top && (e.contains(top) || top.contains(e)) ? { x, y } : null;
    }, text), `“${text}” can be clicked`);
    await page.mouse.click(point.x, point.y);
    await page.waitForTimeout(60);
  }

  async function fill(label, text, submit = true) {
    await click(label);
    await page.keyboard.press("ControlOrMeta+a");
    await page.keyboard.type(text);
    if (submit) await page.keyboard.press("Enter");
    await page.waitForTimeout(80);
  }

  const text = () => ask(({ root }) => [...root.querySelectorAll(".root > *")].filter((e) => e.getClientRects().length).map((e) => e.innerText).join("\n"));
  const rows = () => ask(({ all }) => all(".row a, .row label").map((e) => e.textContent.trim()));
  const sees = (part) => until(async () => (await text()).includes(part), `“${part}” on screen`);
  const focused = () => ask(({ root, label }) => (root.activeElement ? label(root.activeElement) || root.activeElement.placeholder : null));

  return { page, errors, ask, until, click, fill, text, rows, sees, focused, leaks: () => page.evaluate(() => window.leaks) };
}

// Writes data straight to the background (for upgrade and large data tests).
export const seed = ({ worker }, data) => worker.evaluate(async (d) => {
  await actions.accept();
  return mutate("put", d);
}, data);
export const saved = ({ worker }) => worker.evaluate(() => actions.read());
