// Re-export vendored @millkivey/liquid-glass v1.4.1 (MIT / Apache-2.0)
// @ts-ignore — vendored ESM bundle ships with sibling liquid-glass.d.ts
export { glass, auto, config, play, defaults } from './liquid-glass.mjs';
export type {
  GlassOptions,
  DropOptions,
  TabsOptions,
  ControlOptions,
  ScrubberOptions,
  Glass,
  GlassPane,
  GlassTabs,
  GlassMenu
} from './liquid-glass';

/**
 * Extracts a clean VK access_token from:
 * - full redirect URLs (https://oauth.vk.ru/blank.html#access_token=vk1.a.xxx&expires_in=0...)
 * - query URLs (?access_token=...)
 * - key=value pairs (access_token=...)
 * - quoted or whitespace-padded tokens
 * - raw token strings
 */
export function extractVkToken(raw: string): string {
  const trimmed = raw.trim().replace(/^["'`]+|["'`]+$/g, '').trim();
  if (!trimmed) return '';
  const match = trimmed.match(/access_token=([^&#\s"'`]+)/);
  if (match && match[1]) {
    try {
      return decodeURIComponent(match[1]).trim();
    } catch {
      return match[1].trim();
    }
  }
  return trimmed;
}
