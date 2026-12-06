import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

// ─────────────────────────────────────────────────────────────────────────────
// Dicas — o tooltip dos OITO apps, montado UMA vez (main.tsx de cada app).
//
// Em vez de embrulhar cada botão num <Tooltip>, ele escuta a página inteira e
// mostra a dica de quem está sob o ponteiro (ou recebeu foco pelo teclado):
//
//   data-dica="…"        sempre mostra esse texto
//   title="…"            mostra (e o tira do elemento, senão o navegador
//                        mostraria a dica nativa por cima, um segundo depois)
//   aria-label="…"       mostra SÓ em botão/link sem texto visível — botão
//                        com rótulo escrito não precisa de dica repetindo
//
// ⚠️ Botão só de ícone ganha nome com `aria-label`: é ele que vira a dica E o
// nome para leitor de tela. Uma palavra ou duas — tooltip longo é texto
// explicativo, e tela sem texto explicativo é regra.
// ⚠️ O `title` sai do elemento ao passar o mouse e vira `data-dica` (e
// `aria-label`, se faltava). O React só regrava atributo quando a prop MUDA,
// então isso não briga com o render.
// ⚠️ Nada aparece com botão do mouse apertado (arrastar card, selecionar).
// ─────────────────────────────────────────────────────────────────────────────

const ATRASO_MS = 350;
const ALVO = "button, a, [role='button'], [role='switch'], [role='tab'], [data-dica], [title]";

function textoDaDica(el: HTMLElement): string | null {
  const d = el.getAttribute("data-dica");
  if (d) return d;
  const t = el.getAttribute("title");
  if (t) {
    // A dica nativa sairia por cima da nossa: o texto muda de casa.
    el.setAttribute("data-dica", t);
    if (!el.getAttribute("aria-label") && !(el.textContent ?? "").trim()) el.setAttribute("aria-label", t);
    el.removeAttribute("title");
    return t;
  }
  const a = el.getAttribute("aria-label");
  if (a && !(el.textContent ?? "").trim()) return a;
  return null;
}

/** Sobe do alvo até achar quem tem dica (o ícone dentro do botão não tem). */
function quemTemDica(start: EventTarget | null): { el: HTMLElement; texto: string } | null {
  let el = start instanceof Element ? start.closest<HTMLElement>(ALVO) : null;
  for (let i = 0; el && i < 4; i++) {
    const texto = textoDaDica(el);
    if (texto) return { el, texto };
    el = el.parentElement?.closest<HTMLElement>(ALVO) ?? null;
  }
  return null;
}

type Dica = { texto: string; x: number; y: number; acima: boolean };

export function Dicas() {
  const [dica, setDica] = useState<Dica | null>(null);
  const timer = useRef<number | null>(null);
  const atual = useRef<HTMLElement | null>(null);
  const caixa = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const limpar = () => {
      if (timer.current) window.clearTimeout(timer.current);
      timer.current = null;
      atual.current = null;
      setDica(null);
    };
    const mostrar = (el: HTMLElement, texto: string, imediato = false) => {
      if (atual.current === el) return;
      if (timer.current) window.clearTimeout(timer.current);
      atual.current = el;
      setDica(null);
      timer.current = window.setTimeout(() => {
        if (!el.isConnected || atual.current !== el) return;
        const r = el.getBoundingClientRect();
        if (r.width === 0 && r.height === 0) return;
        const acima = r.top > 40;
        setDica({ texto, x: r.left + r.width / 2, y: acima ? r.top - 6 : r.bottom + 6, acima });
      }, imediato ? 0 : ATRASO_MS);
    };

    const aoPassar = (e: PointerEvent) => {
      if (e.pointerType === "touch" || e.buttons !== 0) return;
      const achou = quemTemDica(e.target);
      if (!achou) { if (atual.current && !atual.current.contains(e.target as Node)) limpar(); return; }
      mostrar(achou.el, achou.texto);
    };
    const aoSair = (e: PointerEvent) => {
      if (atual.current && !atual.current.contains(e.relatedTarget as Node | null)) limpar();
    };
    const aoFocar = (e: FocusEvent) => {
      const alvo = e.target as HTMLElement | null;
      if (!alvo || !alvo.matches?.(":focus-visible")) return;
      const achou = quemTemDica(alvo);
      if (achou) mostrar(achou.el, achou.texto, true);
    };
    const aoTeclar = (e: KeyboardEvent) => { if (e.key === "Escape") limpar(); };

    document.addEventListener("pointerover", aoPassar, true);
    document.addEventListener("pointerout", aoSair, true);
    document.addEventListener("pointerdown", limpar, true);
    document.addEventListener("focusin", aoFocar, true);
    document.addEventListener("focusout", limpar, true);
    document.addEventListener("keydown", aoTeclar, true);
    window.addEventListener("scroll", limpar, true);
    window.addEventListener("blur", limpar);
    return () => {
      limpar();
      document.removeEventListener("pointerover", aoPassar, true);
      document.removeEventListener("pointerout", aoSair, true);
      document.removeEventListener("pointerdown", limpar, true);
      document.removeEventListener("focusin", aoFocar, true);
      document.removeEventListener("focusout", limpar, true);
      document.removeEventListener("keydown", aoTeclar, true);
      window.removeEventListener("scroll", limpar, true);
      window.removeEventListener("blur", limpar);
    };
  }, []);

  // Não deixa a dica sair pela borda da janela.
  const [desvio, setDesvio] = useState(0);
  useEffect(() => {
    if (!dica || !caixa.current) { setDesvio(0); return; }
    const r = caixa.current.getBoundingClientRect();
    const margem = 6;
    if (r.left < margem) setDesvio(margem - r.left);
    else if (r.right > window.innerWidth - margem) setDesvio(window.innerWidth - margem - r.right);
    else setDesvio(0);
  }, [dica]);

  if (!dica || typeof document === "undefined") return null;
  return createPortal(
    <div
      ref={caixa}
      role="tooltip"
      style={{
        position: "fixed",
        left: dica.x + desvio,
        top: dica.y,
        transform: `translate(-50%, ${dica.acima ? "-100%" : "0"})`,
        zIndex: 2147483000,
        pointerEvents: "none",
      }}
      className="max-w-[16rem] rounded-md bg-foreground px-2 py-1 text-center text-xs font-medium leading-snug text-background shadow-md animate-in fade-in-0 zoom-in-95"
    >
      {dica.texto}
    </div>,
    document.body,
  );
}
