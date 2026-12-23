import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowLeft, CloudRain, Maximize2, Minimize2, RotateCcw } from "lucide-react";
import { ErroDeLeitura, brl, brlCompacto, numero, useParamUrl, type Periodo } from "@carbo/shell";
import { PeriodoFiltro } from "@/components/ui/PeriodoFiltro";
import { MapaAoVivoCanvas, type MapaAoVivoApi } from "@/components/mapa/MapaAoVivoCanvas";
import { useMalhaBrasil, useMapaAoVivo, useMapaAoVivoMes, useMunicipiosCoord } from "@/hooks/useMapaAoVivo";
import { useCidadesConquistadas } from "@/hooks/useMapaConquista";
import {
  AMARELO, NOME_TIPO, VERDE, centrosDasUfs, cidadesDoDia, horaBr, indiceMunicipios,
  localizar, municipioDe, nomeDoCanal, rgbaDe, tipoDaVenda,
  type Local, type TipoVenda, type VendaAoVivo,
} from "@/lib/mapaAoVivo";
import { faturamentoPorCanal, tempoDesde, ultimaVenda } from "@/lib/mapaAoVivoMes";

// ─────────────────────────────────────────────────────────────────────────────
// Mapa ao vivo — `/mapa-da-conquista/ao-vivo` (08/12/2026, pedido do dono do
// processo). O Brasil travado na tela, sem arrastar nem dar zoom: cada venda
// nova cai como uma gota do CarboZé na cidade, e a cidade pisca até o fim do
// dia. Feito para ficar aberto numa TV (tela cheia + a tela não apaga).
//
//   ?canal=online|b2b    recorte (B2B inclui CarboVAPT)
//   ?de=&ate=            o período (não relê sozinho fora de hoje)
//   ?dia=AAAA-MM-DD      link antigo de um dia — continua abrindo igual
//
// O painel: vendas e faturamento de hoje, o MÊS até aqui e o faturamento de
// cada plataforma (hoje e mês, `carbo_mapa_ao_vivo_mes`, 20261265); abaixo da
// data, quanto tempo desde a última venda.
//
// ⚠️ "Nova" = id que a tela ainda não tinha visto. Na primeira leitura (e na
// virada do dia) tudo entra de uma vez, sem gota — senão abrir a tela às 18h
// seria uma chuva de cem meteoros.
// ─────────────────────────────────────────────────────────────────────────────

type Canal = "tudo" | "online" | "b2b";
const INTERVALO_GOTAS = 900;

/* ── Chuva de vendas ──────────────────────────────────────────────────────
 *
 * "Rever o dia" e a chuva tocam o MESMO dia, e são coisas diferentes de
 * propósito:
 *
 *   Rever o dia   uma gota por vez, ~30 s, com o rótulo de cada cidade.
 *                 Serve para LER: que cidade, quanto, em que ordem.
 *   Chuva         o dia inteiro em ~5 s, gotas sobrepostas, SEM rótulo.
 *                 Serve para VER o volume de uma vez — é a comemoração.
 *
 * ⚠️ O rótulo sai na chuva porque ele é o que a torna ilegível: cem nomes
 * entrando e saindo em cinco segundos não se lê, e ainda tampam o Brasil.
 * O que a chuva mostra é QUANTO caiu, não o quê.
 *
 * ⚠️ O piso de 25 ms existe para o dia grande. Sem ele, 300 vendas virariam
 * um clarão só: o olho não separa gotas abaixo disso, e o que deveria
 * impressionar vira ruído branco.
 */
const CHUVA_ALVO_MS = 5_000;
const CHUVA_PASSO_MIN_MS = 25;
const CHUVA_PASSO_MAX_MS = 200;
/** A última gota ainda está no ar quando a fila acaba (DUR_QUEDA do canvas). */
const CHUVA_RABO_MS = 2_000;

