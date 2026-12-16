(function () {
  'use strict';

  const SUPABASE_URL = 'https://bnzhtepezazsfejyhgsh.supabase.co';
  const SUPABASE_ANON_KEY = 'sb_publishable_5fb-B5ag-E_wpIqpLytrlg_bxHP7WfZ';

  if (window.supabase && typeof window.supabase.createClient === 'function') {
    window.kronosSupabase = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true
      }
    });
  } else {
    console.warn('[KRONOS LAB] Supabase library not yet loaded on window.supabase');
  }
})();
