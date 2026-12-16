// Supabase bağlantısı. Boş bırakırsan uygulama eşitlemesiz, sadece bu cihazda çalışır.
// Değerler: Supabase > Project Settings > API (veya "Connect").
// anon / publishable key herkese açık olacak şekilde tasarlanmıştır; verileri RLS kuralları korur.
// service_role (secret) key'i ASLA buraya yazma.
window.KARTLAR_CONFIG = {
  supabaseUrl: "https://tcinocwcqiuoilqpextc.supabase.co",
  supabaseAnonKey: ""
};
