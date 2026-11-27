import { href, type SettingsTab } from "../router";
import { useOrg, type Org } from "../org";
import { useDevice } from "../../shared/device";
import { StudioSettingsPage } from "./StudioSettings";
import { Trainers } from "./Trainers";
import { FeedbackList } from "./FeedbackList";
import { Exercises } from "./Exercises";

export interface SettingsItem {
  v: SettingsTab;
  label: string;
  badge?: number;
}

/**
 * Podstrony ustawień (sprawy okazjonalne) w kolejności z menu: organizacja, zespół, biblioteka ćwiczeń, zgłoszenia.
 * Trener bez roli administratora ma tylko bibliotekę ćwiczeń; ćwiczenia wybiera się też bezpośrednio w planie.
 */
export function settingsItems(org: Org, admin: boolean): SettingsItem[] {
  if (!admin) return [{ v: "cwiczenia", label: "Biblioteka ćwiczeń" }];
  return [
    { v: "organizacja", label: org.solo ? "Cennik i zasady" : "Organizacja" },
    { v: "zespol", label: "Zespół" },
    { v: "cwiczenia", label: "Biblioteka ćwiczeń" },
    { v: "zgloszenia", label: "Zgłoszenia", badge: org.openRequests },
  ];
}
export const currentSetting = (items: SettingsItem[], tab?: SettingsTab): SettingsTab => items.find((t) => t.v === tab)?.v ?? items[0].v;

/**
 * Ustawienia: na komputerze podstrony są w menu bocznym pod „Ustawienia”; na telefonie (bez menu bocznego)
 * nad treścią jest pasek podstron.
 */
export function Settings({ tab, me, admin }: { tab?: SettingsTab; me: string | null; admin: boolean }) {
  const org = useOrg();
  const { layout } = useDevice();
  const items = settingsItems(org, admin);
  const cur = currentSetting(items, tab);
  return (
    <>
      {layout === "phone" && items.length > 1 && (
        <div className="page settings-head">
          <nav className="tabs settings-tabs" aria-label="Ustawienia">
            {items.map((t) => (
              <a key={t.v} aria-current={cur === t.v ? "page" : undefined} href={href({ page: "ustawienia", tab: t.v })}>
                {t.label}
                {!!t.badge && <span className="badge num">{t.badge}</span>}
              </a>
            ))}
          </nav>
        </div>
      )}
      {cur === "organizacja" ? <StudioSettingsPage /> : cur === "zespol" ? <Trainers me={me} /> : cur === "zgloszenia" ? <FeedbackList /> : <Exercises admin={admin} />}
    </>
  );
}
