import { href, type SettingsTab } from "../router";
import { useOrg } from "../org";
import { StudioSettingsPage } from "./StudioSettings";
import { Trainers } from "./Trainers";
import { FeedbackList } from "./FeedbackList";
import { Exercises } from "./Exercises";

/**
 * Ustawienia (sprawy okazjonalne): organizacja, zespół, zgłoszenia i biblioteka ćwiczeń.
 * Trener bez roli administratora widzi tylko bibliotekę ćwiczeń; ćwiczenia wybiera się też bezpośrednio w planie.
 */
export function Settings({ tab, me, admin }: { tab?: SettingsTab; me: string | null; admin: boolean }) {
  const org = useOrg();
  const tabs: { v: SettingsTab; label: string; badge?: number }[] = [
    ...(admin
      ? ([
          { v: "organizacja", label: org.solo ? "Cennik i zasady" : "Organizacja" },
          { v: "zespol", label: "Zespół" },
          { v: "zgloszenia", label: "Zgłoszenia", badge: org.openRequests },
        ] as const)
      : []),
    { v: "cwiczenia", label: "Biblioteka ćwiczeń" },
  ];
  const cur = tabs.find((t) => t.v === tab)?.v ?? tabs[0].v;
  return (
    <div className="settings">
      <div className="page settings-head">
        <span className="eyebrow">Ustawienia</span>
        <nav className="tabs settings-tabs" role="tablist" aria-label="Ustawienia">
          {tabs.map((t) => (
            <a key={t.v} role="tab" aria-selected={cur === t.v} href={href({ page: "ustawienia", tab: t.v })}>
              {t.label}
              {!!t.badge && <span className="badge num">{t.badge}</span>}
            </a>
          ))}
        </nav>
      </div>
      {cur === "organizacja" ? <StudioSettingsPage /> : cur === "zespol" ? <Trainers me={me} /> : cur === "zgloszenia" ? <FeedbackList /> : <Exercises admin={admin} />}
    </div>
  );
}