function usaLargura(min: number) {
  const q = `(min-width: ${min}px)`;
  const [ok, setOk] = useState(() => typeof window !== "undefined" && window.matchMedia(q).matches);
  useEffect(() => {
    const m = window.matchMedia(q);
    const f = () => setOk(m.matches);
    m.addEventListener("change", f);
    return () => m.removeEventListener("change", f);
  }, [q]);
  return ok;
}

/** Tela não apaga enquanto o mapa está aberto (TV). Sem suporte, nada acontece. */
function useTelaAcesa() {
  useEffect(() => {
    let trava: any = null;
    const pedir = async () => {
      try { trava = await (navigator as any).wakeLock?.request("screen"); } catch { /* sem suporte */ }
    };
    const voltar = () => { if (document.visibilityState === "visible") void pedir(); };
    void pedir();
    document.addEventListener("visibilitychange", voltar);
    return () => { document.removeEventListener("visibilitychange", voltar); try { trava?.release?.(); } catch { /* */ } };
  }, []);
}

/** `projecao`: a página dentro da tela de projeção (`/projecao`). Some com os
 *  botões de tela cheia e de voltar (a projeção tem os dela) e, enquanto outra
 *  tela está em cena (`ativa = false`), NÃO solta gota: as vendas que chegarem
 *  ficam para cair quando o mapa voltar. Sem a prop, a tela é a de sempre. */
