import { createClient } from '@supabase/supabase-js';

let client = null;

/**
 * Vérifie que les variables d'environnement Supabase sont configurées.
 * Aucune clé n'est jamais écrite en dur dans le code.
 */
export function isSupabaseConfigured(env = import.meta.env) {
  const url = (env?.VITE_SUPABASE_URL || '').trim();
  const key = (env?.VITE_SUPABASE_ANON_KEY || '').trim();
  if (!url || !key) return false;
  if (url.includes('votre-projet') || key.includes('votre-cle')) return false;
  return /^https?:\/\//i.test(url);
}

/**
 * Retourne le client Supabase singleton initialisé depuis .env.
 */
export function getSupabaseClient() {
  if (!isSupabaseConfigured()) {
    return null;
  }
  if (!client) {
    client = createClient(
      import.meta.env.VITE_SUPABASE_URL.trim(),
      import.meta.env.VITE_SUPABASE_ANON_KEY.trim(),
      {
        auth: {
          persistSession: true,
          autoRefreshToken: true,
          detectSessionInUrl: true,
        },
      }
    );
  }
  return client;
}
