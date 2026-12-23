# Sohbet Klasörleri 0.4.0

ChatGPT ve Claude sohbetlerini ortak klasör ve etiketlerle düzenleyen Chrome eklentisi.

> **Açık kaynak değildir.** Kod yalnızca incelenmesi için herkese açıktır. Kullanma, kopyalama, değiştirme, dağıtma ve satma izni verilmez. Ayrıntılar: [LICENSE](LICENSE).

Bağımsız bir eklentidir; OpenAI ya da Anthropic ile bağlantısı yoktur.

## Ne yapar
- Sohbetleri klasör ve alt klasörlere koyar, etiketler, sabitler ve arar. Klasörler iki sitede ortaktır.
- Birden çok sohbeti tek seferde taşır, başlığa bakarak klasör önerir; önerileri topluca gözden geçirip yerleştirir. Öneri tarayıcıda hesaplanır.
- Kayıtların son 10 eski halini tutar; istenince geri döner.
- Kayıtları yalnızca tarayıcıda, AES-256-GCM ile şifreli saklar. Anahtar aynı tarayıcı profilindedir.
- Sunucusu ve izleme aracı yoktur. Mesajları, şifreleri, çerezleri ve API anahtarlarını okumaz.
- Sohbet listesini yalnızca düğmeye basıldığında, o an ekranda yüklü başlıklardan okur.

Ayrıntılar `gizlilik.html` dosyasında.

## Kurulum (hak sahibi için)
1. Bu klasörü kalıcı bir yere koy. Yeri değişirse Chrome onu yeni bir eklenti sayar ve kayıtlar görünmez olur; taşımadan önce yedek indir.
2. `chrome://extensions` adresinde **Geliştirici modu**nu aç, **Paketlenmemiş öğe yükle** ile bu klasörü seç.
3. Açık ChatGPT ve Claude sekmelerini yenile.

Güncellemede dosyaları aynı klasörde değiştir, `chrome://extensions` sayfasında eklentinin yenile simgesine bas ve sekmeleri yenile. Eski bir sürüme dönerken bu adımı atlama: yenilemeden Chrome'u kapatıp açarsan panel, yenile simgesine basılana kadar görünmez (kayıtlar silinmez).

## Açma
Kenardaki klasör düğmesi, araç çubuğu simgesi ya da Option+Shift+K (Windows'ta Alt+Shift+K). Kısayol `chrome://extensions/shortcuts` sayfasından değişir.

## Dosyalar
- `src/sites.js`: sitelerin adres ve sayfa yapısı. Bir site değişirse yalnızca burası güncellenir.
- `src/model.js`: kayıt biçimi, denetimi ve klasör önerisi.
- `src/vault.js`: şifreleme. `src/service-worker-<sürüm>.js`: kayıtların yönetimi, eski kopyalar, kısayol. Her sürümde dosyanın adı, içindeki `VERSION` ve `manifest.json` birlikte değişir.
- `src/store.js`, `src/panel.js`, `src/styles.js`: panel.
- `gizlilik.html`: gizlilik politikası.
- `tests/`: gerçek Chrome'da, örnek sayfalarda çalışan testler. `paketle.sh`: testler olmadan zip hazırlar.

## Test
Node 22, Playwright ve Chromium gerekir (`npm install --no-save playwright && npx playwright install chromium`).
`node --test tests/*.test.mjs` çalıştır. Testler gerçek ChatGPT ve Claude sitelerine bağlanmaz.

## Geliştiren
[Yagiz-Tyl](https://github.com/Yagiz-Tyl). Kod yazımında Claude'dan yardım alındı.
