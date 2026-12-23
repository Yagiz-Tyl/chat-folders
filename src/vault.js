// Kayıtların şifreli saklanması (yalnızca arka planda çalışır).
// Veri: chrome.storage.local "vault" = { iv, data }, AES-256-GCM.
// Anahtar: eklentinin kendi IndexedDB'sinde, dışarı aktarılamaz CryptoKey olarak.
(() => {
  const DB = "sohbet-klasorleri";
  const encode = (bytes) => {
    let text = "";
    for (let i = 0; i < bytes.length; i += 0x8000) text += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    return btoa(text);
  };
  const decode = (text) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0));

  function keyStore(mode, action) {
    return new Promise((resolve, reject) => {
      const open = indexedDB.open(DB, 1);
      open.onupgradeneeded = () => open.result.createObjectStore("keys");
      open.onerror = () => reject(open.error);
      open.onsuccess = () => {
        const tx = open.result.transaction("keys", mode);
        const request = action(tx.objectStore("keys"));
        tx.oncomplete = () => { open.result.close(); resolve(request.result); };
        tx.onerror = tx.onabort = () => { open.result.close(); reject(tx.error); };
      };
    });
  }

  const readKey = () => keyStore("readonly", (s) => s.get("main"));

  async function readOrCreateKey() {
    const existing = await readKey();
    if (existing) return existing;
    const key = await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
    await keyStore("readwrite", (s) => s.put(key, "main"));
    return key;
  }

  async function seal(value) {
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const plain = new TextEncoder().encode(JSON.stringify(value));
    const data = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, await readOrCreateKey(), plain);
    return { iv: encode(iv), data: encode(new Uint8Array(data)) };
  }

  // Anahtar yoksa ya da veri bozulmuşsa hata verir; mevcut kayda dokunmaz.
  async function open({ iv, data }) {
    const key = await readKey();
    if (!key) throw new Error("Şifreleme anahtarı bulunamadı.");
    const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: decode(iv) }, key, decode(data));
    return JSON.parse(new TextDecoder().decode(plain));
  }

  SK.vault = { seal, open, forgetKey: () => keyStore("readwrite", (s) => s.delete("main")) };
})();
