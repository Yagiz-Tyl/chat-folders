// Run: node --test tests/*.test.mjs   (needs Playwright and Chromium, see README)
// Scenarios use the Turkish panel unless they say lang: "en", so both languages are exercised.
import test from "node:test";
import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { launch, openTab, seed, saved, id, thread, EXTENSION } from "./browser.mjs";

const TITLES = ["Introduction to AI", "Özvektör nedir", "Fizik ödevi", "<img src=x onerror=window.pwn=1> İzmir gezisi", "INTERNET kurulumu"];
const folder = (n, name, more = {}) => ({ id: id(900 + n), name, color: "#3b76d1", parentId: null, createdAt: 1, ...more });
const chat = (n, title, more = {}) => ({ site: "claude", id: id(n), title, folderId: null, tags: [], pinned: false, ...more });

// Every test runs in its own clean browser profile.
const scenario = (name, options, run) => test(name, { timeout: 60000 }, async () => {
  const browser = await launch({ titles: TITLES, lang: "tr", ...options });
  try {
    await run(browser);
    assert.deepEqual(browser.outside, [], "a request went outside");
  } finally {
    await browser.close();
  }
});

scenario("first use: accept, folder, get chats, file, undo, encrypted data", {}, async (b) => {
  const t = await openTab(b);
  await t.click("Sohbet klasörlerini aç");
  await t.sees("Hangi bilgilerin saklanıyor?");
  assert.match(await b.worker.evaluate(() => mutate("createFolder", { name: "x" }).catch((e) => e.message)), /error\.consent/);
  await t.click("Kabul et ve başla");
  await t.click("Okul");
  await t.click("Klasörsüz sohbetler");
  assert.deepEqual(await t.rows(), [], "the list was read without the button");
  await t.click("Sohbetlerimi getir");
  assert.equal((await t.rows()).length, TITLES.length);
  await t.click("Klasöre koy: Özvektör nedir");
  await t.click("Okul");
  await t.sees("Okul klasörüne kondu");
  assert.equal((await saved(b)).chats.length, 1);
  assert.doesNotMatch(await b.worker.evaluate(async () => JSON.stringify(await store.get(null))), /Okul|zvekt/);
  await t.click("Geri al");
  await t.until(async () => (await saved(b)).chats.length === 0, "undo");
  assert.equal(await t.page.evaluate(() => window.pwn), undefined);
  assert.equal(await t.page.evaluate(() => document.querySelector("#sohbet-klasorleri").shadowRoot), null);
  assert.deepEqual(t.errors, []);
});

scenario("search: capital I and Turkish letters", {}, async (b) => {
  await seed(b, { folders: [folder(1, "Okul")], chats: TITLES.map((title, n) => chat(n, title, { folderId: id(901) })) });
  const t = await openTab(b);
  await t.click("Sohbet klasörlerini aç");
  const find = async (query) => { await t.fill("Sohbet ya da etiket ara", query, false); return (await t.rows()).map((r) => r.slice(0, 12)); };
  assert.deepEqual(await find("introduction"), ["Introduction"]);
  assert.deepEqual(await find("ai"), ["Introduction"]);
  assert.deepEqual(await find("internet"), ["INTERNET kur"]);
  assert.deepEqual(await find("ozvektor"), ["Özvektör ned"]);
  assert.deepEqual(await find("İZMİR"), ["<img src=x o"]);
  assert.deepEqual(await t.leaks(), []);
});

scenario("tags: AI and ai are the same tag", {}, async (b) => {
  await seed(b, { folders: [], chats: [chat(0, "A", { tags: ["AI", "ai", "Acil", "ACİL"] })] });
  assert.deepEqual((await saved(b)).chats[0].tags, ["AI", "Acil"]);
});

scenario("Escape clears the search first, then closes the panel", {}, async (b) => {
  await seed(b, { folders: [folder(1, "Okul")], chats: [chat(0, "Fizik", { folderId: id(901) })] });
  const t = await openTab(b);
  await t.click("Sohbet klasörlerini aç");
  await t.fill("Sohbet ya da etiket ara", "yok", false);
  await t.sees("Eşleşen sohbet yok");
  await t.page.keyboard.press("Escape");
  await t.sees("Klasörler");
  assert.doesNotMatch(await t.text(), /Eşleşen sohbet yok/);
  await t.page.keyboard.press("Escape");
  await t.until(async () => !(await t.text()).includes("Klasörler"), "panel closed");
});

scenario("keyboard: focus stays in the panel after filing a chat", {}, async (b) => {
  await seed(b, { folders: [folder(1, "Okul")], chats: [] });
  const t = await openTab(b);
  await t.click("Sohbet klasörlerini aç");
  await t.click("Klasörsüz sohbetler");
  await t.click("Sohbetlerimi getir");
  await t.click("Klasöre koy: Özvektör nedir");
  await t.page.keyboard.press("Enter");
  await t.sees("klasörüne kondu");
  assert.match(String(await t.focused()), /Klasöre koy: Fizik ödevi/);
});

