import { describe, expect, it } from "vitest";
import { parsePeople, phoneDigits, qrPath, smsUrl, whatsappUrl } from "./invite";

describe("zaproszenia", () => {
  it("numer telefonu do formatu międzynarodowego", () => {
    expect(phoneDigits("600 100 200")).toBe("48600100200");
    expect(phoneDigits("+48 600-100-200")).toBe("48600100200");
    expect(phoneDigits("0049 151 2345678")).toBe("491512345678");
    expect(whatsappUrl("600100200", "a b")).toBe("https://wa.me/48600100200?text=a%20b");
    expect(smsUrl("600100200", "x")).toBe("sms:+48600100200?&body=x");
  });

  it("wklejona lista osób: przecinki, średniki, tabulatory, bez separatorów", () => {
    const list = parsePeople(
      ["Anna Nowak, ANNA@example.com, 600 100 200", "Piotr Zieliński;piotr@example.com", "Ola Lis\tola@example.com\t+48 501 502 503", "Jan Kowalski jan@example.com 600100300", "", "kasia@example.com", "Tomek, tomek@zly"].join("\n"),
    );
    expect(list.map((p) => [p.name, p.email, p.phone])).toEqual([
      ["Anna Nowak", "anna@example.com", "600 100 200"],
      ["Piotr Zieliński", "piotr@example.com", ""],
      ["Ola Lis", "ola@example.com", "+48 501 502 503"],
      ["Jan Kowalski", "jan@example.com", "600100300"],
      ["", "kasia@example.com", ""],
      ["Tomek", "", ""],
    ]);
    expect(list[4].problem).toBe("brak imienia");
    expect(list[5].problem).toBe("błędny e-mail: tomek@zly");
  });

  it("kod QR ma kwadratowy rozmiar i treść", () => {
    const q = qrPath("https://trening.moveyou.pl/?email=a%40b.pl");
    expect(q.size).toBeGreaterThan(20);
    expect(q.d.length).toBeGreaterThan(100);
  });
});
