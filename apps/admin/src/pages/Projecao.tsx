import { useCallback, useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, Maximize2, Minimize2, Pause, Play } from "lucide-react";
import { useParamUrl } from "@carbo/shell";
import MapaAoVivo from "./MapaAoVivo";
import { MetasProjecao } from "@/components/projecao/MetasProjecao";
import { RastreioProjecao } from "@/components/projecao/RastreioProjecao";
import { TELAS_PROJECAO, proximaTela, tempoDaUrl, type TelaProjecao } from "@/lib/projecao";

// ─────────────────────────────────────────────────────────────────────────────
// Projeção — `/projecao` (18/12/2026, pedido do dono do processo). Uma tela
// para ficar aberta na TV, que troca sozinha a cada 60 s entre telas do
// sistema: Mapa ao vivo → Metas dos vendedores → Rastreio de vendas.
//
//   ?tela=mapa|metas|rastreio   a tela em cena (a troca grava sem empilhar histórico)
//   ?tempo=90                   segundos por tela (10 a 600; padrão 60)
//
// As telas originais NÃO mudam: o mapa é a própria página (`MapaAoVivo`, com a
// prop `projecao`); metas e rastreio são versões compactas feitas para a TV.
// As três ficam MONTADAS o tempo todo (só a visível aparece): o mapa guarda o
// que já caiu e, ao voltar, solta as gotas das vendas que chegaram enquanto
// outra tela estava em cena.
//
// Sempre no tema escuro (`dark` na raiz), qualquer que seja o tema do app: o
// mapa é escuro, e alternar claro/escuro a cada minuto numa TV cansa.
// ─────────────────────────────────────────────────────────────────────────────

/** A barra de baixo: nomes das telas, o tempo correndo e os controles. O
 *  relógio mora AQUI para as telas não redesenharem a cada tique. */
function Rodape({ tela, tempo, pausado, cheia, onIr, onFim, onPausar, onTelaCheia }: {
  tela: TelaProjecao; tempo: number; pausado: boolean; cheia: boolean;
  onIr: (t: TelaProjecao) => void; onFim: () => void; onPausar: () => void; onTelaCheia: () => void;
}) {
  // O tempo corrido guarda DE QUAL tela ele é: no instante em que a tela troca
  // ele já vale zero, sem esperar um efeito — senão o "acabou o tempo" da tela
  // anterior dispararia de novo na seguinte e pularia uma.
  const [corrido, setCorrido] = useState({ tela, s: 0 });
  const passado = corrido.tela === tela ? corrido.s : 0;
  const fimRef = useRef(onFim);
  fimRef.current = onFim;
  useEffect(() => {
    if (pausado) return;
    let antes = Date.now();
    const t = setInterval(() => {
      // aba em segundo plano: o navegador atrasa o relógio; conta o tempo real.
      // ⚠️ A diferença é calculada AQUI, não dentro do `setCorrido`: a função
      // dele roda depois, com `antes` já atualizado, e somaria zero.
      const agora = Date.now();
      const delta = (agora - antes) / 1000;
      antes = agora;
      setCorrido((c) => ({ tela, s: (c.tela === tela ? c.s : 0) + delta }));
    }, 250);
    return () => clearInterval(t);
  }, [pausado, tela]);
  useEffect(() => { if (passado >= tempo) fimRef.current(); }, [passado, tempo]);

  const botao = "inline-flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground";
  return (
    <div className="flex h-10 shrink-0 items-center justify-between gap-3 border-t border-border bg-background px-3">
      <div className="flex min-w-0 items-center gap-1 overflow-hidden">
        {TELAS_PROJECAO.map((t) => {
          const ativa = t.key === tela;
          return (
            <button key={t.key} type="button" onClick={() => onIr(t.key)} aria-current={ativa ? "true" : undefined}
                    className={`relative whitespace-nowrap rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${ativa ? "text-foreground" : "text-muted-foreground hover:text-foreground"}`}>
              {t.label}
              <span className="absolute inset-x-2 bottom-0 h-0.5 overflow-hidden rounded-full bg-border">
                {ativa && <span className="block h-full bg-carbo-green" style={{ width: `${Math.min(100, (passado / tempo) * 100)}%` }} />}
              </span>
            </button>
          );
        })}
      </div>
      <div className="flex shrink-0 items-center gap-0.5">
        <button type="button" className={botao} aria-label="Tela anterior" onClick={() => onIr(proximaTela(tela, -1))}><ChevronLeft className="h-4 w-4" /></button>
        <button type="button" className={botao} aria-label={pausado ? "Continuar" : "Pausar"} onClick={onPausar}>
          {pausado ? <Play className="h-4 w-4" /> : <Pause className="h-4 w-4" />}
        </button>
        <button type="button" className={botao} aria-label="Próxima tela" onClick={() => onIr(proximaTela(tela))}><ChevronRight className="h-4 w-4" /></button>
        <button type="button" className={botao} aria-label={cheia ? "Sair da tela cheia" : "Tela cheia"} onClick={onTelaCheia}>
          {cheia ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}
        </button>
      </div>
    </div>
  );
}

