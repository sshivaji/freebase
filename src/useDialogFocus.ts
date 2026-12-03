import { useEffect, useRef } from "react";

/** Keep keyboard and assistive-technology focus inside the open modal, then
 * return to its opener. This also stops hidden notation from spoiling practice. */
export function useDialogFocus(dialog: string | null, close: () => void) {
  const lastOutside = useRef<HTMLElement | null>(null);
  useEffect(() => {
    const remember = (event: Event) => {
      const target = event.target;
      if (target instanceof HTMLElement && !target.closest(".fb-overlay"))
        lastOutside.current = event.type === "pointerdown" ? target.closest<HTMLElement>("button, a, input, textarea, select, summary, [tabindex]") : target;
    };
    document.addEventListener("focusin", remember, true);
    document.addEventListener("pointerdown", remember, true);
    return () => { document.removeEventListener("focusin", remember, true); document.removeEventListener("pointerdown", remember, true); };
  }, []);
  useEffect(() => {
    if (!dialog) return;
    const panel = document.querySelector<HTMLElement>(".fb-overlay > [role=dialog]");
    if (!panel) return;
    const opener = lastOutside.current || (document.activeElement instanceof HTMLElement && !panel.contains(document.activeElement) ? document.activeElement : null);
    const backgrounds = [...document.querySelectorAll<HTMLElement>(".fb-app > .fb-header, .fb-app > .fb-shell")];
    const inert = backgrounds.map((element) => element.inert), overflow = document.body.style.overflow;
    backgrounds.forEach((element) => { element.inert = true; });
    document.body.style.overflow = "hidden";
    const controls = () => [...panel.querySelectorAll<HTMLElement>('button, input, textarea, select, a[href], summary, [tabindex]')]
      .filter((element) => !element.matches(':disabled, [tabindex="-1"]') && element.getClientRects().length > 0);
    panel.tabIndex = -1;
    if (!panel.contains(document.activeElement)) (panel.querySelector<HTMLElement>('input:not(:disabled), textarea:not(:disabled), select:not(:disabled)') || controls()[0] || panel).focus();
    const key = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault(); event.stopPropagation();
        const promotion = panel.querySelector<HTMLButtonElement>(".fb-promotion button:last-child");
        if (promotion) promotion.click(); else close();
      } else if (event.key === "Tab") {
        const available = controls(), first = available[0] || panel, last = available.at(-1) || panel;
        if (event.shiftKey && (document.activeElement === first || document.activeElement === panel || !panel.contains(document.activeElement))) { event.preventDefault(); last.focus(); }
        else if (!event.shiftKey && (document.activeElement === last || document.activeElement === panel || !panel.contains(document.activeElement))) { event.preventDefault(); first.focus(); }
      }
    };
    document.addEventListener("keydown", key, true);
    return () => {
      document.removeEventListener("keydown", key, true);
      backgrounds.forEach((element, index) => { element.inert = inert[index]; });
      document.body.style.overflow = overflow;
      if (opener?.isConnected && !opener.closest("[inert]")) opener.focus();
    };
    // close always invokes the same state setter; dialog owns this lifecycle.
  }, [dialog]);
}
