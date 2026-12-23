// Çalıştırma: node --test tests/*.test.mjs   (Playwright ve Chromium gerekir, bkz. README)
import test from "node:test";
import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { launch, openTab, seed, saved, id, EXTENSION } from "./tarayici.mjs";

const TITLES = ["Introduction to AI", "Özvektör nedir", "Fizik ödevi", "<img src=x onerror=window.pwn=1> İzmir gezisi", "INTERNET kurulumu"];
const folder = (n, name, more = {}) => ({ id: id(900 + n), name, color: "#3b76d1", parentId: null, createdAt: 1, ...more });
const chat = (n, title, more = {}) => ({ site: "claude", id: id(n), title, folderId: null, tags: [], pinned: false, ...more });

// Her test kendi temiz tarayıcı profilinde çalışır.
const scenario = (name, options, run) => test(name, { timeout: 60000 }, async () => {
  const browser = await launch({ titles: TITLES, ...options });
  try {
    await run(browser);
    assert.deepEqual(browser.outside, [], "dışarı istek gitti");
  } finally {
    await browser.close();
  }
});

scenario("ilk kullanım: onay, klasör, getirme, yerleştirme, geri alma, şifreli kayıt", {}, async (b) => {
  const t = await openTab(b);
  await t.click("Sohbet klasörlerini aç");
  await t.sees("Hangi bilgilerin saklanıyor?");
  assert.match(await b.worker.evaluate(() => mutate("createFolder", { name: "x" }).catch((e) => e.message)), /onayla/);
  await t.click("Kabul et ve başla");
  await t.click("Okul");
  await t.click("Klasörsüz sohbetler");
  assert.deepEqual(await t.rows(), [], "liste düğmesiz okundu");
  await t.click("Sohbetlerimi getir");
  assert.equal((await t.rows()).length, TITLES.length);
  await t.click("Klasöre koy: Özvektör nedir");
  await t.click("Okul");
  await t.sees("Okul klasörüne kondu");
  assert.equal((await saved(b)).chats.length, 1);
  assert.doesNotMatch(await b.worker.evaluate(async () => JSON.stringify(await store.get(null))), /Okul|zvekt/);
  await t.click("Geri al");
  await t.until(async () => (await saved(b)).chats.length === 0, "geri alma");
  assert.equal(await t.page.evaluate(() => window.pwn), undefined);
  assert.equal(await t.page.evaluate(() => document.querySelector("#sohbet-klasorleri").shadowRoot), null);
  assert.deepEqual(t.errors, []);
});

