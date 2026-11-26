/** Gotowe odpowiedzi trenera: jedno dotknięcie zamiast pisania od zera (przegląd treningu i zapis sesji). */
export const QUICK_REPLIES = ["Super trening! 💪", "Tak trzymaj.", "Następnym razem +2,5 kg.", "Zostań przy tym ciężarze, popraw technikę.", "Za ciężko – zejdź o 2,5 kg.", "Pamiętaj o pełnym zakresie ruchu.", "Jak samopoczucie po treningu? Daj znać."];

/** Dokleja gotową odpowiedź do komentarza. */
export const appendReply = (text: string, q: string) => (text.trim() ? `${text.trim()} ${q}` : q);
