import type { StatusSnapshot } from '../../shared/types';
import { formatMinutes } from '../../ui/hooks';

export function StatsRow({ status }: { status: StatusSnapshot }) {
  const tiles = [
    { value: String(status.today.intercepted), label: 'Caught today' },
    { value: formatMinutes(status.today.focusMinutes), label: 'Focus today' },
    { value: String(status.streak.current), label: 'Day streak' },
  ];
  return (
    <section className="tiles" aria-label="Today">
      {tiles.map((t) => (
        <div key={t.label} className="tile">
          <span className="tile-value">{t.value}</span>
          <span className="tile-label">{t.label}</span>
        </div>
      ))}
    </section>
  );
}
