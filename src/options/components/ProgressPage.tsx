import { useState } from 'react';
import { sendToWorker, type ProgressSnapshot } from '../../shared/messages';
import { focusStreak, recentDays, recentWeeks, todayStats } from '../../shared/stats';
import { formatMinutes, useNow } from '../../ui/hooks';
import { AchievementsSection } from './AchievementsSection';
import { BarChart } from './BarChart';
import { Section } from './Section';

const shortDate = (key: string) =>
  new Date(`${key}T12:00:00`).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });

export function ProgressPage({ progress }: { progress: ProgressSnapshot }) {
  const now = useNow(60_000);
  const [confirming, setConfirming] = useState(false);
  const { stats } = progress;
  const streak = focusStreak(stats, now);
  const days = recentDays(stats, now, 14);
  const week = recentWeeks(stats, now, 1)[0]!;
  const tiles = [
    { value: formatMinutes(todayStats(stats, now).focusMinutes), label: 'Focused today' },
    { value: formatMinutes(week.focusMinutes), label: 'This week' },
    { value: `${streak.current} day${streak.current === 1 ? '' : 's'}`, label: 'Streak' },
    { value: String(stats.totalIntercepted), label: 'Distractions caught' },
  ];

  return (
    <>
      <Section id="statistics" title="Progress">
        <div className="stat-tiles">
          {tiles.map((t) => (
            <div key={t.label} className="card stat-tile">
              <span className="stat-value">{t.value}</span>
              <span className="stat-label">{t.label}</span>
            </div>
          ))}
        </div>
        <div className="card chart-card">
          {stats.totalFocusMinutes === 0 ? (
            <div className="empty">Your focus time shows up here after your first session.</div>
          ) : (
            <BarChart
              title="Daily focus"
              subtitle="Last 14 days"
              data={days.map((d) => ({
                key: d.key,
                label: shortDate(d.key),
                value: d.day.focusMinutes,
                details: [
                  `${d.day.focusSessions} session${d.day.focusSessions === 1 ? '' : 's'} completed`,
                ],
              }))}
              format={(v) => formatMinutes(v)}
              axis={[shortDate(days[0]!.key), 'Today']}
            />
          )}
        </div>
      </Section>

      <AchievementsSection progress={progress} />

      <div className="danger-zone">
        {confirming ? (
          <>
            <span>Clear your counts and focus history? Achievements are kept.</span>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => setConfirming(false)}
            >
              Cancel
            </button>
            <button
              type="button"
              className="btn btn-danger btn-sm"
              onClick={() =>
                void sendToWorker({ type: 'RESET_STATS' }).then(() => setConfirming(false))
              }
            >
              Yes, clear
            </button>
          </>
        ) : (
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={() => setConfirming(true)}
          >
            Clear statistics
          </button>
        )}
      </div>
    </>
  );
}
