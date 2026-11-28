import { useState } from "react";
import type { Client } from "../../shared/domain/types";
import { useStore } from "../data/store";
import { inviteLink, inviteText, mailtoUrl, qrPath, smsUrl, whatsappUrl } from "../invite";

/** Kod QR do zeskanowania aparatem: otwiera aplikację z wpisanym adresem klienta. */
export function QrCode({ text, label }: { text: string; label: string }) {
  const { size, d } = qrPath(text);
  return (
    <svg className="qr" viewBox={`-3 -3 ${size + 6} ${size + 6}`} role="img" aria-label={label} shapeRendering="crispEdges">
      <rect x={-3} y={-3} width={size + 6} height={size + 6} fill="#fff" />
      <path d={d} fill="#0a0a0b" />
    </svg>
  );
}

async function copy(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

/** Gotowe zaproszenie do aplikacji: WhatsApp, SMS, e-mail, udostępnianie z telefonu, kopiowanie i kod QR. */
export function InviteActions({ client, compact }: { client: Pick<Client, "name" | "email" | "phone">; compact?: boolean }) {
  const s = useStore();
  const text = inviteText(client);
  const [showQr, setShowQr] = useState(false);
  const [copied, setCopied] = useState(false);
  const canShare = typeof navigator !== "undefined" && typeof navigator.share === "function";
  const doCopy = async () => {
    if (await copy(text)) {
      setCopied(true);
      s.toast("Skopiowano zaproszenie");
    } else s.toast("Przeglądarka zablokowała kopiowanie. Zaznacz tekst i skopiuj ręcznie.", "error");
  };
  const sz = compact ? "small" : "";

  // pełne okno: równorzędne kafelki z opisem (żadna opcja nie jest wyróżniona); lista kilku osób: małe przyciski
  if (!compact)
    return (
      <div className="invite">
        <div className="invite-tiles">
          {canShare && (
            <button type="button" className="invite-tile" onClick={() => void navigator.share({ title: "MOVEYOU", text }).catch(() => undefined)}>
              <b>Udostępnij…</b>
              <small>wybierz aplikację w telefonie</small>
            </button>
          )}
          <a className="invite-tile" href={whatsappUrl(client.phone ?? "", text)} target="_blank" rel="noreferrer">
            <b>WhatsApp</b>
            <small>{client.phone ? `wiadomość do ${client.phone}` : "wybierzesz odbiorcę w WhatsAppie"}</small>
          </a>
          {client.phone && (
            <a className="invite-tile" href={smsUrl(client.phone, text)}>
              <b>SMS</b>
              <small>wiadomość z telefonu</small>
            </a>
          )}
          {client.email && (
            <a className="invite-tile" href={mailtoUrl(client.email, text)}>
              <b>E-mail</b>
              <small>do {client.email}</small>
            </a>
          )}
          <button type="button" className="invite-tile" onClick={() => void doCopy()}>
            <b>{copied ? "Skopiowano ✓" : "Kopiuj"}</b>
            <small>wkleisz, gdzie chcesz</small>
          </button>
          <button type="button" className="invite-tile" aria-expanded={showQr} onClick={() => setShowQr((x) => !x)}>
            <b>{showQr ? "Ukryj kod QR" : "Kod QR"}</b>
            <small>klient skanuje aparatem</small>
          </button>
        </div>
        {showQr && (
          <div className="invite-qr">
            <QrCode text={inviteLink(client)} label={`Kod QR z linkiem do aplikacji dla ${client.name}`} />
            <p className="muted small">Klient skanuje kod aparatem telefonu. Aplikacja otworzy się z wpisanym adresem {client.email || "e-mail"}.</p>
          </div>
        )}
        <details className="invite-text">
          <summary>Treść zaproszenia</summary>
          <textarea readOnly rows={6} value={text} onFocus={(e) => e.currentTarget.select()} />
        </details>
      </div>
    );

  return (
    <div className={`invite ${compact ? "compact" : ""}`}>
      <div className="invite-actions">
        {canShare && (
          <button className={`btn ghost ${sz}`} onClick={() => void navigator.share({ title: "MOVEYOU", text }).catch(() => undefined)}>
            Udostępnij…
          </button>
        )}
        <a className={`btn ghost ${sz}`} href={whatsappUrl(client.phone ?? "", text)} target="_blank" rel="noreferrer">
          WhatsApp
        </a>
        {client.phone && (
          <a className={`btn ghost ${sz}`} href={smsUrl(client.phone, text)}>
            SMS
          </a>
        )}
        {client.email && (
          <a className={`btn ghost ${sz}`} href={mailtoUrl(client.email, text)}>
            E-mail
          </a>
        )}
        <button className={`btn ghost ${sz}`} onClick={() => void doCopy()}>
          {copied ? "Skopiowano" : "Kopiuj"}
        </button>
      </div>
    </div>
  );
}
