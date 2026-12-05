import { Component, type ErrorInfo, type ReactNode } from "react";
import { reportError } from "./feedback";

/**
 * Złapany błąd widoku: zamiast białego ekranu komunikat z „Odśwież”, a błąd trafia do zgłoszeń
 * (administrator widzi go w panelu → Zgłoszenia).
 */
export class ErrorBoundary extends Component<{ source: "app" | "panel"; children: ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    reportError(Object.assign(error, { stack: `${error.stack ?? ""}\n${info.componentStack ?? ""}` }), this.props.source, "widok");
  }

  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div style={{ minHeight: "80vh", display: "grid", placeItems: "center", padding: 24, color: "var(--fg, #F3F1EC)", background: "var(--bg, #0A0A0B)", fontFamily: "Montserrat, Arial, sans-serif" }}>
        <div style={{ maxWidth: 420, display: "flex", flexDirection: "column", gap: 14 }}>
          <b style={{ fontSize: 22 }}>Coś poszło nie tak</b>
          <span style={{ color: "var(--muted, #8D8D92)", fontSize: 14 }}>Błąd został automatycznie zgłoszony. Twoje treningi są zapisane w telefonie – odśwież stronę i spróbuj ponownie.</span>
          <button onClick={() => location.reload()} style={{ background: "#C8F27C", color: "#0A0A0B", border: 0, padding: "14px 20px", fontWeight: 700, letterSpacing: ".16em", textTransform: "uppercase", fontSize: 11, cursor: "pointer" }}>
            Odśwież
          </button>
          <small style={{ color: "var(--muted, #8D8D92)" }}>{this.state.error.message}</small>
        </div>
      </div>
    );
  }
}