scenario("dragging: a cancelled drag leaves no highlight, a drop files the chat", {}, async (b) => {
  await seed(b, { folders: [folder(1, "Okul")], chats: [] });
  const t = await openTab(b);
  await t.click("Sohbet klasörlerini aç");
  await t.sees("Okul");
  const fire = (type) => t.page.evaluate(([kind, url]) => {
    const target = document.querySelector("#sohbet-klasorleri");
    const dataTransfer = new DataTransfer();
    dataTransfer.setData("text/uri-list", url);
    dataTransfer.setData("text/html", `<a href="${url}"><span>Fizik ödevi</span></a>`);
    const [x, y] = window.point;
    target.dispatchEvent(new DragEvent(kind, { bubbles: true, composed: true, cancelable: true, clientX: x, clientY: y, dataTransfer }));
  }, [type, `https://claude.ai/chat/${id(2)}`]);
  const point = await t.ask(({ all }) => { const r = all("section[data-folder]")[0].getBoundingClientRect(); return [r.x + 40, r.y + 10]; });
  await t.page.evaluate((p) => { window.point = p; }, point);
  const lit = () => t.ask(({ all }) => all(".group.over").length);
  await fire("dragover");
  assert.equal(await lit(), 1);
  await fire("dragleave");
  assert.equal(await lit(), 0);
  await fire("dragover");
  await fire("drop");
  await t.sees("klasörüne kondu");
  assert.equal((await saved(b)).chats[0].title, "Fizik ödevi");
});

scenario("a deleted folder can come back from an earlier copy after undo is gone", {}, async (b) => {
  await seed(b, { folders: [folder(1, "Okul")], chats: [chat(0, "Fizik", { folderId: id(901) })] });
  await b.worker.evaluate(() => mutate("createFolder", { name: "Bugün açılan" }));
  await b.worker.evaluate(() => mutate("createFolder", { name: "Bir daha" }));
  const count = (await saved(b)).folders.length;
  await b.worker.evaluate((f) => mutate("deleteFolder", { id: f }), id(901));
  const newest = (await b.worker.evaluate(() => actions.history()))[0];
  assert.equal(newest.folders, count);
});

scenario("backup: a downloaded file loads into a clean profile", {}, async (b) => {
  await seed(b, { folders: [folder(1, "Okul"), folder(2, "Matematik", { parentId: id(901) })], chats: [chat(0, "Fizik", { folderId: id(902), tags: ["acil"], pinned: true })] });
  const before = await saved(b);
  const t = await openTab(b);
  await t.click("Sohbet klasörlerini aç");
  await t.click("Ayarlar ve veriler");
  const [download] = await Promise.all([t.page.waitForEvent("download"), t.click("Yedek indir")]);
  const text = await readFile(await download.path(), "utf8");
  await b.worker.evaluate(async (d) => { await actions.wipe(); await actions.accept(); await mutate("put", { ...d, backup: true }); }, JSON.parse(text));
  assert.deepEqual(await saved(b), before);
});

scenario("deleting a folder: confirm, subfolder moves up, undo", {}, async (b) => {
  await seed(b, { folders: [folder(1, "Okul"), folder(2, "Matematik", { parentId: id(901) })], chats: [chat(0, "Fizik", { folderId: id(901) }), chat(1, "Vektör", { folderId: id(902) })] });
  const before = await saved(b);
  const t = await openTab(b);
  await t.click("Sohbet klasörlerini aç");
  await t.click("Klasörü düzenle: Okul");
  await t.click("Klasörü sil");
  await t.click("Evet, klasörü sil");
  await t.sees("klasörü silindi");
  assert.deepEqual((await saved(b)).folders.map((f) => [f.name, f.parentId]), [["Matematik", null]]);
  await t.click("Geri al");
  await t.until(async () => (await saved(b)).folders.length === 2, "undo");
  const sort = (d) => JSON.stringify([d.folders, d.chats].map((l) => l.map((x) => JSON.stringify(x)).sort()));
  assert.equal(sort(await saved(b)), sort(before));
});

scenario("several chats are moved and undone; ChatGPT page", {}, async (b) => {
  await seed(b, { folders: [folder(1, "Okul")], chats: [] });
  const t = await openTab(b, `https://chatgpt.com/c/${id(2)}`);
  await t.click("Sohbet klasörlerini aç");
  await t.sees("Fizik ödevi");
  await t.click("Klasörsüz sohbetler");
  await t.click("Sohbetlerimi getir");
  await t.click("Birden çok seç");
  await t.click("Tümünü seç (5)");
  await t.click("Klasöre koy");
  await t.click("Okul");
  await t.sees("5 sohbet Okul klasörüne kondu");
  assert.equal((await saved(b)).chats.every((c) => c.site === "chatgpt" && c.folderId === id(901)), true);
  await t.click("Geri al");
  await t.until(async () => (await saved(b)).chats.length === 0, "undo");
});

scenario("two tabs: a change in one shows in the other, half-typed text stays", {}, async (b) => {
  await seed(b, { folders: [folder(1, "Okul")], chats: [] });
  const one = await openTab(b);
  await one.click("Sohbet klasörlerini aç");
  await one.click("Yeni klasör");
  await one.page.keyboard.type("Yarım");
  await b.worker.evaluate(() => mutate("createFolder", { name: "Öteki sekmeden" }));
  await one.sees("Öteki sekmeden");
  await one.page.keyboard.type(" kaldı");
  assert.equal(await one.ask(({ all }) => all(".add input")[0].value), "Yarım kaldı");
});

