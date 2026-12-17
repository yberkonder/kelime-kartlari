# Kelime Kartları

Uygulama adresi: https://yberkonder.github.io/kelime-kartlari/

## Kurulum durumu

- Supabase projesi `kelime-kartlari` (bölge: Europe): `items` tablosu ve erişim kuralları kuruldu. Site URL uygulama adresine ayarlandı.
- GitHub Pages bu depodan yayında.
- **Tek eksik:** `config.js` dosyasındaki `supabaseAnonKey`. Supabase'de **Connect** (ya da Project Settings > API Keys) bölümünden `anon` / `publishable` anahtarı kopyala. GitHub'da `config.js` dosyasını açıp kalem simgesine bas, anahtarı tırnakların içine yapıştır ve **Commit changes** de. Bu anahtar herkese açık olacak şekilde tasarlanmıştır; kartlarını tablodaki kurallar korur. **`service_role` / secret key'i asla buraya yazma.**

## iPhone

1. Adresi **Safari**'de aç ve **Paylaş > Ana Ekrana Ekle**'ye dokun.
2. Ana Ekran'daki "Kartlar" simgesinden aç. **Giriş yap** ekranında e-postanı ve yeni bir şifre yaz, **Hesap oluştur**'a dokun.
3. E-postana gelen onay bağlantısına dokun (Safari'de açılması sorun değil). Sonra uygulamaya dönüp aynı e-posta ve şifreyle **Giriş yap**.
4. **Almanca destesini ekle**'ye dokun. Bilgisayarda ya da iPad'de aynı adreste aynı hesapla giriş yaptığında ilerleme aynıdır.

İnternet yokken de çalışır. Değişiklikler internet gelince kendiliğinden eşitlenir.

## Bilmen gerekenler

- **Supabase ücretsiz projeleri** bir hafta hiç kullanılmazsa duraklatılır. O zaman supabase.com'da projeyi açıp **Restore**'a basman yeter; kartlar silinmez.
- **Güncelleme:** bir dosyayı değiştirirsen `sw.js` içindeki `VERSION` değerini de artır (`kartlar-v1` → `kartlar-v2`). Telefon yeni sürümü ikinci açılışta alır.
- **Widget için** kelime listesi: https://yberkonder.github.io/kelime-kartlari/words.json
- `supabase.sql`, veritabanını sıfırdan kurmak gerekirse diye duruyor.

## Kitaplarım

Supabase > SQL Editor > New query içine `books.sql` dosyasını yapıştırıp bir kez **Run**'a bas. Bu yapılmadan kitap yüklenmez.
