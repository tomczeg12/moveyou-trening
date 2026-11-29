import { useEffect, useState } from "react";
import { loadNotifPrefs, saveNotifPrefs, wanted, type NotifChannel, type NotifPrefs, type NotifRow } from "./notifPrefs";

/**
 * Tabela wyboru powiadomień: każdy rodzaj osobno push i e-mail. Zmiana zapisuje się od razu (jak przełącznik),
 * a status pod tabelą mówi, że zapisano.
 */
export function NotifPrefsTable({ rows, email }: { rows: NotifRow[]; email: string | null }) {
  const [p, setP] = useState<NotifPrefs | null>(null);
  const [state, setState] = useState<"" | "saving" | "saved" | string>("");
  useEffect(() => {
    loadNotifPrefs()
      .then(setP)
      .catch((e: Error) => (setP({}), setState(e.message)));
  }, []);
  if (!p) return <p className="np-note">Ładuję…</p>;
  const toggle = (channel: NotifChannel, row: NotifRow, on: boolean) => {
    const next: NotifPrefs = { ...p, [channel]: { ...(p[channel] ?? {}), [row.cat]: on } };
    setP(next);
    setState("saving");
    saveNotifPrefs(next)
      .then(() => setState("saved"))
      .catch((e: Error) => setState(e.message));
  };
  return (
    <div className="np">
      <table className="np-table">
        <thead>
          <tr>
            <th>Rodzaj</th>
            <th>Push</th>
            <th>E-mail</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.cat}>
              <td>
                <b>{r.label}</b>
                <small>{r.sub}</small>
              </td>
              <td className="np-c">
                <input id={`np-push-${r.cat}`} type="checkbox" aria-label={`${r.label}: push`} checked={wanted(p, "push", r.cat)} onChange={(e) => toggle("push", r, e.target.checked)} />
              </td>
              <td className="np-c">
                {r.noEmail ? (
                  <span className="np-na" title="Tylko push – e-mail przyszedłby za późno">–</span>
                ) : (
                  <input id={`np-email-${r.cat}`} type="checkbox" aria-label={`${r.label}: e-mail`} checked={wanted(p, "email", r.cat)} onChange={(e) => toggle("email", r, e.target.checked)} />
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="np-note" aria-live="polite">
        {state === "saving" ? "Zapisuję…" : state === "saved" ? "Zapisano ✓" : state || `E-maile przychodzą na ${email ?? "adres konta"}. Push działa na urządzeniach, na których włączono powiadomienia.`}
      </p>
    </div>
  );
}