export default function MapaAoVivo({ projecao }: { projecao?: { ativa: boolean } } = {}) {
  const emEspera = projecao ? !projecao.ativa : false;
  const [canalUrl, setCanalUrl] = useParamUrl("canal", "");
  const [deUrl, setDeUrl] = useParamUrl("de", "");
  const [ateUrl, setAteUrl] = useParamUrl("ate", "");
  // ⚠️ O `?dia=` continua sendo LIDO: ele está em link já mandado e em favorito
  // de TV. Um parâmetro novo que silenciosamente ignora o antigo abre a tela
  // em "hoje" sem avisar que o pedido foi descartado.
  const [diaUrl] = useParamUrl("dia", "");
  const canal: Canal = canalUrl === "online" || canalUrl === "b2b" ? canalUrl : "tudo";

  /** Hoje no fuso de São Paulo. ⚠️ `en-CA` devolve AAAA-MM-DD; `new Date()`
   *  cru daria o dia do navegador, que às 21h em Brasília já é amanhã em UTC. */
  const hoje = useMemo(
    () => new Date().toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" }),
    [],
  );
  const ehData = (v: string) => /^\d{4}-\d{2}-\d{2}$/.test(v);
  const periodo: Periodo = useMemo(() => {
    if (ehData(deUrl)) return { from: deUrl, to: ehData(ateUrl) ? ateUrl : deUrl };
    if (ehData(diaUrl)) return { from: diaUrl, to: diaUrl };   // link antigo
    return { from: hoje, to: hoje };
  }, [deUrl, ateUrl, diaUrl, hoje]);
  const setPeriodo = (novo: Periodo) => {
    // Hoje é o padrão e não suja a URL — "copiar link" da tela da TV continua
    // abrindo no dia de quem recebe, não no dia em que foi copiado.
    const padrao = novo.from === hoje && novo.to === hoje;
    setDeUrl(padrao ? null : novo.from);
    setAteUrl(padrao || novo.from === novo.to ? null : novo.to);
  };
  /** "Ao vivo" é só HOJE. Com qualquer outro recorte a tela vira consulta: o
   *  selo verde, o relógio e a releitura de 15 s saem todos juntos — manter o
   *  selo aceso sobre um mês fechado seria a tela mentindo sobre si mesma. */
  const aoVivo = periodo.from === hoje && periodo.to === hoje;
  const umDia = periodo.from === periodo.to;
  const dia = aoVivo ? null : periodo.from;

  const dados = useMapaAoVivo(aoVivo ? null : periodo.from, aoVivo ? null : periodo.to, aoVivo && !emEspera);
  const mesQ = useMapaAoVivoMes(aoVivo ? null : periodo.to);
  const brasil = useMalhaBrasil();
  const conquista = useCidadesConquistadas();
  const municipios = useMunicipiosCoord();
  const largo = usaLargura(1024);
  useTelaAcesa();

  const raizRef = useRef<HTMLDivElement>(null);
  const mapaRef = useRef<MapaAoVivoApi>(null);
  const [cheia, setCheia] = useState(false);
  useEffect(() => {
    const f = () => setCheia(document.fullscreenElement === raizRef.current);
    document.addEventListener("fullscreenchange", f);
    return () => document.removeEventListener("fullscreenchange", f);
  }, []);
  const alternarTelaCheia = () => {
    if (document.fullscreenElement) void document.exitFullscreen();
    else void raizRef.current?.requestFullscreen?.();
  };

  // relógio da tela ("há 3 min", hora no topo)
  const [agora, setAgora] = useState(Date.now());
  useEffect(() => { const t = setInterval(() => setAgora(Date.now()), 15_000); return () => clearInterval(t); }, []);

  const indice = useMemo(() => (municipios.data ? indiceMunicipios(municipios.data) : null), [municipios.data]);
  const centros = useMemo(() => (municipios.data ? centrosDasUfs(municipios.data) : null), [municipios.data]);
  const localDe = useCallback(
    (v: VendaAoVivo): Local | null => (indice && centros ? localizar(v, indice, centros) : null),
    [indice, centros],
  );
  const pronto = !!indice && !!centros;

  const passa = useCallback((v: VendaAoVivo) =>
    canal === "tudo" || (canal === "online" ? v.online : !v.online), [canal]);

  // ── o que já caiu no mapa ────────────────────────────────────────────────
  const vistas = useRef<Set<string> | null>(null);
  const diaVisto = useRef<string | null>(null);
  const filaTimers = useRef<number[]>([]);
  const [caidas, setCaidas] = useState<Set<string>>(new Set());
  const [revendo, setRevendo] = useState(false);
  const [chovendo, setChovendo] = useState(false);

  const soltar = useCallback((v: VendaAoVivo, atraso: number, rotuloMs?: number) => {
    const marcar = () => setCaidas((s) => (s.has(v.id) ? s : new Set(s).add(v.id)));
    const l = localDe(v);
    const id = window.setTimeout(() => {
      if (!l || !passa(v) || !mapaRef.current) { marcar(); return; }
      const titulo = `${l.nome ?? (v.cidade || "Cidade não informada")}${l.uf ? ` · ${l.uf}` : ""}`;
      mapaRef.current.cair(l, { titulo, sub: `${brl(v.valor)} · ${nomeDoCanal(v.canal)}` }, marcar, rotuloMs);
    }, atraso);
    filaTimers.current.push(id);
  }, [localDe, passa]);

  useEffect(() => () => { filaTimers.current.forEach(clearTimeout); }, []);

  useEffect(() => {
    const d = dados.data;
    if (!d || !pronto || emEspera) return;
    const ids = d.vendas.map((v) => v.id);
    if (!vistas.current || diaVisto.current !== d.dia) {
      // primeira leitura, ou o dia virou: tudo de uma vez, sem gota
      filaTimers.current.forEach(clearTimeout); filaTimers.current = [];
      vistas.current = new Set(ids);
      diaVisto.current = d.dia;
      setCaidas(new Set(ids));
      return;
    }
    const novas = d.vendas.filter((v) => !vistas.current!.has(v.id));
    // muitas de uma vez (a projeção voltou ao mapa): cabem em ~30 s
    const passo = Math.max(180, Math.min(INTERVALO_GOTAS, 30_000 / Math.max(1, novas.length)));
    novas.forEach((v, i) => { vistas.current!.add(v.id); soltar(v, i * passo); });
  }, [dados.data, pronto, soltar, emEspera]);

  /**
   * O dia inteiro de uma vez. ⚠️ RESPEITA O RECORTE do canal: com "On-line"
   * escolhido, chove só o on-line, e o painel ao lado continua contando a
   * mesma coisa que o mapa mostra. Uma chuva que ignorasse o filtro faria a
   * tela dizer dois números ao mesmo tempo.
   */
  const chuvaDeVendas = () => {
    const d = dados.data;
    if (!d || revendo || chovendo) return;
    filaTimers.current.forEach(clearTimeout); filaTimers.current = [];
    const lista = [...d.vendas].sort((a, b) => Date.parse(a.hora) - Date.parse(b.hora));
    const naTela = lista.filter(passa);
    // Fora do recorte: marca como caída sem gota — senão a venda de outro
    // canal some do painel por nunca ter "caído".
    setCaidas(new Set(lista.filter((v) => !passa(v)).map((v) => v.id)));
    setChovendo(true);
    const passo = naTela.length
      ? Math.max(CHUVA_PASSO_MIN_MS, Math.min(CHUVA_PASSO_MAX_MS, CHUVA_ALVO_MS / naTela.length))
      : 0;
    // `rotuloMs: 0` — a gota cai e bate, sem o cartão com o nome da cidade.
    naTela.forEach((v, i) => soltar(v, i * passo, 0));
    const fim = window.setTimeout(() => setChovendo(false), naTela.length * passo + CHUVA_RABO_MS);
    filaTimers.current.push(fim);
  };

  const reverODia = () => {
    const d = dados.data;
    if (!d || revendo || chovendo) return;
    filaTimers.current.forEach(clearTimeout); filaTimers.current = [];
    const lista = [...d.vendas].sort((a, b) => Date.parse(a.hora) - Date.parse(b.hora));
    const naTela = lista.filter(passa);
    setCaidas(new Set(lista.filter((v) => !passa(v)).map((v) => v.id)));
    setRevendo(true);
    const passo = naTela.length ? Math.max(180, Math.min(INTERVALO_GOTAS, 30_000 / naTela.length)) : 0;
    naTela.forEach((v, i) => soltar(v, i * passo, 1800));
    const fim = window.setTimeout(() => setRevendo(false), naTela.length * passo + 2000);
    filaTimers.current.push(fim);
  };

  // ── números do painel (só o que já caiu, no recorte) ─────────────────────
  const naTela = useMemo(
    () => (dados.data?.vendas ?? []).filter((v) => caidas.has(v.id) && passa(v)),
    [dados.data, caidas, passa],
  );
  const cidades = useMemo(() => (pronto ? cidadesDoDia(naTela, localDe) : []), [naTela, localDe, pronto]);
  // Verde = município que já vendeu: o Mapa da Conquista (`tem_venda`) mais as
  // cidades de hoje que já caíram (a venda de hoje também conquista).
  const conquistadas = useMemo(() => {
    const out = new Set<string>();
    if (!indice) return out;
    for (const c of conquista.data ?? []) {
      if (!c.tem_venda) continue;
      const m = municipioDe(c.cidade, c.uf, indice);
      if (m) out.add(String(m[0]));
    }
    for (const c of cidades) if (c.local.codigo) out.add(c.local.codigo);
    return out;
  }, [conquista.data, indice, cidades]);
  const total = naTela.reduce((s, v) => s + v.valor, 0);
  const porTipo = (t: TipoVenda) => naTela.filter((v) => tipoDaVenda(v) === t).length;
  const estados = new Set(cidades.map((c) => c.local.uf).filter(Boolean)).size;
  const semLocal = naTela.filter((v) => !localDe(v)).length;
  // o mês (do banco) no mesmo recorte; nulo = o banco ainda não tem a função
  const mesCanais = useMemo(
    () => (mesQ.data ? mesQ.data.canais.filter((c) => canal === "tudo" || (canal === "online" ? c.online : !c.online)) : null),
    [mesQ.data, canal],
  );
  const mesTotal = mesCanais ? mesCanais.reduce((s, c) => s + c.valor, 0) : null;
  const mesPedidos = mesCanais ? mesCanais.reduce((s, c) => s + c.pedidos, 0) : null;
  const plataformas = useMemo(() => faturamentoPorCanal(naTela, mesCanais), [naTela, mesCanais]);
  // a última venda conta TODAS as do recorte (não só as que já caíram)
  const ultima = useMemo(
    () => ultimaVenda((dados.data?.vendas ?? []).filter(passa), mesCanais),
    [dados.data, passa, mesCanais],
  );
  const minutosSemVenda = ultima ? (agora - Date.parse(ultima)) / 60_000 : null;
  const nomeMes = mesQ.data?.de
    ? new Date(`${mesQ.data.de}T12:00:00`).toLocaleDateString("pt-BR", { month: "long" })
    : "";
  const topCidades = [...cidades].filter((c) => !c.local.aproximado)
    .sort((a, b) => b.vendas - a.vendas || b.valor - a.valor).slice(0, 5);

  /** ⚠️ `T12:00:00` (meio-dia) e não `T00:00:00`: à meia-noite um fuso
   *  negativo joga a data para o dia anterior e o título mostra o dia errado. */
  const diaLongo = (iso: string) =>
    new Date(`${iso}T12:00:00`).toLocaleDateString("pt-BR", { weekday: "long", day: "numeric", month: "long" });
  const diaCurto = (iso: string) =>
    new Date(`${iso}T12:00:00`).toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" });
  const dataTexto = umDia
    ? (dados.data?.dia ? diaLongo(dados.data.dia) : "")
    : `${diaCurto(periodo.from)} a ${diaCurto(periodo.to)}`;

  /** Quantas gotas a chuva soltaria agora — é o que o botão promete. */
  const vendasDoRecorte = (dados.data?.vendas ?? []).filter(passa).length;
  /** O banco respondeu só um dia porque ainda não tem o intervalo (20261308). */
  const periodoParcial = !!dados.data?.parcial;

  const erroGrave = (dados.error && !dados.data) || brasil.error || municipios.error;

  return (
    <div ref={raizRef}
         className="relative flex h-full min-h-[560px] flex-col overflow-y-auto bg-[#040914] text-slate-100 lg:overflow-hidden"
         style={{ backgroundImage: "radial-gradient(ellipse at 35% 45%, rgba(30,64,120,0.35), transparent 60%), radial-gradient(ellipse at 80% 10%, rgba(16,185,129,0.10), transparent 50%)" }}>

      {/* topo */}
      <div className="relative z-10 flex flex-wrap items-start justify-between gap-3 p-4 lg:absolute lg:left-0 lg:top-0 lg:right-[380px]">
        <div>
          <div className="flex items-center gap-3">
            <h1 className="text-2xl font-bold tracking-tight">Mapa ao vivo</h1>
            {aoVivo && (
              <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-400/40 bg-emerald-400/10 px-2.5 py-0.5 text-xs font-semibold uppercase tracking-wider text-emerald-300">
                <span className="relative flex h-2 w-2">
                  <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-75" />
                  <span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-400" />
                </span>
                Ao vivo
              </span>
            )}
          </div>
          <p className="mt-0.5 text-sm text-slate-400">
            {dataTexto ? dataTexto.charAt(0).toUpperCase() + dataTexto.slice(1) : " "}
            {aoVivo && <> · {new Date(agora).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit", timeZone: "America/Sao_Paulo" })}</>}
          </p>
          {aoVivo && ultima && (
            <p className={`mt-1 inline-flex items-center gap-1.5 text-sm font-medium ${
              minutosSemVenda != null && minutosSemVenda >= 60 ? "text-amber-300" : "text-slate-200"}`}>
              <span className="h-1.5 w-1.5 rounded-full" style={{ background: rgbaDe(AMARELO) }} />
              Última venda há {tempoDesde(ultima, agora)}
              <span className="font-normal text-slate-500">· {horaBr(ultima)}</span>
            </p>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex rounded-lg border border-white/10 bg-white/5 p-0.5 text-sm">
            {(["tudo", "online", "b2b"] as Canal[]).map((c) => (
              <button key={c} type="button" onClick={() => setCanalUrl(c === "tudo" ? null : c)}
                      className={`rounded-md px-3 py-1 font-medium transition ${canal === c ? "bg-white/15 text-white" : "text-slate-400 hover:text-slate-200"}`}>
                {c === "tudo" ? "Tudo" : c === "online" ? "On-line" : "B2B"}
              </button>
            ))}
          </div>
          {/* ⭐ O PERÍODO. Ele manda nas vendas que caem, nos números do painel
              e no que a chuva derrama — um recorte só para a tela inteira. */}
          {/* ⚠️ SEM remendo de estilo. É o mesmo componente do Painel Comercial
              e do Mapa da Conquista, com a aparência dele: um seletor de
              período que parece outra coisa em cada tela é o começo de duas
              listas de atalhos que divergem sozinhas. */}
          <PeriodoFiltro value={periodo} onChange={setPeriodo} longos disableFuture />

          <button type="button" onClick={reverODia} disabled={revendo || chovendo || !dados.data?.vendas.length}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-white/5 px-3 py-1.5 text-sm font-medium text-slate-200 hover:bg-white/10 disabled:opacity-40">
            <RotateCcw className="h-4 w-4" /> {revendo ? "Revendo…" : umDia ? "Rever o dia" : "Rever o período"}
          </button>
          {/* ⭐ A chuva: o recorte inteiro em cinco segundos, para a TV
              comemorar. SÓ O ÍCONE — numa barra que já tem período, canal e
              "rever", mais um botão com texto empurra os outros para a segunda
              linha e come a altura do mapa, que é o que importa aqui.
              O `title` carrega o que o rótulo não diz, inclusive quantas gotas
              vão cair NO RECORTE atual: melhor saber antes de clicar do que
              descobrir no meio da chuva. */}
          <button type="button" onClick={chuvaDeVendas} disabled={revendo || chovendo || !vendasDoRecorte}
                  aria-label="Chuva de vendas"
                  title={vendasDoRecorte
                    ? `Chuva de vendas — ${vendasDoRecorte} venda(s) do recorte caindo de uma vez`
                    : "Chuva de vendas — nenhuma venda no recorte"}
                  className={`inline-flex items-center rounded-lg border border-amber-400/30 bg-amber-400/10 p-2 text-amber-200 hover:bg-amber-400/20 disabled:opacity-40 ${chovendo ? "animate-pulse" : ""}`}>
            <CloudRain className="h-4 w-4" />
          </button>
          {!projecao && (
          <button type="button" onClick={alternarTelaCheia} aria-label={cheia ? "Sair da tela cheia" : "Tela cheia"}
                  className="inline-flex items-center rounded-lg border border-white/10 bg-white/5 p-2 text-slate-200 hover:bg-white/10">
            {cheia ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}
          </button>
          )}
          {/* ⚠️ Banco sem a 20261308: a tela mostra UM dia e diz isso. Um
              período que responde o dia errado calado é pior que erro. */}
          {periodoParcial && (
            <span className="rounded-lg border border-amber-400/40 bg-amber-400/10 px-2.5 py-1 text-xs text-amber-200">
              O banco ainda não lê período — mostrando só {diaCurto(periodo.to)}
            </span>
          )}
          {!cheia && !projecao && (
            <Link to="/mapa-da-conquista" aria-label="Voltar ao Mapa da Conquista"
                  className="inline-flex items-center rounded-lg border border-white/10 bg-white/5 p-2 text-slate-200 hover:bg-white/10">
              <ArrowLeft className="h-4 w-4" />
            </Link>
          )}
        </div>
      </div>

      {/* o mapa */}
      {brasil.data && (
        <MapaAoVivoCanvas ref={mapaRef} malha={brasil.data} conquistadas={conquistadas} hoje={cidades}
                          reservaDireita={largo ? 380 : 0}
                          className="relative h-[62vh] min-h-[380px] w-full shrink-0 lg:absolute lg:inset-0 lg:h-auto" />
      )}

      {erroGrave && (
        <div className="absolute inset-x-4 top-1/3 z-20 mx-auto max-w-lg">
          <ErroDeLeitura erro={dados.error ?? brasil.error ?? municipios.error} o="o mapa ao vivo"
                         tentar={() => { void dados.refetch(); void brasil.refetch(); void municipios.refetch(); }} />
        </div>
      )}

      {/* legenda */}
      <div className="pointer-events-none z-10 flex flex-wrap gap-4 px-4 pb-3 text-xs text-slate-400 lg:absolute lg:bottom-4 lg:left-4 lg:p-0">
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-sm" style={{ background: rgbaDe(VERDE, 0.85) }} />
          Já vendeu
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-full" style={{ background: rgbaDe(AMARELO), boxShadow: `0 0 8px ${rgbaDe(AMARELO, 0.9)}` }} />
          {aoVivo ? "Venda hoje" : umDia ? "Venda no dia" : "Venda no período"}
        </span>
      </div>

      {/* painel */}
      <aside className="z-10 m-4 mt-0 flex flex-col gap-4 rounded-2xl border border-white/10 bg-slate-950/60 p-4 backdrop-blur-md lg:absolute lg:bottom-4 lg:right-4 lg:top-4 lg:m-0 lg:w-[350px] lg:overflow-y-auto [&>*]:shrink-0">
        {dados.error && dados.data && (
          <ErroDeLeitura compacto erro={dados.error} o="as vendas mais novas" tentar={() => void dados.refetch()} />
        )}
        {conquista.error && (
          <ErroDeLeitura compacto erro={conquista.error} o="as cidades que já venderam" tentar={() => void conquista.refetch()} />
        )}

        <div>
          <p className="text-xs font-medium uppercase tracking-wider text-slate-400">{aoVivo ? "Vendas hoje" : umDia ? "Vendas no dia" : "Vendas no período"}</p>
          <div className="mt-1 flex items-baseline gap-3">
            <span className="text-4xl font-bold tabular-nums">{numero(naTela.length)}</span>
            <span className="text-lg font-semibold tabular-nums text-yellow-300" title={brl(total)}>{brlCompacto(total)}</span>
          </div>
          <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-400">
            {(["online", "b2b", "carbovapt"] as TipoVenda[]).map((t) => (
              <span key={t}>
                {NOME_TIPO[t]} <b className="font-semibold text-slate-200 tabular-nums">{porTipo(t)}</b>
              </span>
            ))}
          </div>
          {mesTotal != null && (
            <div className="mt-3 flex items-baseline justify-between gap-2 border-t border-white/10 pt-3">
              <span className="text-xs font-medium uppercase tracking-wider text-slate-400">
                {aoVivo ? "Mês até aqui" : "No mês até o dia"}
              </span>
              <span className="text-right">
                <span className="text-lg font-semibold tabular-nums text-yellow-300" title={brl(mesTotal)}>{brlCompacto(mesTotal)}</span>
                <span className="ml-2 text-xs text-slate-400 tabular-nums">{numero(mesPedidos ?? 0)} vendas</span>
              </span>
            </div>
          )}
        </div>

        <div className="grid grid-cols-2 gap-2">
          <div className="rounded-xl border border-white/10 bg-white/5 p-3">
            <p className="text-xs text-slate-400">Cidades</p>
            <p className="text-2xl font-bold tabular-nums">{numero(cidades.filter((c) => !c.local.aproximado).length)}</p>
          </div>
          <div className="rounded-xl border border-white/10 bg-white/5 p-3">
            <p className="text-xs text-slate-400">Estados</p>
            <p className="text-2xl font-bold tabular-nums">{estados}<span className="text-sm font-medium text-slate-500"> de 27</span></p>
          </div>
        </div>

        <div>
          <div className="mb-2 flex items-baseline justify-between gap-2">
            <p className="text-xs font-medium uppercase tracking-wider text-slate-400">Por plataforma</p>
            <p className="flex gap-2.5 pr-2.5 text-[10px] uppercase tracking-wider text-slate-500">
              <span className="w-[76px] text-right">{aoVivo ? "Hoje" : umDia ? "No dia" : "Período"}</span>
              {mesCanais && <span className="w-[84px] text-right">{nomeMes || "Mês"}</span>}
            </p>
          </div>
          {mesQ.error && (
            <ErroDeLeitura compacto erro={mesQ.error} o="o faturamento do mês" tentar={() => void mesQ.refetch()} />
          )}
          {plataformas.length === 0 ? (
            <p className="text-sm text-slate-500">{dados.isLoading || !pronto ? "Carregando…" : "Nenhuma venda ainda."}</p>
          ) : (
            <ul className="space-y-1.5">
              {plataformas.map((p) => (
                <li key={p.canal} className="flex items-center gap-2.5 rounded-lg bg-white/[0.03] px-2.5 py-2">
                  <span className="h-2 w-2 shrink-0 rounded-full"
                        style={p.hojePedidos
                          ? { background: rgbaDe(AMARELO), boxShadow: `0 0 6px ${rgbaDe(AMARELO, 0.9)}` }
                          : { background: "rgba(148,163,184,0.35)" }} />
                  <p className="min-w-0 flex-1 truncate text-sm font-medium">{nomeDoCanal(p.canal)}</p>
                  <div className="w-[76px] shrink-0 whitespace-nowrap text-right">
                    <p className={`text-sm font-semibold tabular-nums ${p.hojePedidos ? "text-yellow-300" : "text-slate-500"}`}
                       title={brl(p.hojeValor)}>
                      {brlCompacto(p.hojeValor)}
                    </p>
                    <p className="text-[11px] text-slate-500 tabular-nums">
                      {numero(p.hojePedidos)} venda{p.hojePedidos === 1 ? "" : "s"}
                    </p>
                  </div>
                  {mesCanais && (
                    <div className="w-[84px] shrink-0 whitespace-nowrap text-right">
                      <p className="text-sm font-semibold tabular-nums" title={brl(p.mesValor ?? 0)}>{brlCompacto(p.mesValor ?? 0)}</p>
                      <p className="text-[11px] text-slate-500 tabular-nums">
                        {numero(p.mesPedidos ?? 0)} venda{p.mesPedidos === 1 ? "" : "s"}
                      </p>
                    </div>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>

        {topCidades.length > 0 && (
          <div>
            <p className="mb-2 text-xs font-medium uppercase tracking-wider text-slate-400">Cidades que mais compraram</p>
            <ol className="space-y-1">
              {topCidades.map((c, i) => (
                <li key={c.chave} className="flex items-center gap-2 text-sm">
                  <span className="w-4 text-right text-xs text-slate-500 tabular-nums">{i + 1}</span>
                  <span className="min-w-0 flex-1 truncate">{c.local.nome} · {c.local.uf}</span>
                  <span className="text-xs text-slate-400 tabular-nums">{c.vendas} · {brlCompacto(c.valor)}</span>
                </li>
              ))}
            </ol>
          </div>
        )}

        {semLocal > 0 && (
          <p className="text-xs text-amber-300/80">{semLocal} venda{semLocal === 1 ? "" : "s"} sem cidade nem estado — fora do mapa.</p>
        )}
      </aside>
    </div>
  );
}
