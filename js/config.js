// Configuración del sitio. Es lo único que necesitas editar para conectarlo.
//
// La anon key de Supabase es PÚBLICA por diseño (va en el navegador):
// la protección real son las políticas RLS de schema.sql.
// NUNCA pongas aquí la clave "service_role".
window.APP_CONFIG = {
  SUPABASE_URL: 'https://welxfuasnbcmmrufxusa.supabase.co',
  SUPABASE_ANON_KEY: 'sb_publishable_muzQ3l5m55u1EzEpoSQHQg_2lwG8r5s',
  BUCKET: 'birthday-videos',                         // nombre del bucket de videos
  MAX_VIDEO_MB: 50,                                  // límite por video (plan gratuito: 50)
  HONOREE_NAME: ''                                   // opcional: 'Ana'. También sirve ?para=Ana en el link
};
