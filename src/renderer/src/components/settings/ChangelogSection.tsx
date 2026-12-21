import type { ReactElement } from 'react';
import { useTranslation } from 'react-i18next';
import changelog from '../../../../../CHANGELOG.md?raw';

const badgeColors: Record<string, string> = {
  Added: 'success',
  Fixed: 'accent',
  Changed: 'muted',
  Security: 'danger',
  'Known issues': 'warning'
};

// Only dated releases belong in the app. Ignore Unreleased and the link definitions.
const releases = changelog
  .split(/^\[Unreleased\]:/m)[0]
  .split(/^## \[/m)
  .flatMap((section) => {
    const [header, ...groups] = section.split(/^### /m);
    const match = header.match(/^([\d.]+)\] - (\d{4}-\d{2}-\d{2})/);
    if (!match) return [];
    const [, version, date] = match;
    const entries = groups.flatMap((group) => {
      const [heading, ...items] = group.split(/^- /m);
      return items.map((item) => ({
        category: heading.trim(),
        text: item.trim().replace(/\s+/g, ' ').replace(/\[([^\]]+)\]\([^)]+\)/g, '$1').replaceAll('`', '')
      }));
    });
    return [{ version, date, entries }];
  });

export function ChangelogSection(): ReactElement {
  const { t, i18n } = useTranslation();
  const dates = new Intl.DateTimeFormat(i18n.language, { dateStyle: 'medium', timeZone: 'UTC' });
  return (
    <div className="settings-changelog">
      {releases.map(({ version, date, entries }, index) => (
        <details key={version} open={index === 0}>
          <summary>
            <time dateTime={date}>{dates.format(new Date(date))}</time>
            <strong>v{version}</strong>
          </summary>
          <ul>
            {entries.map(({ category, text }) => (
              <li key={text}>
                <span className={`badge badge-${badgeColors[category] ?? 'muted'}`}>
                  {t(`settings.changelog.${category}`, { defaultValue: category })}
                </span>
                <span lang="en">{text}</span>
              </li>
            ))}
          </ul>
        </details>
      ))}
    </div>
  );
}
