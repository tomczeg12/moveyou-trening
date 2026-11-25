import { describe, expect, it } from "vitest";
import { fmtIban, paymentReminder, paymentTitle } from "./payment";

const pay = { recipient: "MOVEYOU Tomasz Szeląg", iban: "61109010140000071219812874", blik: "600 100 200", title: "{pakiet} – {klient}", note: "" };
const pkg = { name: "Pakiet 8 sesji", price: 1400 };

describe("dane do płatności", () => {
  it("IBAN w grupach z PL i tytuł z szablonu", () => {
    expect(fmtIban("61109010140000071219812874")).toBe("PL61 1090 1014 0000 0712 1981 2874");
    expect(paymentTitle(pay, pkg, "Maja Zagubień")).toBe("Pakiet 8 sesji – Maja Zagubień");
  });
  it("przypomnienie zawiera kwotę, konto, BLIK i tytuł", () => {
    const t = paymentReminder(pay, pkg, "Maja Zagubień");
    expect(t).toContain("Cześć Maja!");
    expect(t).toContain("PL61 1090");
    expect(t).toContain("BLIK na telefon: 600 100 200");
    expect(t).toContain("Tytuł: Pakiet 8 sesji – Maja Zagubień");
  });
});