scenario("moving within the site never gives the old chat's name to the new one", {}, async (b) => {
  await seed(b, { folders: [folder(1, "Okul")], chats: [chat(1, "Özvektör nedir", { folderId: id(901) })] });
  const t = await openTab(b, `https://claude.ai/chat/${id(2)}`);
  await t.click("Sohbet klasörlerini aç");
  await t.page.evaluate((to) => { history.pushState({}, "", to); setTimeout(() => { document.title = "Özvektör nedir - Claude"; }, 1800); }, `/chat/${id(1)}`);
  await t.page.waitForTimeout(4500);
  assert.equal((await saved(b)).chats[0].title, "Özvektör nedir");
});

scenario("0.1.1 data moves to the encrypted form", {}, async (b) => {
  await b.worker.evaluate(async ([f, c]) => {
    await store.set({ "ui:open": false, [`folder:${f}`]: { id: f, name: "Eski", color: "#3b76d1", createdAt: 1 }, [`chat:claude:${c}`]: { site: "claude", id: c, title: "Eski sohbet", folderId: f, tags: ["x"] } });
    await actions.accept();
  }, [id(901), id(0)]);
  const t = await openTab(b);
  await t.click("Sohbet klasörlerini aç");
  await t.sees("Eski sohbet");
  const keys = await b.worker.evaluate(async () => Object.keys(await store.get(null)));
  assert.equal(keys.some((k) => /^(folder|chat):/.test(k)), false);
});

scenario("the panel fits a small screen", { width: 340, height: 560 }, async (b) => {
  await seed(b, { folders: [folder(1, "Çok uzun bir klasör adı olduğunda bile panel yana taşmamalı")], chats: [chat(0, "x".repeat(250), { folderId: id(901), tags: ["y".repeat(40), "ikinci"] })] });
  const t = await openTab(b);
  await t.click("Sohbet klasörlerini aç");
  await t.sees("xxxx");
  assert.deepEqual(await t.ask(({ all }) => all(".panel, .body").map((e) => e.scrollWidth - e.clientWidth)), [0, 0]);
  await t.click("Ayarlar ve veriler");
  assert.deepEqual(await t.ask(({ all }) => all(".sheet").map((e) => e.scrollWidth - e.clientWidth)), [0]);
});

scenario("5,000 chats: opening and searching are fast", {}, async (b) => {
  const folders = Array.from({ length: 40 }, (_, n) => folder(n, `Klasör ${n}`));
  await seed(b, { folders, chats: Array.from({ length: 5000 }, (_, n) => chat(n, `Sohbet konusu ${n}`, { folderId: folders[n % 40].id })) });
  const t = await openTab(b);
  let time = Date.now();
  await t.click("Sohbet klasörlerini aç");
  await t.sees("Klasör 0");
  const open = Date.now() - time;
  time = Date.now();
  await t.fill("Sohbet ya da etiket ara", "4999", false);
  await t.until(async () => (await t.rows()).length === 1, "search");
  console.log(`# open ${open} ms, search ${Date.now() - time} ms`);
  assert.ok(open < 3000);
});

scenario("suggestions: reviewed, unchecked ones stay, undo", { titles: ["Fizik ödevi", "Fizik sınavı", "Akşam yemeği", "Matematik türev"] }, async (b) => {
  await seed(b, { folders: [folder(1, "Fizik"), folder(2, "Matematik")], chats: [] });
  const t = await openTab(b);
  await t.click("Sohbet klasörlerini aç");
  await t.click("Klasörsüz sohbetler");
  await t.click("Sohbetlerimi getir");
  await t.click("3 sohbet için klasör önerisi var");
  assert.equal((await saved(b)).chats.length, 0, "moved without confirmation");
  await t.click("Fizik sınavı");
  await t.click("2 sohbeti yerleştir");
  await t.sees("2 sohbet önerilen klasörlere kondu");
  assert.deepEqual((await saved(b)).chats.map((c) => [c.title, c.folderId]).sort(), [["Fizik ödevi", id(901)], ["Matematik türev", id(902)]]);
  await t.click("Geri al");
  await t.until(async () => (await saved(b)).chats.length === 0, "undo");
});

