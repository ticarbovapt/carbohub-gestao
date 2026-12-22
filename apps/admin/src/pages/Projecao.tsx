import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { ChevronLeft, ChevronRight, Maximize2, Minimize2, Pause, Play, X } from "lucide-react";
import { useParamUrl } from "@carbo/shell";
import MapaAoVivo from "./MapaAoVivo";
import { AtendimentoProjecao } from "@/components/projecao/AtendimentoProjecao";
import { FaturamentoProjecao } from "@/components/projecao/FaturamentoProjecao";
import { MetasProjecao } from "@/components/projecao/MetasProjecao";
import { RastreioProjecao } from "@/components/projecao/RastreioProjecao";
import { useProjecaoAoVivo } from "@/hooks/useProjecaoAoVivo";
import { TELAS_PROJECAO, proximaTela, tempoDaUrl, type TelaProjecao } from "@/lib/projecao";

// ─────────────────────────────────────────────────────────────────────────────
// Projeção — `/projecao` (18/12/2026, pedido do dono do processo). Uma tela
// para ficar aberta na TV, que troca sozinha a cada 60 s entre telas do
// sistema: Mapa ao vivo → Faturamento do mês → Metas dos vendedores → Rastreio
// de vendas → Atendimento (o Faturamento e o Atendimento entraram em 22/12/2026).
//
//   ?tela=mapa|faturamento|metas|rastreio|atendimento   a tela em cena (a troca grava sem empilhar histórico)
//   ?tempo=90                   segundos por tela (10 a 600; padrão 60)
//
// ⚠️ Mora FORA do `Layout` (rota própria no `App.tsx`): sem barra lateral nem
// cabeçalho, ocupa a janela inteira. Por isso o título da guia e a saída
// ("Sair da projeção") são daqui.
//
// AO VIVO: `useProjecaoAoVivo` (Realtime) relê na hora o que mudou; cada
// leitura mantém o próprio intervalo como rede de segurança.
//
// As telas originais NÃO mudam: o mapa é a própria página (`MapaAoVivo`, com a
// prop `projecao`); faturamento, metas, rastreio e atendimento são telas feitas para a TV.
// Todas ficam MONTADAS o tempo todo (só a visível aparece): o mapa guarda o
// que já caiu e, ao voltar, solta as gotas das vendas que chegaram enquanto
// outra tela estava em cena.
//
// Sempre no tema escuro (`dark` na raiz), qualquer que seja o tema do app: o
// mapa é escuro, e alternar claro/escuro a cada minuto numa TV cansa.
// ─────────────────────────────────────────────────────────────────────────────

/** Sem mexer no mouse nem no teclado por `ms`: some o ponteiro e os botões. */
function useParado(ms: number) {
  const [parado, setParado] = useState(false);
  useEffect(() => {
    let t = window.setTimeout(() => setParado(true), ms);
    const mexeu = () => {
      setParado(false);
      clearTimeout(t);
      t = window.setTimeout(() => setParado(true), ms);
    };
    const eventos = ["mousemove", "mousedown", "keydown", "touchstart"] as const;
    eventos.forEach((e) => window.addEventListener(e, mexeu, { passive: true }));
    return () => { clearTimeout(t); eventos.forEach((e) => window.removeEventListener(e, mexeu)); };
  }, [ms]);
  return parado;
}

function Relogio() {
  const [agora, setAgora] = useState(() => new Date());
  useEffect(() => { const t = setInterval(() => setAgora(new Date()), 10_000); return () => clearInterval(t); }, []);
  return (
    <span className="tabular-nums text-foreground">
      {agora.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit", timeZone: "America/Sao_Paulo" })}
    </span>
  );
}

/** A barra de baixo: nomes das telas, o tempo correndo e os controles. O
 *  relógio da troca mora AQUI para as telas não redesenharem a cada tique. */
function Rodape({ tela, tempo, pausado, cheia, conectado, parado, onIr, onFim, onPausar, onTelaCheia }: {
  tela: TelaProjecao; tempo: number; pausado: boolean; cheia: boolean; conectado: boolean; parado: boolean;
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
      <div className="flex shrink-0 items-center gap-3">
        <p data-ao-vivo={conectado ? "sim" : "nao"} className="flex items-center gap-2 text-xs font-semibold">
          <span className="relative flex h-2 w-2">
            {conectado && <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-75" />}
            <span className={`relative inline-flex h-2 w-2 rounded-full ${conectado ? "bg-emerald-400" : "bg-amber-400"}`} />
          </span>
          <span className={conectado ? "text-emerald-400" : "text-amber-400"}>{conectado ? "Ao vivo" : "Reconectando"}</span>
          <Relogio />
        </p>
        <div className={`flex items-center gap-0.5 transition-opacity duration-300 ${parado ? "pointer-events-none opacity-0" : "opacity-100"}`}>
          <button type="button" className={botao} aria-label="Tela anterior" onClick={() => onIr(proximaTela(tela, -1))}><ChevronLeft className="h-4 w-4" /></button>
          <button type="button" className={botao} aria-label={pausado ? "Continuar" : "Pausar"} onClick={onPausar}>
            {pausado ? <Play className="h-4 w-4" /> : <Pause className="h-4 w-4" />}
          </button>
          <button type="button" className={botao} aria-label="Próxima tela" onClick={() => onIr(proximaTela(tela))}><ChevronRight className="h-4 w-4" /></button>
          <button type="button" className={botao} aria-label={cheia ? "Sair da tela cheia" : "Tela cheia"} onClick={onTelaCheia}>
            {cheia ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}
          </button>
          <Link to="/painel-comercial" className={botao} aria-label="Sair da projeção"><X className="h-4 w-4" /></Link>
        </div>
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
  const { conectado } = useProjecaoAoVivo();
  const parado = useParado(4000);

  // fora do Layout não há `usePaginaAtual`: o título da guia é daqui
  useEffect(() => {
    const antes = document.title;
    document.title = "Projeção · Carbo Admin";
    return () => { document.title = antes; };
  }, []);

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
    <div ref={raizRef} data-projecao
         className={`dark flex h-screen flex-col overflow-hidden bg-background text-foreground supports-[height:100dvh]:h-dvh ${parado ? "cursor-none" : ""}`}>
      <div className="relative min-h-0 flex-1 overflow-hidden">
        <div className={camada(tela === "mapa")} aria-hidden={tela !== "mapa"}>
          <MapaAoVivo projecao={{ ativa: tela === "mapa" }} />
        </div>
        <div className={camada(tela === "faturamento")} aria-hidden={tela !== "faturamento"}>
          <FaturamentoProjecao ativa={tela === "faturamento"} />
        </div>
        <div className={camada(tela === "metas")} aria-hidden={tela !== "metas"}>
          <MetasProjecao ativa={tela === "metas"} />
        </div>
        <div className={camada(tela === "rastreio")} aria-hidden={tela !== "rastreio"}>
          <RastreioProjecao ativa={tela === "rastreio"} />
        </div>
        <div className={camada(tela === "atendimento")} aria-hidden={tela !== "atendimento"}>
          <AtendimentoProjecao ativa={tela === "atendimento"} />
        </div>
      </div>
      <Rodape tela={tela} tempo={tempo} pausado={pausado} cheia={cheia} conectado={conectado} parado={parado}
              onIr={ir} onFim={avancar} onPausar={() => setPausado((p) => !p)} onTelaCheia={telaCheia} />
    </div>
  );
}
