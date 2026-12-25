import type { Platform } from '@/save/platform';

export const APP_REPO = 'mauricioaires30/HelperValley';
export const APP_RELEASES_URL = `https://github.com/${APP_REPO}/releases`;

export interface ReleaseAsset {
  name: string;
  browser_download_url: string;
}

export interface AppRelease {
  tag_name: string;
  assets: ReleaseAsset[];
}

/** Installer names from the Tauri build, best first for each system. */
const PATTERNS: Record<Platform, RegExp[]> = {
  windows: [/_x64-setup\.exe$/i, /\.exe$/i, /\.msi$/i],
  mac: [/universal\.dmg$/i, /\.dmg$/i],
  linux: [/\.AppImage$/i, /\.deb$/i],
};

/** The installer to offer on this system, if the release has one. */
export function pickAsset(assets: ReleaseAsset[], platform: Platform): ReleaseAsset | null {
  for (const pattern of PATTERNS[platform]) {
    const asset = assets.find((a) => pattern.test(a.name));
    if (asset) return asset;
  }
  return null;
}

/** "app-v0.1.10" → [0, 1, 10]. */
const versionOf = (release: AppRelease) => release.tag_name.replace(/^app-v/, '').split('.').map(Number);

function newestFirst(a: AppRelease, b: AppRelease): number {
  const [x, y] = [versionOf(a), versionOf(b)];
  return y[0] - x[0] || y[1] - x[1] || y[2] - x[2];
}

/**
 * The newest installer for a system. Each system's installer is added to a release as its build ends, so
 * one still missing from the newest release comes from the release before it.
 */
export function latestInstaller(releases: AppRelease[], platform: Platform): { asset: ReleaseAsset; version: string } | null {
  for (const release of [...releases].sort(newestFirst)) {
    const asset = pickAsset(release.assets, platform);
    if (asset) return { asset, version: versionOf(release).join('.') };
  }
  return null;
}

/** The last answer, only for when GitHub doesn't give a new one (offline, or over its 60 requests an hour). */
const SAVED_KEY = 'hv-app-releases';
/** Asked again after this long: a new release shows up on the next visit, or on coming back to the tab. */
const FRESH_MS = 60_000;

let last: { at: number; releases: Promise<AppRelease[]> } | null = null;

/** The desktop app's releases, from GitHub's API; empty while none is out. They are tagged "app-v…". */
export function appReleases(): Promise<AppRelease[]> {
  if (!last || Date.now() - last.at >= FRESH_MS) last = { at: Date.now(), releases: loadReleases() };
  return last.releases;
}

async function loadReleases(): Promise<AppRelease[]> {
  try {
    const response = await fetch(`https://api.github.com/repos/${APP_REPO}/releases?per_page=20`, {
      headers: { Accept: 'application/vnd.github+json' },
      cache: 'no-cache',
    });
    if (!response.ok) throw new Error(`GitHub ${response.status}`);
    const all = (await response.json()) as Array<AppRelease & { draft: boolean; prerelease: boolean }>;
    const releases = all
      .filter((r) => /^app-v\d+\.\d+\.\d+$/.test(r.tag_name) && !r.draft && !r.prerelease)
      .map(({ tag_name, assets }) => ({ tag_name, assets: assets.map(({ name, browser_download_url }) => ({ name, browser_download_url })) }));
    try {
      localStorage.setItem(SAVED_KEY, JSON.stringify(releases));
    } catch {
      // Not saved; fine.
    }
    return releases;
  } catch (e) {
    const saved = savedReleases();
    if (saved) return saved;
    throw e;
  }
}

function savedReleases(): AppRelease[] | null {
  try {
    return JSON.parse(localStorage.getItem(SAVED_KEY) ?? 'null') as AppRelease[] | null;
  } catch {
    return null;
  }
}
