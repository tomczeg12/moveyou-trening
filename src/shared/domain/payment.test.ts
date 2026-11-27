import { describe, expect, it } from "vitest";
import { allowedMethod, fmtIban, invoiceError, invoiceText, payOptions, paymentReminder, paymentTitle, validNip } from "./payment";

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

describe("formy płatności i faktura", () => {
  it("domyślnie gotówka i BLIK / przelew; Przelewy24 nigdy aktywne", () => {
    expect(payOptions(undefined)).toEqual(["cash", "transfer"]);
    expect(payOptions({ payMethods: ["invoice", "p24"] })).toEqual(["invoice"]);
    expect(allowedMethod({ payMethods: ["cash"] }, "onsite")).toBe(true);
    expect(allowedMethod({ payMethods: ["cash"] }, "blik")).toBe(false);
    expect(allowedMethod({ payMethods: ["transfer"] }, "blik")).toBe(true);
    expect(allowedMethod({ payMethods: ["invoice", "p24"] }, "p24")).toBe(false);
  });
  it("NIP z sumą kontrolną i dane do faktury", () => {
    expect(validNip("526-104-08-28")).toBe(true);
    expect(validNip("5261040827")).toBe(false);
    const ok = { name: "Firma", nip: "", street: "Prosta 1", postal: "00-001", city: "Warszawa", email: "" };
    expect(invoiceError(ok)).toBeNull();
    expect(invoiceError({ ...ok, postal: "00001" })).toMatch(/Kod pocztowy/);
    expect(invoiceError({ ...ok, nip: "123" })).toMatch(/NIP/);
    expect(invoiceError({ ...ok, name: " " })).toMatch(/nazwę/);
    expect(invoiceText(ok)).toBe("Firma · osoba prywatna · Prosta 1, 00-001 Warszawa");
  });
});