test("same version everywhere, no wider permissions", async () => {
  const read = (file) => readFile(`${EXTENSION}/${file}`, "utf8");
  const manifest = JSON.parse(await read("manifest.json"));
  const worker = manifest.background.service_worker;
  assert.equal(worker, `src/service-worker-${manifest.version}.js`);
  assert.match(await read(worker), new RegExp(`VERSION = "${manifest.version}"`));
  assert.match(await read("gizlilik.html"), new RegExp(`Sürüm ${manifest.version} `));
  assert.match(await read("privacy.html"), new RegExp(`version ${manifest.version},`));
  // docs/privacy.md is the copy of the policy that people read on GitHub.
  const words = (text) => text.replace(/<style>.*?<\/style>|<title>.*?<\/title>|<[^>]*>/gs, " ").replace(/^(#+|-) /gm, " ").split(/\s+/).filter(Boolean).join(" ");
  assert.equal(words(await read("docs/privacy.md")), words(await read("privacy.html")));
  assert.deepEqual(manifest.permissions, ["storage", "unlimitedStorage"]);
  assert.equal(manifest.host_permissions, undefined);
  assert.deepEqual(manifest.content_scripts.map((s) => s.matches), [["https://chatgpt.com/*", "https://claude.ai/*"]]);
  for (const file of (await readdir(`${EXTENSION}/src`))) {
    assert.doesNotMatch(await read(`src/${file}`), /\b(fetch|XMLHttpRequest|WebSocket|EventSource|sendBeacon|eval|innerHTML|outerHTML|insertAdjacentHTML)\b/, file);
  }
});

scenario("a folder of the same name in a backup is not created twice", {}, async (b) => {
  await seed(b, { folders: [folder(1, "Okul"), folder(2, "Fizik", { parentId: id(901) })], chats: [chat(0, "A", { folderId: id(902) })] });
  await b.worker.evaluate((d) => mutate("put", d), {
    backup: true,
    folders: [folder(12, "fizik", { parentId: id(911) }), folder(11, "OKUL"), folder(13, "Gezi")],
    chats: [chat(1, "B", { folderId: id(912) }), chat(2, "C", { folderId: id(913) })],
  });
  const data = await saved(b);
  assert.deepEqual(data.folders.map((f) => f.name).sort(), ["Fizik", "Gezi", "Okul"]);
  assert.deepEqual(data.chats.map((c) => c.folderId), [id(902), id(902), id(913)]);
});

scenario("damaged data: explained, earlier copy brings it back", {}, async (b) => {
  await seed(b, { folders: [folder(1, "Okul")], chats: [chat(0, "Fizik", { folderId: id(901) })] });
  await b.worker.evaluate(() => mutate("createFolder", { name: "Yeni" }));
  await b.worker.evaluate(async () => { await store.set({ vault: { iv: "AAAAAAAAAAAAAAAA", data: "AAAA" } }); state = null; });
  const t = await openTab(b);
  await t.click("Sohbet klasörlerini aç");
  await t.sees("Kayıtların açılamadı");
  await t.click("Ayarlar ve veriler");
  const copy = await t.until(() => t.ask(({ all, label }) => all(".copies button").map(label)[0]), "copy");
  await t.click(copy);
  await t.sees("haline dönüldü");
  await t.sees("Okul");
});

scenario("a wrong backup file gives a clear error and changes nothing", {}, async (b) => {
  await seed(b, { folders: [folder(1, "Okul")], chats: [chat(0, "Fizik", { folderId: id(901) })] });
  const before = await saved(b);
  const t = await openTab(b);
  await t.click("Sohbet klasörlerini aç");
  for (const [text, message] of [["bozuk", "geçerli bir JSON değil"], ["{}", "yedeği değil"], ["x".repeat(6e6), "çok büyük"]]) {
    await t.click("Ayarlar ve veriler");
    const [chooser] = await Promise.all([t.page.waitForEvent("filechooser"), t.click("Yedek yükle")]);
    await chooser.setFiles({ name: "y.json", mimeType: "application/json", buffer: Buffer.from(text) });
    await t.sees(message);
  }
  assert.deepEqual(await saved(b), before);
});

scenario("copy limit: extra copies of one day don't remove earlier days", {}, async (b) => {
  await seed(b, { folders: Array.from({ length: 15 }, (_, n) => folder(n, `K${n}`)), chats: [] });
  const days = await b.worker.evaluate(async () => {
    const old = await vault.seal({ folders: [], chats: [] });
    await store.set({ history: [1, 2, 3, 4].map((n) => ({ at: Date.now() - n * 864e5, folders: 1, chats: 0, vault: old })) });
    for (const f of (await actions.read()).folders.slice(0, 12)) await mutate("deleteFolder", { id: f.id });
    const list = await getHistory();
    return [list.length, new Set(list.map((c) => day(c.at))).size, list[0].folders];
  });
  assert.deepEqual(days, [10, 5, 4]);
});

scenario("5,000 unfiled chats: suggestions don't freeze the panel", {}, async (b) => {
  const folders = Array.from({ length: 40 }, (_, n) => folder(n, `Konu${String.fromCharCode(97 + (n % 26))}${n} işleri`));
  await seed(b, { folders, chats: Array.from({ length: 5000 }, (_, n) => chat(n, `Konu${String.fromCharCode(97 + (n % 26))}${n % 40} notu ${n}`, { tags: ["x"] })) });
  const t = await openTab(b);
  await t.click("Sohbet klasörlerini aç");
  await t.sees("Klasörsüz sohbetler");
  const time = Date.now();
  await t.click("Klasörsüz sohbetler");
  await t.sees("klasör önerisi var");
  await t.click("Birden çok seç");
  console.log(`# suggestion list ${Date.now() - time} ms`);
  assert.ok(Date.now() - time < 2000);
});

scenario("search: shows the way to chats that were not fetched", {}, async (b) => {
  await seed(b, { folders: [folder(1, "Okul")], chats: [chat(0, "Fizik", { folderId: id(901) })] });
  const t = await openTab(b);
  await t.click("Sohbet klasörlerini aç");
  await t.fill("Sohbet ya da etiket ara", "ozvektor", false);
  await t.click("Sohbetlerimi getir");
  assert.deepEqual(await t.rows(), ["Özvektör nedir"]);
});

scenario("unchecking in a long suggestion list doesn't jump to the top", { titles: Array.from({ length: 60 }, (_, n) => `Fizik konusu ${n}`) }, async (b) => {
  await seed(b, { folders: [folder(1, "Fizik")], chats: [] });
  const t = await openTab(b);
  await t.click("Sohbet klasörlerini aç");
  await t.click("Klasörsüz sohbetler");
  await t.click("Sohbetlerimi getir");
  await t.click("60 sohbet için klasör önerisi var");
  await t.click("Fizik konusu 45");
  await t.sees("59 sohbeti yerleştir");
  assert.ok(await t.ask(({ all }) => all(".review")[0].scrollTop) > 500);
});

scenario("data stays consistent after 400 random operations", {}, async (b) => {
  const problems = await b.worker.evaluate(async () => {
    let seed = 7;
    const rnd = (n) => (seed = (seed * 48271) % 2147483647) % n;
    const uuid = (n) => `${String(n).padStart(8, "0")}-1111-4222-8333-444444444444`;
    const some = (list) => list[rnd(list.length)];
    const found = [];
    const text = (d) => JSON.stringify([d.folders, d.chats].map((l) => l.map((x) => JSON.stringify(x)).sort()));
    await actions.accept();
    for (let i = 0; i < 400; i++) {
      const { folders, chats } = await actions.read();
      const f = some(folders)?.id ?? null;
      const item = () => ({ chat: { site: some(["claude", "chatgpt"]), id: uuid(rnd(40)), title: `Başlık ${rnd(9)}` }, patch: some([{ folderId: f }, { folderId: null }, { tags: ["AI", "ai", `t${rnd(4)}`] }, { tags: [] }, { pinned: rnd(2) === 1 }]) });
      const step = rnd(7);
      try {
        if (step === 0) await mutate("createFolder", { name: `K${rnd(12)}`, parentId: rnd(2) ? f : null });
        else if (step === 1 && f) await mutate("updateFolder", { id: f, patch: some([{ parentId: some(folders).id }, { parentId: null }, { name: `Y${rnd(9)}` }]) });
        else if (step === 2 && f && rnd(3) === 0) {
          const before = text(plain(state));
          const removed = await mutate("deleteFolder", { id: f });
          await mutate("put", removed);
          if (text(plain(state)) !== before) found.push(`${i}: undoing a deletion differs`);
        } else if (step === 3) await mutate("saveMany", { items: [item(), item(), item()] });
        else if (step === 4 && rnd(5) === 0) await mutate("put", { folders, chats, backup: true });
        else await mutate("saveChat", item());
      } catch (error) {
        if (!/error\.(hasS|s)ubfolder/.test(error.message)) found.push(`${i}: ${error.message}`);
      }
      const now = state;
      for (const x of now.folders.values()) if (x.parentId && (!now.folders.has(x.parentId) || now.folders.get(x.parentId).parentId)) found.push(`${i}: folder link`);
      for (const c of now.chats.values()) if (c.folderId ? !now.folders.has(c.folderId) : !c.tags.length && !c.pinned) found.push(`${i}: chat link`);
    }
    const memory = text(plain(state));
    state = null;
    if (text(await actions.read()) !== memory) found.push("the stored data differs");
    return found;
  });
  assert.deepEqual(problems.slice(0, 5), []);
});

test("both languages have the same messages", async () => {
  await import(`${EXTENSION}/src/i18n.js`);
  const { en, tr } = globalThis.SK.MESSAGES;
  assert.deepEqual(Object.keys(tr), Object.keys(en));
  for (const key of Object.keys(en)) {
    assert.equal(typeof tr[key], typeof en[key], key);
    assert.equal(tr[key].length > 0, en[key].length > 0, key);
    if (Array.isArray(en[key])) assert.equal(tr[key].length, en[key].length, key);
  }
  // Every key used in the code exists, and every message is used.
  const code = (await Promise.all((await readdir(`${EXTENSION}/src`)).filter((f) => f !== "i18n.js").map((f) => readFile(`${EXTENSION}/src/${f}`, "utf8")))).join("\n");
  const used = new Set([...code.matchAll(/\b(?:t|text)\("([\w.]+)"/g), ...code.matchAll(/"(error\.\w+)"/g)].map((m) => m[1]));
  assert.deepEqual([...used].filter((key) => !(key in en)), []);
  assert.deepEqual(Object.keys(en).filter((key) => !used.has(key)), []);
  const { appName, storeName, appDescription } = JSON.parse(await readFile(`${EXTENSION}/_locales/en/messages.json`, "utf8"));
  assert.ok(storeName.message.startsWith(appName.message) && storeName.message.length <= 75 && appDescription.message.length <= 132);
});

scenario("English: a new install starts in English, even in a Turkish browser, and works end to end", { lang: undefined, browserLang: "tr" }, async (b) => {
  assert.deepEqual(await b.worker.evaluate(() => [chrome.i18n.getUILanguage(), chrome.runtime.getManifest().short_name]), ["tr", "Chat Folders"]);
  const t = await openTab(b);
  await t.click("Open chat folders");
  await t.sees("What is stored?");
  await t.click("Türkçe");
  await t.sees("Hangi bilgilerin saklanıyor?");
  await t.click("English");
  await t.click("Accept and start");
  await t.click("School");
  await t.click("Unfiled chats");
  await t.click("Get my chats");
  assert.equal((await t.rows()).length, TITLES.length, "links inside messages are not chats");
  await t.click("Add to folder: Introduction to AI");
  await t.click("School");
  await t.sees("“Introduction to AI” was added to School.");
  await t.click("Undo");
  await t.until(async () => (await saved(b)).chats.length === 0, "undo");
  await t.click("Settings and data");
  await t.sees("The backup file is not encrypted.");
  const [page] = await Promise.all([b.context.waitForEvent("page"), t.click("Privacy policy")]);
  assert.match(page.url(), /\/privacy\.html$/);
  assert.deepEqual(t.errors, []);
});

scenario("language: English after an update, and a chosen language stays", { lang: undefined, browserLang: "tr" }, async (b) => {
  await b.worker.evaluate(() => store.set({ ui: { consent: 2, open: true, lang: "tr" } })); // as 0.5.0 left it, without asking
  const one = await openTab(b);
  await one.sees("Create your first folder");
  const pick = (tab, lang) => tab.ask(({ all }, value) => { const e = all("select")[0]; e.value = value; e.dispatchEvent(new Event("change")); }, lang);
  await one.click("Settings and data");
  await one.sees("Shift+K or click"); // not the name a Turkish Chrome gives to the key
  await pick(one, "tr");
  await one.sees("Ayarlar ve verilerin");
  const two = await openTab(b);
  await two.sees("Klasörler");
  await b.worker.evaluate(() => actions.wipe());
  await two.sees("Hangi bilgilerin saklanıyor?");
  await one.click("Kabul et ve başla");
  await one.sees("İlk klasörünü oluştur");
  await one.click("Ayarlar ve veriler");
  await pick(one, "en");
  await one.sees("Settings and your data");
  await two.sees("Create your first folder");
  assert.equal(await two.ask(({ root }) => root.querySelector(".root").lang), "en");
});

scenario("errors from the background are shown in the panel's language", { lang: "en" }, async (b) => {
  await seed(b, { folders: [folder(1, "School")], chats: [] });
  const t = await openTab(b);
  await t.click("Open chat folders");
  await t.click("Settings and data");
  const [chooser] = await Promise.all([t.page.waitForEvent("filechooser"), t.click("Load backup")]);
  await chooser.setFiles({ name: "x.json", mimeType: "application/json", buffer: Buffer.from("{}") });
  await t.sees("This file is not a Chat Folders backup.");
  await b.worker.evaluate(async () => { await setUi({ consent: 0 }); });
  await t.click("New folder");
  await t.fill("Folder name", "Late");
  await t.sees("Accept the notice first.");
});

for (const [site, url] of [["claude", `https://claude.ai/project/${id(50)}`], ["chatgpt", "https://chatgpt.com/g/g-p-0123abcd-physics/project"]]) {
  scenario(`project page: its chats come first, under the project's name (${site})`, { lang: "en" }, async (b) => {
    await seed(b, { folders: [folder(1, "School")], chats: [] });
    const t = await openTab(b, url);
    await t.click("Open chat folders");
    await t.click("Unfiled chats");
    await t.click("Get my chats");
    const others = ["Ordinary chat 90", "Ordinary chat 91"];
    assert.deepEqual(await t.rows(), [...TITLES, ...others]);
    const text = await t.text();
    const places = ["Thesis", TITLES[0], "Other chats", others[0]].map((part) => text.indexOf(part));
    assert.ok(places.every((place, n) => place > (places[n - 1] ?? -1)), text);
    assert.ok(!text.includes("Get this project’s chats"));
    // Only the project's chats get selected.
    await t.click(`Select all (${TITLES.length})`);
    await t.sees(`${TITLES.length} selected`);
    await t.click("Cancel");
    await t.click("Add to folder: Fizik ödevi");
    await t.click("School");
    await t.sees("was added to School");
    assert.deepEqual((await saved(b)).chats.map((c) => [c.site, c.id, c.title]), [[site, id(2), "Fizik ödevi"]]);
  });
}

scenario("project page opened after the list was fetched: one button brings its chats to the top", { lang: "en" }, async (b) => {
  const project = "https://chatgpt.com/g/g-p-0123abcd-physics";
  await seed(b, { folders: [], chats: [] });
  const t = await openTab(b, "https://chatgpt.com/");
  await t.click("Open chat folders");
  await t.click("Unfiled chats");
  await t.click("Get my chats");
  assert.deepEqual(await t.rows(), TITLES);
  assert.ok(!(await t.text()).includes("Get this project’s chats"));
  // The site changes pages without loading again.
  await t.page.evaluate(([to, chats]) => {
    history.pushState({}, "", to);
    document.title = "ChatGPT - Thesis";
    document.querySelector("main").innerHTML = chats.map(([href, title]) => `<a href="${href}"><div>${title}</div></a>`).join("");
  }, [`${project}/project`, [[`${project}/c/${id(60)}`, "Chapter one"], [`${project}/c/${id(2)}`, "Fizik ödevi"]]]);
  await t.click("Get this project’s chats");
  await t.sees("Thesis");
  assert.deepEqual((await t.rows()).slice(0, 2).sort(), ["Chapter one", "Fizik ödevi"]);
  assert.equal((await t.rows()).length, TITLES.length + 1);
  // On one of its chats the heading stays; elsewhere it goes away.
  await t.page.evaluate((to) => { history.pushState({}, "", to); document.title = "Chapter one"; }, `${project}/c/${id(60)}`);
  await t.sees("Open chat\nChapter one");
  await t.sees("Thesis");
  await t.page.evaluate(() => { history.pushState({}, "", "/"); document.title = "ChatGPT"; });
  await t.until(async () => !(await t.text()).includes("Thesis"), "heading gone");
  assert.equal((await t.rows()).length, TITLES.length + 1);
});

scenario("search: words in any order, tags with #", { lang: "en" }, async (b) => {
  await seed(b, { folders: [folder(1, "School")], chats: [chat(0, "Physics homework", { folderId: id(901), tags: ["urgent"] }), chat(1, "Physics exam", { folderId: id(901) })] });
  const t = await openTab(b);
  await t.click("Open chat folders");
  const find = async (query) => { await t.fill("Search chats or tags", query, false); return t.rows(); };
  assert.deepEqual(await find("homework physics"), ["Physics homework"]);
  assert.deepEqual(await find("school exam"), ["Physics exam"]);
  assert.deepEqual(await find("#urg"), ["Physics homework"]);
  assert.deepEqual(await find("physics biology"), []);
});

scenario("choosing a folder: typing narrows the list, an existing name is reused", { lang: "en" }, async (b) => {
  await seed(b, { folders: [folder(1, "School"), folder(2, "Physics", { parentId: id(901) }), folder(3, "Travel")], chats: [] });
  const t = await openTab(b, `https://claude.ai/chat/${id(2)}`);
  await t.click("Open chat folders");
  await t.click("Add to folder");
  const options = () => t.ask(({ all }) => all(".options .option").map((e) => e.textContent));
  assert.deepEqual(await options(), ["School", "Physics", "Travel"]);
  await t.fill("Find or create a folder", "phy", false);
  assert.deepEqual(await options(), ["Physics"]);
  await b.worker.evaluate(() => mutate("createFolder", { name: "From another tab" }));
  await t.page.waitForTimeout(300);
  assert.deepEqual(await options(), ["Physics"], "still narrowed after a redraw");
  await t.page.keyboard.type("sics");
  await t.page.keyboard.press("Enter");
  await t.sees("was added to School / Physics.");
  const data = await saved(b);
  assert.equal(data.folders.length, 4);
  assert.equal(data.chats[0].folderId, id(902));
  assert.deepEqual(await t.leaks(), []);
});

scenario("suggestions: short folder names count, common words don't", { lang: "en", titles: ["SQL join question", "What is the best way to travel", "How to fix the tax form", "The new plan"] }, async (b) => {
  await seed(b, { folders: [folder(1, "SQL"), folder(2, "Tax"), folder(3, "The new")], chats: [] });
  const t = await openTab(b);
  await t.click("Open chat folders");
  await t.click("Unfiled chats");
  await t.click("Get my chats");
  await t.click("Folder suggestions for 2 chats");
  await t.click("Move 2 chats");
  await t.sees("2 chats moved to the suggested folders.");
  assert.deepEqual((await saved(b)).chats.map((c) => [c.title, c.folderId]).sort(), [["How to fix the tax form", id(902)], ["SQL join question", id(901)]]);
});

scenario("newer Claude project: threads are listed, filed and opened again", { lang: "en" }, async (b) => {
  await seed(b, { folders: [folder(1, "School")], chats: [] });
  const t = await openTab(b, "https://claude.ai/code/project/chan_LinksDemo");
  await t.click("Open chat folders");
  await t.click("Unfiled chats");
  await t.click("Get my chats");
  assert.deepEqual(await t.rows(), [...TITLES, "Ordinary chat"]);
  await t.sees("Big project");
  await t.click("Add to folder: Fizik ödevi");
  await t.click("School");
  await t.sees("was added to School");
  assert.deepEqual((await saved(b)).chats.map((c) => [c.id, c.title]), [[thread("LinksDemo", 2), "Fizik ödevi"]]);
  await t.click("Folders");
  await t.click("Fizik ödevi");
  await t.until(() => t.page.url() === `https://claude.ai/code/project/chan_LinksDemo?thread=${thread("LinksDemo", 2).split("/")[1]}`, "thread opened");
  await t.sees("Open chat\nFizik ödevi");
  // A backup keeps it, too.
  const data = await saved(b);
  await b.worker.evaluate(async (d) => { await actions.wipe(); await actions.accept(); await mutate("put", { ...d, backup: true }); }, data);
  assert.deepEqual(await saved(b), data);
});

scenario("newer Claude project: moving to another thread never mixes up the names", { lang: "en" }, async (b) => {
  const address = (n) => `/code/project/chan_LinksDemo?thread=${thread("LinksDemo", n).split("/")[1]}`;
  await seed(b, { folders: [folder(1, "School")], chats: [chat(0, TITLES[1], { id: thread("LinksDemo", 1), folderId: id(901) })] });
  const t = await openTab(b, `https://claude.ai${address(2)}`);
  await t.click("Open chat folders");
  await t.sees("Open chat\nFizik ödevi");
  await t.page.evaluate(([to, title]) => { history.pushState({}, "", to); setTimeout(() => { document.querySelector("section div div:last-child").textContent = title; }, 1800); }, [address(1), TITLES[1]]);
  await t.page.waitForTimeout(4500);
  assert.equal((await saved(b)).chats[0].title, TITLES[1]);
  await t.sees("Open chat\nÖzvektör nedir");
});

scenario("open chat: its box stays in view in a scrolled panel, also when moving within the site", { lang: "en", titles: Array.from({ length: 40 }, (_, n) => `Chat number ${n}`) }, async (b) => {
  // Ids as long as the real ones.
  const project = "chan_01AbCdEfGhJkMnPqRsTuVwXy", open = "cmsg_01AbCdEfGhJkMnPqRsTuVwXyZaBcDeFgHiJkMnPqRsTuVwXy";
  await seed(b, { folders: [folder(1, "School")], chats: [] });
  const t = await openTab(b);
  await t.click("Open chat folders");
  await t.click("Unfiled chats");
  await t.click("Get my chats");
  const scrollDown = () => t.ask(({ root }) => { const body = root.querySelector(".body"); body.scrollTop = 1e6; return body.scrollTop; });
  assert.ok(await scrollDown() > 200);
  for (const address of [`/code/project/${project}?thread=${open}`, `/chat/${id(3)}`]) {
    await t.page.evaluate((to) => { history.pushState({}, "", "/new"); setTimeout(() => history.pushState({}, "", to), 1500); }, address);
    await t.sees("When you open a chat");
    await scrollDown();
    await t.sees("Open chat\n");
    // Visible without scrolling, and the button really is on top.
    assert.ok(await t.ask(({ all, root }) => {
      const r = all(".now button")[0].getBoundingClientRect();
      return r.top > 0 && r.bottom < innerHeight && root.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2).textContent === "Add to folder";
    }), address);
  }
  await t.page.evaluate((to) => history.pushState({}, "", to), `/code/project/${project}?thread=${open}`);
  await t.until(() => t.ask(({ all }) => all(".now").length === 1));
  await t.page.waitForTimeout(3500);
  await scrollDown();
  await t.click("Add to folder");
  await t.fill("Thread name", "Trip plans");
  await t.click("School");
  await t.until(async () => (await saved(b)).chats[0]?.id === `${project}/${open}`, "filed");
  assert.equal((await saved(b)).chats[0].title, "Trip plans");
});

scenario("newer Claude project whose threads can't be read: explained, filed under a typed name", { lang: "en" }, async (b) => {
  await seed(b, { folders: [folder(1, "School")], chats: [] });
  const t = await openTab(b, "https://claude.ai/code/project/chan_PlainDemo");
  await t.click("Open chat folders");
  await t.click("Unfiled chats");
  await t.click("Get my chats");
  await t.sees("This project’s threads can’t be listed.");
  assert.ok(!(await t.text()).includes("Get this project’s chats"));
  assert.deepEqual(await t.rows(), ["Ordinary chat"]);
  await t.page.goto(`https://claude.ai/code/project/chan_PlainDemo?thread=${thread("PlainDemo", 3).split("/")[1]}`);
  await t.sees("Big project");
  await t.click("Add to folder");
  await t.fill("Thread name", "Trip plans");
  await t.click("School");
  await t.sees("“Trip plans” was added to School.");
  await t.page.waitForTimeout(1500);
  assert.deepEqual((await saved(b)).chats.map((c) => [c.id, c.title]), [[thread("PlainDemo", 3), "Trip plans"]]);
  await t.page.reload();
  await t.sees("Open chat\nTrip plans");
});

scenario("nothing is read from the page before the notice is accepted or while the panel is closed", { lang: "en" }, async (b) => {
  const t = await openTab(b, `https://claude.ai/chat/${id(0)}`);
  // Counts reads of the tab title in the extension's own world, where the panel runs.
  const cdp = await b.context.newCDPSession(t.page);
  const worlds = [];
  cdp.on("Runtime.executionContextCreated", ({ context }) => worlds.push(context));
  await cdp.send("Runtime.enable");
  const { id: contextId } = worlds.find((w) => w.origin.startsWith("chrome-extension://"));
  const evaluate = async (expression) => (await cdp.send("Runtime.evaluate", { contextId, expression, returnByValue: true })).result.value;
  await evaluate(`globalThis.titleReads = 0; { const { get } = Object.getOwnPropertyDescriptor(Document.prototype, "title");
    Object.defineProperty(document, "title", { configurable: true, get() { titleReads++; return get.call(document); } }); }`);
  let step = 1;
  const readsIn = async (ms) => {
    await evaluate("titleReads = 0");
    await t.page.evaluate((path) => history.pushState(null, "", path), `/chat/${id(step++ % 2)}`);
    await t.page.waitForTimeout(ms);
    return evaluate("titleReads");
  };
  assert.equal(await readsIn(2500), 0, "closed, not accepted");
  await t.click("Open chat folders");
  assert.equal(await readsIn(2500), 0, "open, not accepted");
  await t.click("Accept and start");
  await t.sees("Introduction to AI");
  assert.ok(await readsIn(2500) > 0, "the open chat is followed while the panel is open");
  await t.click("Close panel");
  assert.equal(await readsIn(2500), 0, "closed again");
});

scenario("opening the panel after moving to another chat shows the new chat's name at once", { lang: "en" }, async (b) => {
  await seed(b, { folders: [folder(1, "School")], chats: [0, 1].map((n) => chat(n, TITLES[n], { folderId: id(901) })) });
  const t = await openTab(b, `https://claude.ai/chat/${id(0)}`);
  await t.click("Open chat folders");
  const title = () => t.ask(({ all }) => all(".now .title")[0]?.textContent);
  await t.until(async () => (await title()) === TITLES[0], "first name");
  await t.click("Close panel");
  await t.page.evaluate(([path, name]) => { history.pushState(null, "", path); document.title = `${name} - Claude`; }, [`/chat/${id(1)}`, TITLES[1]]);
  await t.click("Open chat folders");
  assert.equal(await title(), TITLES[1]);
  await t.page.waitForTimeout(4500);
  assert.deepEqual((await saved(b)).chats.map((c) => c.title).sort(), TITLES.slice(0, 2).sort());
});
