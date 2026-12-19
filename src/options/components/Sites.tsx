import { useState } from 'react';
import { matchPatternsFor } from '../../detection/website-detector';
import { createCustomSite } from '../../shared/settings';
import type { Settings, SiteRule } from '../../shared/types';
import { Toggle } from '../../ui/components/controls';
import { WebsiteIcon } from '../../ui/components/WebsiteIcon';
import type { SettingsUpdater } from './Section';

/** Which sites count as distracting: switch them on or off, or add your own. */
export function Sites({ settings, update }: { settings: Settings; update: SettingsUpdater }) {
  const [input, setInput] = useState('');
  const [message, setMessage] = useState<{ text: string; error: boolean } | null>(null);

  const addSite = async () => {
    const site = createCustomSite(input, settings.sites);
    if (!site) {
      setMessage({
        text: "That doesn't look like a new website (try twitch.tv).",
        error: true,
      });
      return;
    }
    // Must run directly from the click so Chrome shows its permission prompt.
    const granted = await chrome.permissions.request({
      origins: site.domains.flatMap(matchPatternsFor),
    });
    if (!granted) {
      setMessage({
        text: `Chrome didn't get permission for ${site.domains[0]}, so it wasn't added.`,
        error: true,
      });
      return;
    }
    await update((s) => ({ ...s, sites: [...s.sites, site] }));
    setInput('');
    setMessage({ text: `Added ${site.name}. Reload any tabs already open on it.`, error: false });
  };

  const removeSite = async (site: SiteRule) => {
    await update((s) => ({ ...s, sites: s.sites.filter((x) => x.id !== site.id) }));
    await chrome.permissions
      .remove({ origins: site.domains.flatMap(matchPatternsFor) })
      .catch(() => false);
  };

  return (
    <div className="card">
      <div className="site-grid">
        {settings.sites.map((site) => (
          <div key={site.id} className="site-cell">
            <WebsiteIcon site={site} size={26} decorative />
            <span className="row-title">{site.name}</span>
            {!site.builtIn && (
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => void removeSite(site)}
                aria-label={`Remove ${site.name}`}
              >
                Remove
              </button>
            )}
            <Toggle
              checked={site.enabled}
              label={`Watch ${site.name}`}
              onChange={(enabled) =>
                void update((s) => ({
                  ...s,
                  sites: s.sites.map((x) => (x.id === site.id ? { ...x, enabled } : x)),
                }))
              }
            />
          </div>
        ))}
      </div>
      <form
        className="row add-site"
        onSubmit={(e) => {
          e.preventDefault();
          void addSite();
        }}
      >
        <input
          className="text-input"
          placeholder="Add another, like twitch.tv"
          value={input}
          aria-label="Website domain"
          aria-invalid={message?.error ? true : undefined}
          onChange={(e) => {
            setInput(e.target.value);
            setMessage(null);
          }}
        />
        <button type="submit" className="btn btn-soft" disabled={!input.trim()}>
          Add
        </button>
      </form>
      {message && (
        <p className={`form-message site-message ${message.error ? 'error' : ''}`} role="status">
          {message.text}
        </p>
      )}
    </div>
  );
}
