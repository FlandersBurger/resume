import { ActivityRow } from "../../services/tenthings";

// Mongo's $dayOfWeek numbers, shown Monday first.
const DAYS = [
  { day: 2, label: "Mon" },
  { day: 3, label: "Tue" },
  { day: 4, label: "Wed" },
  { day: 5, label: "Thu" },
  { day: 6, label: "Fri" },
  { day: 7, label: "Sat" },
  { day: 1, label: "Sun" },
];
const HOURS = Array.from({ length: 24 }, (_, h) => h);

/** Played Rounds by weekday and hour, each cell shaded by its share of the busiest one. */
export function ActivityHeatmap({ rows, timezone }: { rows: ActivityRow[]; timezone: string }) {
  const counts = new Map(rows.map((r) => [`${r.day}-${r.hour}`, r.rounds]));
  const max = Math.max(1, ...rows.map((r) => r.rounds));
  const cell = { padding: 0, height: 20, border: "1px solid var(--border)" };

  return (
    <div style={{ overflowX: "auto" }}>
      <table style={{ borderCollapse: "collapse", width: "100%", fontSize: 11, tableLayout: "fixed" }}>
        <caption style={{ captionSide: "top", textAlign: "center", fontWeight: "bold", color: "inherit" }}>
          Rounds Played by Day and Hour ({timezone})
        </caption>
        <thead>
          <tr>
            <th style={{ width: 36 }} />
            {HOURS.map((h) => (
              <th key={h} style={{ textAlign: "center", fontWeight: "normal", color: "var(--text-muted)" }}>
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {DAYS.map(({ day, label }) => (
            <tr key={day}>
              <th style={{ fontWeight: "normal", paddingRight: 6 }}>{label}</th>
              {HOURS.map((hour) => {
                const rounds = counts.get(`${day}-${hour}`) ?? 0;
                return (
                  <td
                    key={hour}
                    title={`${label} ${hour}:00–${hour + 1}:00 · ${rounds.toLocaleString()} rounds`}
                    style={{ ...cell, backgroundColor: `rgba(78, 121, 167, ${(rounds / max).toFixed(3)})` }}
                  />
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
