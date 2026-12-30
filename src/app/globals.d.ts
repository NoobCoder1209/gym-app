/** Short commit the build was made from ("dev" locally). Set in vite.config.ts. */
declare const __APP_VERSION__: string
/** "<tesseract.js>-<tesseract.js-core>" versions, the self-hosted reader's folder. Set in vite.config.ts. */
declare const __TESSERACT_VERSION__: string
/** ISO time of the build. Set in vite.config.ts. */
declare const __BUILD_TIME__: string

interface ImportMetaEnv {
  /** Supabase Project URL, e.g. https://abcd1234.supabase.co. Missing: sync is off. */
  readonly VITE_SUPABASE_URL?: string
  /** Supabase anon / publishable key (public by design). Missing: sync is off. */
  readonly VITE_SUPABASE_ANON_KEY?: string
}

interface ImportMeta {
  readonly env: ImportMetaEnv
}
