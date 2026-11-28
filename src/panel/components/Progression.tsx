import { useState } from "react";
import { useStore } from "../data/store";
import { defaultStep, fmtKg, itemLabel, PROGRESSION_STEPS, roundKg, withTargetKg, type Progression } from "../../shared/domain/plan";
import type { Client, Program } from "../../shared/domain/types";
import { href } from "../router";

/** Wiersz „czas dołożyć ciężaru” z przyciskiem, który od razu wpisuje nowy ciężar do planu klienta. */
export function ProgressionRow({ client, program, prog, showClient }: { client: Client; program: Program; prog: Progression; showClient?: boolean }) {
  const s = useStore();
  const ex = s.exercises.find((e) => e.id === prog.item.exerciseId);
  const [step, setStep] = useState(() => defaultStep(ex));
  const [busy, setBusy] = useState(false);
  const target = roundKg(prog.lastKg + step);

  async function apply() {
    setBusy(true);
    try {
      // bierzemy aktualną wersję planu ze stanu, żeby nie nadpisać innej zmiany zrobionej chwilę wcześniej
      const current = s.programs.find((p) => p.id === program.id) ?? program;
      await s.saveProgram(withTargetKg(current, prog.item.id, target));
      s.toast(`${ex?.name ?? "Ćwiczenie"}: ${fmtKg(target)} kg od następnego treningu`);
    } finally {
      setBusy(false);
    }
  }

  return (
    <li className="prog-row">
      <span className="prog-what">
        {showClient && (
          <a href={href({ page: "klient", id: client.id })}>
            <b>{client.name}</b>
          </a>
        )}
        <span>
          <b className="lbl-inline">{itemLabel(prog.item)}</b> {ex?.name ?? "Ćwiczenie"}
        </span>
        <span className="muted small">
          ostatnio {fmtKg(prog.lastKg)} kg, wszystkie {prog.item.sets} serie na górze zakresu {prog.item.reps} powt.
        </span>
      </span>
      <span className="prog-actions">
        <select id={`step-${prog.item.id}`} aria-label="Krok progresji" value={step} onChange={(e) => setStep(Number(e.target.value))}>
          {PROGRESSION_STEPS.map((v) => (
            <option key={v} value={v}>
              +{fmtKg(v)} kg
            </option>
          ))}
        </select>
        <button className="btn small" disabled={busy} onClick={apply}>
          Ustaw {fmtKg(target)} kg
        </button>
      </span>
    </li>
  );
}

/**
 * „Zastosuj wszystkie”: nowe ciężary (domyślny krok ćwiczenia) we wszystkich pozycjach z listy – u jednego klienta
 * (profil) albo u wielu (pulpit). Jeden zapis na plan; aktualna wersja planu ze stanu, żeby nie nadpisać innej zmiany.
 */
export function ApplyAll({ items, program, list }: { items?: { program: Program; prog: Progression }[]; program?: Program; list?: Progression[] }) {
  const s = useStore();
  const [busy, setBusy] = useState(false);
  const all = items ?? (program && list ? list.map((prog) => ({ program, prog })) : []);
  if (all.length < 2) return null;
  async function applyAll() {
    setBusy(true);
    try {
      const byPlan = new Map<string, Progression[]>();
      for (const x of all) byPlan.set(x.program.id, [...(byPlan.get(x.program.id) ?? []), x.prog]);
      for (const [id, progs] of byPlan) {
        let p = s.programs.find((x) => x.id === id) ?? all.find((x) => x.program.id === id)!.program;
        for (const prog of progs) {
          const ex = s.exercises.find((e) => e.id === prog.item.exerciseId);
          p = withTargetKg(p, prog.item.id, roundKg(prog.lastKg + defaultStep(ex)));
        }
        await s.saveProgram(p);
      }
      const clients = new Set(all.map((x) => x.program.clientId)).size;
      s.toast(clients > 1 ? `Ustawiono nowe ciężary w ${all.length} ćwiczeniach u ${clients} klientów` : `Ustawiono nowe ciężary w ${all.length} ćwiczeniach`);
    } finally {
      setBusy(false);
    }
  }
  return (
    <button id="apply-all" className="btn ghost small" disabled={busy} onClick={applyAll} title="Każde ćwiczenie dostaje domyślny krok (np. +2,5 kg); inny krok ustawisz w wierszu">
      Zastosuj wszystkie ({all.length})
    </button>
  );
}
