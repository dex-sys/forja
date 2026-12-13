// Modules the `forja:tokens` Vite plugin provides (electron.vite.config.ts).
declare module 'virtual:forja/tokens.css';
declare module 'virtual:forja/tokens' {
  import type { DesignTokens } from '@shared/design-tokens';
  const tokens: DesignTokens;
  export default tokens;
}
