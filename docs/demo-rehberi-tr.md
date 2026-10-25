# LoomSight demo rehberi (Türkçe)

Bu demo, tekstil hattının sonunda, kumaş sarılmadan hemen önce yapılan yapay zekâ ile kalite
kontrolünü tanıtan bir pazarlama + canlı deneme sitesidir. Site İngilizcedir; bu rehber Türkçedir.

## Nasıl açılır

1. PowerShell'de proje klasöründe:
   `.venv\Scripts\python.exe -m fabric_demo.server`
2. Tarayıcıda `http://127.0.0.1:8090` adresini açın.
   İlk açılışta model GPU'ya yüklenir (birkaç saniye).

## Sayfada nereye tıklanır, ne görülür

| Bölüm | Ne yapın | Beklenen görüntü |
|---|---|---|
| Açılış (hero) | Sadece bakın | Arka planda kumaşın tarama çizgisinden geçtiği video; "See every defect before it's rolled." başlığı |
| **Live line** | Sayfayı bu bölüme kaydırın; video kendiliğinden başlar. Üstteki iki sekme: "Problem batch" ve "Clean run" | Kumaş tarama çizgisinden geçerken hatalar kutulanır. Sağda: incelenen metre, bulunan hata, 100 yd² başına puan ve top notu (3 m'den sonra). Hata listesinde bir satıra tıklayınca video o ana atlar. "Problem batch" sonunda **Reject** (162,8 puan), "Clean run" sonunda **A** (15,5 puan) görünür. "Download roll report (CSV)" top raporunu indirir. |
| **Try it** | Soldaki örnek görsellerden birine tıklayın veya kendi fotoğrafınızı sürükleyin | Model gerçekten GPU'da çalışır (~0,5 sn). Kutular, sınıf adı, güven skoru, gecikme (ms) ve "GPU (CUDA)" etiketi görünür. Kaydırıcı (varsayılan 0,20) sonuçları tarayıcıda süzer. "Faint stain" örneğinde 0,20'de sonuç çıkmaz; kaydırıcıyı 0,10'a indirince leke kutusu (≈0,14) görünür. Kendi fotoğrafınız 2446×1000 çerçeveye sığdırılır ve "indicative only" uyarısı çıkar. |
| **Tam canlı görünüm** (`/live.html`) | Live line bölümündeki "Open the full live view →" düğmesine veya alt bilgideki "Full live view" bağlantısına tıklayın | Kontrol odası sayfası açılır; varsayılan olarak en uzun video (**Full shift replay**, 2:32, 50,4 m) oynar. Üstte hat hızı, kamera, kare (n / 72) ve vardiya saati; altında metre, hata, puan, 100 yd² başına puan, not ve 100 m başına hata oranı. **Roll map**: topun tamamı yatayda; incelenen kısım açılır, işaretlere tıklayınca video o hataya atlar. **Defect feed**: her hatanın yakın plan küçük resmi. Grafikler: sınıf dağılımı ve puan/100 yd² eğrisi (A/B sınırlarıyla). 4 puanlık hata veya delik geçince sağ üstte uyarı kartı çıkar. Hız 0,5×/1×/2×, tam ekran, klavye (Boşluk, ←/→ 5 sn). Not hikâyesi: 12 m'ye kadar A, ilk delikle B (arada temiz kumaş geçtikçe kısa süre A'ya döner), 36,8 m'den (1:50) sonra **Reject**; sonuç 27 hata, 62,0 puan. |
| Defect library | Kartların üzerine gelin | 20 hata sınıfı, renkleri ve kısa açıklamaları |
| How it works / Pilot | Okuyun | 4 adım (kamera → döşeme → tespit/birleştirme → not), model yazarlarının bildirdiği mAP 0,499 kıyası, pilot çağrısı |

## Testler (ajan tarafından çalıştırılır)

`.venv\Scripts\python.exe -m unittest discover -s tests -t .` — motor ön/son işleme, 4 puan
kuralları, video zaman çizelgesi ve gerçek HTTP API (gerçek model ile).

## Gerçek çıkarım ve simülasyon farkı

- "Try it" her tıklamada **gerçek modeli** çalıştırır.
- "Live line" videoları da gerçek model çıktısıyla üretildi, ama **önceden** üretildi (oynatırken
  model çalışmaz). Hat hızı (20/40 m/dk) ve 0,7 mm/piksel çözünürlük varsayımdır; kumaş şeridi
  örnek karelerin alt alta eklenmesiyle oluşturuldu (temiz top için temiz karelerin aynalanmış
  kopyaları da kullanıldı).

## Sınırlar

- Model, açık Tianchi veri setiyle eğitilmiş bir araştırma modelidir. Yerel 72 örnekte, 0,20
  eşiğinde 81 etiketli hatanın 22'sini doğru sınıfla buldu; temiz 6 görüntünün hiçbirinde alarm
  vermedi. Soluk lekeler zayıf. Bu örnekler modelin eğitim verisinden olduğu için gerçek başarı
  daha düşüktür.
- Model ağırlıkları AGPL-3.0 (Ultralytics). Tianchi görüntülerinin kullanım koşulları belirsiz:
  site bu görsellerle **internete açık yayınlanmamalı**; yerel/iç sunum içindir.
- "LoomSight" geçici bir marka adıdır; kullanmadan önce marka araştırması gerekir.
