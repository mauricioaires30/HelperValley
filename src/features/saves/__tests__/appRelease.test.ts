import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { latestInstaller, pickAsset } from '../appRelease';

const asset = (name: string) => ({ name, browser_download_url: `https://example.com/${name}` });
const release = [
  asset('HelperValley_0.1.0_x64-setup.exe'),
  asset('HelperValley_0.1.0_x64-setup.exe.sig'),
  asset('HelperValley_0.1.0_universal.dmg'),
  asset('HelperValley_universal.app.tar.gz'),
  asset('HelperValley_0.1.0_amd64.AppImage'),
  asset('HelperValley_0.1.0_amd64.deb'),
  asset('latest.json'),
];

describe('pickAsset', () => {
  it('offers the installer for each system', () => {
    expect(pickAsset(release, 'windows')?.name).toBe('HelperValley_0.1.0_x64-setup.exe');
    expect(pickAsset(release, 'mac')?.name).toBe('HelperValley_0.1.0_universal.dmg');
    expect(pickAsset(release, 'linux')?.name).toBe('HelperValley_0.1.0_amd64.AppImage');
  });

  it('falls back to another package, or nothing', () => {
    expect(pickAsset([asset('HelperValley_0.1.0_amd64.deb')], 'linux')?.name).toBe('HelperValley_0.1.0_amd64.deb');
    expect(pickAsset([asset('latest.json')], 'mac')).toBeNull();
  });
});

const app = (version: string, ...names: string[]) => ({ tag_name: `app-v${version}`, assets: names.map((n) => asset(`HelperValley_${version}_${n}`)) });

describe('latestInstaller', () => {
  it('offers the highest version, whatever the order', () => {
    const releases = [app('0.1.9', 'x64-setup.exe'), app('0.1.10', 'x64-setup.exe'), app('0.1.4', 'x64-setup.exe')];
    expect(latestInstaller(releases, 'windows')?.version).toBe('0.1.10');
  });

  it('offers the previous version to a system whose installer is still being built', () => {
    const releases = [app('0.1.4', 'x64-setup.exe'), app('0.1.3', 'x64-setup.exe', 'universal.dmg')];
    expect(latestInstaller(releases, 'windows')?.version).toBe('0.1.4');
    expect(latestInstaller(releases, 'mac')?.version).toBe('0.1.3');
    expect(latestInstaller(releases, 'linux')).toBeNull();
  });
});

describe('appReleases', () => {
  const answer = (...releases: ReturnType<typeof app>[]) => ({ ok: true, json: async () => releases.map((r) => ({ ...r, draft: false, prerelease: false })) });
  const fetchMock = vi.fn();
  let saved: Record<string, string>;

  beforeEach(() => {
    saved = {};
    vi.useFakeTimers();
    vi.resetModules();
    vi.stubGlobal('fetch', fetchMock.mockReset());
    vi.stubGlobal('localStorage', { getItem: (k: string) => saved[k] ?? null, setItem: (k: string, v: string) => void (saved[k] = v) });
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('sees a new release a minute later, without asking twice before that', async () => {
    const { appReleases } = await import('../appRelease');
    fetchMock.mockResolvedValueOnce(answer(app('0.1.3', 'x64-setup.exe'))).mockResolvedValueOnce(answer(app('0.1.4', 'x64-setup.exe')));
    expect((await appReleases())[0].tag_name).toBe('app-v0.1.3');
    await appReleases();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(60_000);
    expect((await appReleases())[0].tag_name).toBe('app-v0.1.4');
  });

  it('uses the last answer when GitHub refuses, and fails without one', async () => {
    const { appReleases } = await import('../appRelease');
    fetchMock.mockResolvedValueOnce({ ok: false, status: 403 });
    await expect(appReleases()).rejects.toThrow('403');
    vi.advanceTimersByTime(60_000);
    fetchMock.mockResolvedValueOnce(answer(app('0.1.4', 'x64-setup.exe')));
    await appReleases();
    vi.advanceTimersByTime(60_000);
    fetchMock.mockResolvedValueOnce({ ok: false, status: 403 });
    expect((await appReleases())[0].tag_name).toBe('app-v0.1.4');
  });
});
