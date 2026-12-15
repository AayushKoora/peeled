// Picks the Supabase project from the deploy context (§6.1): production → PROD_*, else DEV_*.
// Netlify Free can't scope variables per context, so both sets live side by side.
export interface ProjectEnv {
  name: 'PROD' | 'DEV';
  supabaseUrl: string;
  secretKey: string;
  dailySecret: string;
}

export function prefixFor(deployContext: string | undefined): 'PROD' | 'DEV' {
  return deployContext === 'production' ? 'PROD' : 'DEV';
}

export function projectEnv(prefix: 'PROD' | 'DEV', source: Record<string, string | undefined> = process.env): ProjectEnv {
  const get = (k: string) => {
    const v = source[`${prefix}_${k}`];
    if (!v) throw new Error(`missing env ${prefix}_${k}`);
    return v;
  };
  return { name: prefix, supabaseUrl: get('SUPABASE_URL'), secretKey: get('SUPABASE_SECRET_KEY'), dailySecret: get('DAILY_SECRET') };
}
