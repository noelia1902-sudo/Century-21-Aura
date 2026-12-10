// Configuración pública del dashboard (la clave "anon" es pública por diseño en Supabase;
// la seguridad la dan las políticas RLS de supabase/schema.sql).
window.AURA_CONFIG = {
  supabaseUrl: 'https://ukvpzyzlrapzohjuwgxi.supabase.co',
  supabaseKey: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InVrdnB6eXpscmFwem9oanV3Z3hpIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTY1ODY1OTksImV4cCI6MjExMjE2MjU5OX0.YXx0a_9jPYFpvbGwABTAMeCrqawz2hl3j-xJaF_BS3c',
  table: 'propiedades',
  // Dueña del dashboard: solo se muestran las propiedades cuyo asesor coincide con este nombre
  owner: 'Noelia Cuellar',
  // Buscador de requerimientos
  inventarioTable: 'inventario',
  tipoCambio: 3.75, // soles por dólar
};