scenario("arama: büyük I ve Türkçe harfler", {}, async (b) => {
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

scenario("etiketler: AI ve ai aynı etikettir", {}, async (b) => {
  await seed(b, { folders: [], chats: [chat(0, "A", { tags: ["AI", "ai", "Acil", "ACİL"] })] });
  assert.deepEqual((await saved(b)).chats[0].tags, ["AI", "Acil"]);
});

scenario("Escape önce aramayı temizler, sonra paneli kapatır", {}, async (b) => {
  await seed(b, { folders: [folder(1, "Okul")], chats: [chat(0, "Fizik", { folderId: id(901) })] });
  const t = await openTab(b);
  await t.click("Sohbet klasörlerini aç");
  await t.fill("Sohbet ya da etiket ara", "yok", false);
  await t.sees("Eşleşen sohbet yok");
  await t.page.keyboard.press("Escape");
  await t.sees("Klasörler");
  assert.doesNotMatch(await t.text(), /Eşleşen sohbet yok/);
  await t.page.keyboard.press("Escape");
  await t.until(async () => !(await t.text()).includes("Klasörler"), "panel kapandı");
});

scenario("klavye: yerleştirdikten sonra odak panelde kalır", {}, async (b) => {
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

scenario("sürükleme iptal edilince klasör vurgulu kalmaz, bırakınca yerleşir", {}, async (b) => {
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

scenario("silinen klasör geri al süresi geçse de eski kopyadan dönebilir", {}, async (b) => {
  await seed(b, { folders: [folder(1, "Okul")], chats: [chat(0, "Fizik", { folderId: id(901) })] });
  await b.worker.evaluate(() => mutate("createFolder", { name: "Bugün açılan" }));
  await b.worker.evaluate(() => mutate("createFolder", { name: "Bir daha" }));
  const count = (await saved(b)).folders.length;
  await b.worker.evaluate((f) => mutate("deleteFolder", { id: f }), id(901));
  const newest = (await b.worker.evaluate(() => actions.history()))[0];
  assert.equal(newest.folders, count);
});

scenario("yedek: indirilen dosya temiz profile yüklenir", {}, async (b) => {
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

scenario("klasör silme: onay, alt klasör üste çıkar, geri alınır", {}, async (b) => {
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
  await t.until(async () => (await saved(b)).folders.length === 2, "geri alma");
  const sort = (d) => JSON.stringify([d.folders, d.chats].map((l) => l.map((x) => JSON.stringify(x)).sort()));
  assert.equal(sort(await saved(b)), sort(before));
});

scenario("toplu seçim taşınır ve geri alınır; ChatGPT sayfası", {}, async (b) => {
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
  await t.until(async () => (await saved(b)).chats.length === 0, "geri alma");
});

scenario("iki sekme: birindeki değişiklik diğerinde görünür, yarım yazı silinmez", {}, async (b) => {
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

scenario("site içi geçişte eski sohbetin adı yenisine yazılmaz", {}, async (b) => {
  await seed(b, { folders: [folder(1, "Okul")], chats: [chat(1, "Özvektör nedir", { folderId: id(901) })] });
  const t = await openTab(b, `https://claude.ai/chat/${id(2)}`);
  await t.click("Sohbet klasörlerini aç");
  await t.page.evaluate((to) => { history.pushState({}, "", to); setTimeout(() => { document.title = "Özvektör nedir - Claude"; }, 1800); }, `/chat/${id(1)}`);
  await t.page.waitForTimeout(4500);
  assert.equal((await saved(b)).chats[0].title, "Özvektör nedir");
});

scenario("0.1.1 kayıtları şifreli yapıya taşınır", {}, async (b) => {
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

scenario("küçük ekranda panel taşmaz", { width: 340, height: 560 }, async (b) => {
  await seed(b, { folders: [folder(1, "Çok uzun bir klasör adı olduğunda bile panel yana taşmamalı")], chats: [chat(0, "x".repeat(250), { folderId: id(901), tags: ["y".repeat(40), "ikinci"] })] });
  const t = await openTab(b);
  await t.click("Sohbet klasörlerini aç");
  await t.sees("xxxx");
  assert.deepEqual(await t.ask(({ all }) => all(".panel, .body").map((e) => e.scrollWidth - e.clientWidth)), [0, 0]);
  await t.click("Ayarlar ve veriler");
  assert.deepEqual(await t.ask(({ all }) => all(".sheet").map((e) => e.scrollWidth - e.clientWidth)), [0]);
});

scenario("5.000 sohbet: açılış ve arama hızlı", {}, async (b) => {
  const folders = Array.from({ length: 40 }, (_, n) => folder(n, `Klasör ${n}`));
  await seed(b, { folders, chats: Array.from({ length: 5000 }, (_, n) => chat(n, `Sohbet konusu ${n}`, { folderId: folders[n % 40].id })) });
  const t = await openTab(b);
  let time = Date.now();
  await t.click("Sohbet klasörlerini aç");
  await t.sees("Klasör 0");
  const open = Date.now() - time;
  time = Date.now();
  await t.fill("Sohbet ya da etiket ara", "4999", false);
  await t.until(async () => (await t.rows()).length === 1, "arama");
  console.log(`# açılış ${open} ms, arama ${Date.now() - time} ms`);
  assert.ok(open < 3000);
});

scenario("öneriler: gözden geçirilir, işareti kaldırılan kalır, geri alınır", { titles: ["Fizik ödevi", "Fizik sınavı", "Akşam yemeği", "Matematik türev"] }, async (b) => {
  await seed(b, { folders: [folder(1, "Fizik"), folder(2, "Matematik")], chats: [] });
  const t = await openTab(b);
  await t.click("Sohbet klasörlerini aç");
  await t.click("Klasörsüz sohbetler");
  await t.click("Sohbetlerimi getir");
  await t.click("3 sohbet için klasör önerisi var");
  assert.equal((await saved(b)).chats.length, 0, "onaysız taşındı");
  await t.click("Fizik sınavı");
  await t.click("2 sohbeti yerleştir");
  await t.sees("2 sohbet önerilen klasörlere kondu");
  assert.deepEqual((await saved(b)).chats.map((c) => [c.title, c.folderId]).sort(), [["Fizik ödevi", id(901)], ["Matematik türev", id(902)]]);
  await t.click("Geri al");
  await t.until(async () => (await saved(b)).chats.length === 0, "geri alma");
});

test("sürüm her yerde aynı, izinler genişlemedi", async () => {
  const read = (file) => readFile(`${EXTENSION}/${file}`, "utf8");
  const manifest = JSON.parse(await read("manifest.json"));
  const worker = manifest.background.service_worker;
  assert.equal(worker, `src/service-worker-${manifest.version}.js`);
  assert.match(await read(worker), new RegExp(`VERSION = "${manifest.version}"`));
  assert.match(await read("gizlilik.html"), new RegExp(`Sürüm ${manifest.version} `));
  assert.deepEqual(manifest.permissions, ["storage", "unlimitedStorage"]);
  assert.equal(manifest.host_permissions, undefined);
  assert.deepEqual(manifest.content_scripts.map((s) => s.matches), [["https://chatgpt.com/*", "https://claude.ai/*"]]);
  for (const file of (await readdir(`${EXTENSION}/src`))) {
    assert.doesNotMatch(await read(`src/${file}`), /\b(fetch|XMLHttpRequest|WebSocket|EventSource|sendBeacon|eval|innerHTML|outerHTML|insertAdjacentHTML)\b/, file);
  }
});

scenario("yedekteki aynı adlı klasör ikinci kez açılmaz", {}, async (b) => {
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

scenario("bozuk kayıt: açıklama çıkar, eski kopyaya dönülür", {}, async (b) => {
  await seed(b, { folders: [folder(1, "Okul")], chats: [chat(0, "Fizik", { folderId: id(901) })] });
  await b.worker.evaluate(() => mutate("createFolder", { name: "Yeni" }));
  await b.worker.evaluate(async () => { await store.set({ vault: { iv: "AAAAAAAAAAAAAAAA", data: "AAAA" } }); state = null; });
  const t = await openTab(b);
  await t.click("Sohbet klasörlerini aç");
  await t.sees("Kayıtların açılamadı");
  await t.click("Ayarlar ve veriler");
  const copy = await t.until(() => t.ask(({ all, label }) => all(".copies button").map(label)[0]), "kopya");
  await t.click(copy);
  await t.sees("haline dönüldü");
  await t.sees("Okul");
});

scenario("yanlış yedek dosyası anlaşılır hata verir, kayda dokunmaz", {}, async (b) => {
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

scenario("kopya sınırı: aynı günün fazla kopyaları önceki günleri silmez", {}, async (b) => {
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

scenario("5.000 klasörsüz sohbette öneriler paneli dondurmaz", {}, async (b) => {
  const folders = Array.from({ length: 40 }, (_, n) => folder(n, `Konu${String.fromCharCode(97 + (n % 26))}${n} işleri`));
  await seed(b, { folders, chats: Array.from({ length: 5000 }, (_, n) => chat(n, `Konu${String.fromCharCode(97 + (n % 26))}${n % 40} notu ${n}`, { tags: ["x"] })) });
  const t = await openTab(b);
  await t.click("Sohbet klasörlerini aç");
  await t.sees("Klasörsüz sohbetler");
  const time = Date.now();
  await t.click("Klasörsüz sohbetler");
  await t.sees("klasör önerisi var");
  await t.click("Birden çok seç");
  console.log(`# öneri listesi ${Date.now() - time} ms`);
  assert.ok(Date.now() - time < 2000);
});

scenario("arama: getirilmemiş sohbetler için yol gösterir", {}, async (b) => {
  await seed(b, { folders: [folder(1, "Okul")], chats: [chat(0, "Fizik", { folderId: id(901) })] });
  const t = await openTab(b);
  await t.click("Sohbet klasörlerini aç");
  await t.fill("Sohbet ya da etiket ara", "ozvektor", false);
  await t.click("Sohbetlerimi getir");
  assert.deepEqual(await t.rows(), ["Özvektör nedir"]);
});

scenario("uzun öneri listesinde işaret kaldırınca liste başa sarmaz", { titles: Array.from({ length: 60 }, (_, n) => `Fizik konusu ${n}`) }, async (b) => {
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

scenario("rastgele 400 işlemden sonra kayıtlar tutarlı kalır", {}, async (b) => {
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
          if (text(plain(state)) !== before) found.push(`${i}: silmeyi geri alma farklı`);
        } else if (step === 3) await mutate("saveMany", { items: [item(), item(), item()] });
        else if (step === 4 && rnd(5) === 0) await mutate("put", { folders, chats, backup: true });
        else await mutate("saveChat", item());
      } catch (error) {
        if (!/Alt klasör/.test(error.message)) found.push(`${i}: ${error.message}`);
      }
      const now = state;
      for (const x of now.folders.values()) if (x.parentId && (!now.folders.has(x.parentId) || now.folders.get(x.parentId).parentId)) found.push(`${i}: klasör bağı`);
      for (const c of now.chats.values()) if (c.folderId ? !now.folders.has(c.folderId) : !c.tags.length && !c.pinned) found.push(`${i}: sohbet bağı`);
    }
    const memory = text(plain(state));
    state = null;
    if (text(await actions.read()) !== memory) found.push("diskteki kayıt farklı");
    return found;
  });
  assert.deepEqual(problems.slice(0, 5), []);
});