export default function Projecao() {
  const [telaUrl, setTelaUrl] = useParamUrl("tela", "mapa", { replace: true });
  const [tempoUrl] = useParamUrl("tempo", "");
  const tela: TelaProjecao = TELAS_PROJECAO.some((t) => t.key === telaUrl) ? (telaUrl as TelaProjecao) : "mapa";
  const tempo = tempoDaUrl(tempoUrl);
  const [pausado, setPausado] = useState(false);

  const raizRef = useRef<HTMLDivElement>(null);
  const [cheia, setCheia] = useState(false);
  useEffect(() => {
    const f = () => setCheia(document.fullscreenElement === raizRef.current);
    document.addEventListener("fullscreenchange", f);
    return () => document.removeEventListener("fullscreenchange", f);
  }, []);
  const telaCheia = useCallback(() => {
    if (document.fullscreenElement) void document.exitFullscreen();
    else void raizRef.current?.requestFullscreen?.();
  }, []);

  const ir = useCallback((t: TelaProjecao) => setTelaUrl(t), [setTelaUrl]);
  const avancar = useCallback(() => ir(proximaTela(tela)), [ir, tela]);

  // teclado: ← → trocam, espaço pausa, F = tela cheia
  useEffect(() => {
    const f = (e: KeyboardEvent) => {
      const alvo = e.target as HTMLElement | null;
      if (alvo && /^(INPUT|TEXTAREA|SELECT|BUTTON)$/.test(alvo.tagName)) return;
      if (e.key === "ArrowRight") ir(proximaTela(tela));
      else if (e.key === "ArrowLeft") ir(proximaTela(tela, -1));
      else if (e.key === " ") { e.preventDefault(); setPausado((p) => !p); }
      else if (e.key === "f" || e.key === "F") telaCheia();
    };
    window.addEventListener("keydown", f);
    return () => window.removeEventListener("keydown", f);
  }, [ir, tela, telaCheia]);

  const camada = (ativa: boolean) =>
    `absolute inset-0 transition-opacity duration-700 ${ativa ? "opacity-100" : "pointer-events-none invisible opacity-0"}`;

  return (
    <div ref={raizRef} className="dark flex h-full min-h-[600px] flex-col bg-background text-foreground">
      <div className="relative min-h-0 flex-1 overflow-hidden">
        <div className={camada(tela === "mapa")} aria-hidden={tela !== "mapa"}>
          <MapaAoVivo projecao={{ ativa: tela === "mapa" }} />
        </div>
        <div className={camada(tela === "metas")} aria-hidden={tela !== "metas"}>
          <MetasProjecao ativa={tela === "metas"} />
        </div>
        <div className={camada(tela === "rastreio")} aria-hidden={tela !== "rastreio"}>
          <RastreioProjecao ativa={tela === "rastreio"} />
        </div>
      </div>
      <Rodape tela={tela} tempo={tempo} pausado={pausado} cheia={cheia}
              onIr={ir} onFim={avancar} onPausar={() => setPausado((p) => !p)} onTelaCheia={telaCheia} />
    </div>
  );
}
