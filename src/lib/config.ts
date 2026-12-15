// Public build-time config, injected by vite.config.ts (§6.1). 'none' = guest-only build.
declare const __PEELED_CONFIG__: {
  env: 'prod' | 'dev' | 'none';
  supabaseUrl: string;
  supabaseKey: string;
  turnstileSiteKey: string;
  version: string;
};
export const CONFIG = __PEELED_CONFIG__;
export const HAS_SERVER = CONFIG.env !== 'none' && !!CONFIG.supabaseUrl && !!CONFIG.supabaseKey;
