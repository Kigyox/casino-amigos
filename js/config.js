// Datos de tu proyecto de Supabase (Project Settings → API).
// La clave "anon / publishable" es pública por diseño: la seguridad la dan
// las políticas RLS de supabase/schema.sql. NUNCA pongas aquí la "service_role".
export const SUPABASE_URL = '';
export const SUPABASE_ANON_KEY = '';

// Dominio ficticio para convertir el nombre de usuario en email interno
// (Supabase necesita un email; tus amigos solo verán su nombre de usuario).
export const EMAIL_DOMAIN = 'casino-amigos.app';
