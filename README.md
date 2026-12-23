# Sohbet Klasörleri 0.2.0

ChatGPT ve Claude sohbetlerini ortak klasör ve etiketlerle düzenleyen Chrome eklentisi.

> **Açık kaynak değildir.** Kod yalnızca incelenmesi için herkese açıktır. Kullanma, kopyalama, değiştirme, dağıtma ve satma izni verilmez. Ayrıntılar: [LICENSE](LICENSE).

Bağımsız bir eklentidir; OpenAI ya da Anthropic ile bağlantısı yoktur.

## Ne yapar
- Sohbetleri klasöre koyar, etiketler ve arar. Klasörler iki sitede ortaktır.
- Kayıtları yalnızca tarayıcıda, AES-256-GCM ile şifreli saklar. Anahtar aynı tarayıcı profilindedir.
- Sunucusu ve izleme aracı yoktur. Mesajları, şifreleri, çerezleri ve API anahtarlarını okumaz.
- Sohbet listesini yalnızca düğmeye basıldığında, o an ekranda yüklü başlıklardan okur.

Ayrıntılar `gizlilik.html` dosyasında.

## Kurulum (hak sahibi için)
1. Bu klasörü kalıcı bir yere koy. Yeri değişirse Chrome onu yeni bir eklenti sayar ve kayıtlar görünmez olur; taşımadan önce yedek indir.
2. `chrome://extensions` adresinde **Geliştirici modu**nu aç, **Paketlenmemiş öğe yükle** ile bu klasörü seç.
3. Açık ChatGPT ve Claude sekmelerini yenile.

Güncellemede dosyaları aynı klasörde değiştir, `chrome://extensions` sayfasında eklentinin yenile simgesine bas ve sekmeleri yenile.

## Açma
Kenardaki klasör düğmesi, araç çubuğu simgesi ya da Option+Shift+K (Windows'ta Alt+Shift+K). Kısayol `chrome://extensions/shortcuts` sayfasından değişir.

## Dosyalar
- `src/sites.js`: sitelerin adres ve sayfa yapısı. Bir site değişirse yalnızca burası güncellenir.
- `src/model.js`: kayıt biçimi ve denetimi.
- `src/vault.js`: şifreleme. `src/service-worker.js`: kayıtların yönetimi, kısayol.
- `src/store.js`, `src/panel.js`, `src/styles.js`: panel.
- `gizlilik.html`: gizlilik politikası.
