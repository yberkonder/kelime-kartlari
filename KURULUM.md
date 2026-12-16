# Kelime Kartları: kurulum

Toplam yaklaşık 15 dakika. Mac, terminal ya da ücret gerekmez; her şey tarayıcıdan yapılır.

## 1. Supabase (eşitleme için veritabanı)

1. https://supabase.com adresinde ücretsiz hesap aç ve **New project** oluştur. Bölge olarak **Central EU (Frankfurt)** seç. Veritabanı şifresini bir yere not et (uygulamada kullanılmıyor).
2. Sol menüden **SQL Editor > New query** aç. `supabase.sql` dosyasının tamamını yapıştır ve **Run**'a bas. "Success" görmelisin.
3. **Authentication > Emails (Templates)** bölümünde **Magic Link** ve **Confirm signup** şablonlarını aç. İkisinin gövdesine de şu satırı ekleyip kaydet:
   `Giriş kodun: {{ .Token }}`
   Böylece e-postaya 6 haneli bir kod gelir. Bağlantıya tıklamak iPhone'da Ana Ekran uygulamasına değil Safari'ye gider; kod bu sorunu çözer.
4. **Project Settings > API** (ya da üstteki **Connect**) bölümünden iki değeri kopyala:
   - Project URL (`https://….supabase.co`)
   - `anon` / `publishable` key
5. `config.js` dosyasını herhangi bir metin düzenleyiciyle aç ve bu iki değeri tırnakların içine yapıştır.
   - Bu anahtar herkese açık olacak şekilde tasarlanmıştır; kartlarını SQL'deki kurallar korur, herkes yalnızca kendi kartlarını görür.
   - **`service_role` / secret key'i asla bu dosyaya yazma.**

## 2. GitHub Pages (uygulamanın adresi)

1. https://github.com adresinde ücretsiz hesap aç.
2. Sağ üstteki **+ > New repository** ile yeni depo oluştur. Adını `kelime-kartlari` koy, **Public** seç ve **Create** de.
3. **uploading an existing file** bağlantısına tıkla. Zip'ten çıkan **dosyaların kendisini** sürükle (klasörü değil): `index.html`, `config.js`, `sw.js`, `manifest.webmanifest`, `words.json`, üç `.png`. `KURULUM.md` ve `supabase.sql` yüklemek şart değil. Sonra **Commit changes** de.
4. **Settings > Pages** bölümünde Source olarak **Deploy from a branch**, Branch olarak **main** ve **/ (root)** seç, **Save** de.
5. 1–2 dakika bekle. Adresin şu olur: `https://KULLANICI-ADIN.github.io/kelime-kartlari/`

## 3. iPhone

1. Adresi **Safari**'de aç ve **Paylaş > Ana Ekrana Ekle**'ye dokun.
2. Ana Ekran'daki "Kartlar" simgesinden aç. **Giriş yap**'a dokun, e-postanı yaz ve gelen kodu gir.
3. **Almanca destesini ekle**'ye dokun.
4. Bilgisayarda ya da iPad'de aynı adrese girip aynı e-postayla giriş yap; ilerleme aynıdır.

İnternet yokken de çalışır. Değişiklikler internet gelince kendiliğinden eşitlenir.

## Bilmen gerekenler

- **Supabase ücretsiz projeleri** bir hafta hiç kullanılmazsa duraklatılır. O zaman supabase.com'da projeyi açıp **Restore**'a basman yeter; kartlar silinmez. Duraklamış olsa bile uygulama cihazdaki kartlarla çalışmaya devam eder.
- **Güncelleme:** bir dosyayı değiştirip GitHub'a yeniden yüklersen `sw.js` içindeki `VERSION` değerini de artır (`kartlar-v1` → `kartlar-v2`). Telefon yeni sürümü ikinci açılışta alır.
- **Widget için:** kelime listesi şu adreste herkese açık durur: `https://KULLANICI-ADIN.github.io/kelime-kartlari/words.json`. Widget kelimeleri buradan çekecek. Bu dosyada sadece kelimeler var, senin ilerlemen yok.
