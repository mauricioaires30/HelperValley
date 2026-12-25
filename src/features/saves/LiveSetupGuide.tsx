import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useSaveStore } from '@/store/saveStore';
import { ItemIcon } from '@/ui';
import { detectPlatform, type Platform } from '@/save/platform';
import { supportsDirectoryAccess } from '@/save/sources';
import { APP_RELEASES_URL, appReleases, latestInstaller, type AppRelease } from './appRelease';

const PLATFORMS: Platform[] = ['windows', 'mac', 'linux'];

/** The download button for this system, always with the newest version out. */
export function DownloadApp() {
  const { t } = useTranslation();
  const [platform, setPlatform] = useState<Platform>(detectPlatform);
  const [releases, setReleases] = useState<AppRelease[] | 'loading' | 'error'>('loading');

  useEffect(() => {
    let alive = true;
    const load = () => {
      if (document.visibilityState !== 'visible') return;
      appReleases()
        .then((found) => alive && setReleases(found))
        .catch(() => alive && setReleases('error'));
    };
    load();
    // A version released while the site was open shows up on coming back to it.
    document.addEventListener('visibilitychange', load);
    return () => {
      alive = false;
      document.removeEventListener('visibilitychange', load);
    };
  }, []);

  const none = Array.isArray(releases) && releases.length === 0;
  const installer = Array.isArray(releases) ? latestInstaller(releases, platform) : null;

  return (
    <div className="download-app">
      <div className="calendar__nav" role="tablist">
        {PLATFORMS.map((p) => (
          <button key={p} role="tab" aria-selected={p === platform} className={p === platform ? 'button button--primary' : 'button'} onClick={() => setPlatform(p)}>
            {t(`saves.os.${p}`)}
          </button>
        ))}
      </div>
      {releases === 'loading' && <p className="cc-summary__hint">{t('saves.app.checking')}</p>}
      {none && <p className="cc-summary__hint">{t('saves.app.soon')}</p>}
      {releases !== 'loading' && !none && !installer && (
        <a className="button" href={APP_RELEASES_URL} target="_blank" rel="noreferrer">
          {t('saves.app.releases')}
        </a>
      )}
      {installer && (
        <a className="button button--primary download-app__button" href={installer.asset.browser_download_url}>
          <ItemIcon id="(O)176" scale={1} tooltip={false} />
          {t('saves.app.download', { os: t(`saves.os.${platform}`), version: installer.version })}
        </a>
      )}
      <p className="cc-summary__hint">{t(`saves.app.unsigned.${platform}`)}</p>
    </div>
  );
}

function Guide() {
  const { t } = useTranslation();
  const connectDirectory = useSaveStore((s) => s.connectDirectory);
  return (
    <div className="live-guide__ways">
      <div className="live-guide__way">
        <h3>{t('saves.how.hostTitle')}</h3>
        <p className="cc-summary__hint">{t('saves.how.hostWho')}</p>
        <ol>
          <li>
            {t('saves.how.host1')}
            <DownloadApp />
          </li>
          <li>
            {t('saves.how.host2')}{' '}
            {supportsDirectoryAccess() && (
              <button className="button button--primary" onClick={() => void connectDirectory()}>
                <ItemIcon id="(BC)130" scale={1} tooltip={false} />
                {t('saves.open')}
              </button>
            )}
          </li>
          <li>{t('saves.how.host3')}</li>
        </ol>
      </div>
      <div className="live-guide__way">
        <h3>{t('saves.how.guestTitle')}</h3>
        <p className="cc-summary__hint">{t('saves.how.guestWho')}</p>
        <ol>
          <li>{t('saves.how.guest1')}</li>
          <li>{t('saves.how.guest2')}</li>
          <li>{t('saves.how.guest3')}</li>
        </ol>
      </div>
    </div>
  );
}

/** How the site works: your own saves through the app, or someone else's room with a code. Folded once a folder is connected. */
export function LiveSetupGuide({ folded = false }: { folded?: boolean }) {
  const { t } = useTranslation();
  if (folded) {
    return (
      <details className="live-guide box">
        <summary>{t('saves.how.toggle')}</summary>
        <Guide />
      </details>
    );
  }
  return (
    <section className="live-guide box">
      <h2>{t('saves.how.title')}</h2>
      <Guide />
    </section>
  );
}
