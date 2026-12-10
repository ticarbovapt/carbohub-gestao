/**
 * Etiquetas da conversa — as aplicadas à vista, a lista atrás do "+ etiqueta".
 *
 * ⚠️ Duas origens, um lugar: as do SISTEMA (`padrao`, o pós-venda, 20261253)
 * e as criadas pelo time. As duas valem para todo mundo; a lista só as separa
 * para achar rápido. As do sistema vêm em TRÊS grupos (20261255): o PROBLEMA
 * (vermelho), o que está EM ANDAMENTO (âmbar) e a RESOLUÇÃO (verde), mais
 * VENDA (azul, 20261271: comercial, PDV, brinde). As de ação são pares — marcar "Reembolso feito" tira "Reembolso pendente" (`encerra`).
 *
 * ⚠️ A etiqueta aparece NO CLIQUE: a conversa inteira só relê depois que o
 * banco grava, e esperar por isso fazia parecer que o clique não pegou. Errou
 * no banco ⇒ volta e avisa.
 */
import { useEffect, useMemo, useState } from "react";
import { Tag as TagIcon, X, Search, ChevronDown } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useCriarTag, useMarcarTag, useTags } from "@/hooks/useConversas";
import type { Conversa, TagConversa } from "@/lib/conversas";

/** A cor da etiqueta sai de uma paleta fechada, não de hexadecimal livre: cor
 *  solta produz etiqueta ilegível no tema escuro e ninguém percebe. */
export const COR_TAG: Record<string, string> = {
  cinza:    "border-muted-foreground/30 bg-muted/50 text-muted-foreground",
  verde:    "border-emerald-500/40 bg-emerald-500/10 text-emerald-500",
  azul:     "border-sky-500/40 bg-sky-500/10 text-sky-400",
  ambar:    "border-amber-500/40 bg-amber-500/10 text-amber-500",
  vermelho: "border-red-500/40 bg-red-500/10 text-red-500",
  roxo:     "border-violet-500/40 bg-violet-500/10 text-violet-400",
};

const CORES = ["cinza", "verde", "azul", "ambar", "vermelho", "roxo"] as const;

/* Aberta ou recolhida é preferência de quem atende: vale para todas as
   conversas e fica no navegador. No painel nasce ABERTA; no topo da conversa
   (tela menor, abaixo do `xl`) nasce recolhida, senão empurra as mensagens. */
const chaveAberta = (lugar: string) => `carbo:conversas:etiquetas-aberta:${lugar}`;
const lerAberta = (lugar: string, padrao: boolean) => {
  try {
    const v = localStorage.getItem(chaveAberta(lugar));
    return v === null ? padrao : v === "1";
  } catch { return padrao; }
};

/** A ordem dos grupos é a da história do caso: o que aconteceu, o que falta,
 *  como terminou. Depois as de venda (20261271) e as do time por último. */
const GRUPOS: { id: TagConversa["grupo"] | "time"; titulo: string }[] = [
  { id: "problema",  titulo: "Problema" },
  { id: "andamento", titulo: "Em andamento" },
  { id: "resolucao", titulo: "Resolução" },
  { id: "venda",     titulo: "Venda" },
  { id: "time",      titulo: "Do time" },
];
const grupoDe = (t: TagConversa) => (t.padrao && t.grupo) ? t.grupo : "time";
const ordemDoGrupo = (t: TagConversa) => GRUPOS.findIndex((g) => g.id === grupoDe(t));

const chave = (s: string) =>
  s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();

export function EtiquetasDaConversa({ c, lugar = "painel" }: { c: Conversa; lugar?: "painel" | "topo" }) {
  const marcarTag = useMarcarTag();
  const criarTag = useCriarTag();
  const { data: tags } = useTags();
  const [aberta, setAbertaCru] = useState(() => lerAberta(lugar, lugar === "painel"));
  const setAberta = (v: boolean) => {
    setAbertaCru(v);
    try { localStorage.setItem(chaveAberta(lugar), v ? "1" : "0"); } catch { /* só preferência */ }
  };
  const [busca, setBusca] = useState("");
  const [cor, setCor] = useState<string>("cinza");
  /* id → etiqueta (pôs) ou null (tirou), até a conversa relida concordar. */
  const [pendente, setPendente] = useState<Record<string, TagConversa | null>>({});

  // Troca de conversa: nada pendente de uma vale para a outra.
  const chaveConversa = `${c.numero_id ?? ""}:${c.wa_id}`;
  useEffect(() => { setPendente({}); setBusca(""); }, [chaveConversa]);

  // A conversa relida já diz o mesmo que o clique: a marca local sai.
  useEffect(() => {
    setPendente((p) => {
      const ids = new Set(c.tags.map((t) => t.id));
      let mudou = false;
      const n: Record<string, TagConversa | null> = {};
      for (const [id, v] of Object.entries(p)) {
        if ((v && ids.has(id)) || (!v && !ids.has(id))) { mudou = true; continue; }
        n[id] = v;
      }
      return mudou ? n : p;
    });
  }, [c.tags]);

  /* A etiqueta da conversa vem só com nome e cor: o grupo sai do catálogo. */
  const catalogo = useMemo(() => new Map((tags ?? []).map((t) => [t.id, t])), [tags]);
  const aplicadas = useMemo(() => {
    const lista = c.tags.filter((t) => pendente[t.id] !== null).map((t) => catalogo.get(t.id) ?? t);
    for (const v of Object.values(pendente)) if (v && !lista.some((t) => t.id === v.id)) lista.push(v);
    return lista.sort((a, b) => ordemDoGrupo(a) - ordemDoGrupo(b));
  }, [c.tags, pendente, catalogo]);

  const gravar = (t: TagConversa, sim: boolean) => {
    setPendente((p) => ({ ...p, [t.id]: sim ? t : null }));
    marcarTag.mutate({ wa_id: c.wa_id, numero_id: c.numero_id, tag_id: t.id, marcar: sim }, {
      onError: (e) => {
        setPendente((p) => { const n = { ...p }; delete n[t.id]; return n; });
        toast.error((e as Error).message);
      },
    });
  };
  /* Marcar a resolução tira a pendente que ela fecha: "Reembolso pendente" e
     "Reembolso feito" juntos diriam duas coisas opostas sobre o mesmo caso. */
  const marcar = (t: TagConversa, sim: boolean) => {
    gravar(t, sim);
    if (sim && t.encerra) {
      const aberta = aplicadas.find((a) => a.id === t.encerra);
      if (aberta) gravar(aberta, false);
    }
  };

  const minhas = new Set(aplicadas.map((t) => t.id));
  const termo = chave(busca);
  const disponiveis = (tags ?? [])
    .filter((t) => !minhas.has(t.id))
    .filter((t) => !termo || chave(t.nome).includes(termo));
  const porGrupo = GRUPOS.map((g) => ({ ...g, itens: disponiveis.filter((t) => grupoDe(t) === g.id) }));
  const jaExiste = !!termo && (tags ?? []).some((t) => chave(t.nome) === termo);

  const criar = () => {
    const nome = busca.trim();
    if (!nome || jaExiste) return;
    criarTag.mutate({ nome, cor }, {
      onSuccess: (t) => { setBusca(""); setCor("cinza"); marcar(t, true); },
      onError: (err) => toast.error((err as Error).message),
    });
  };

  const Grupo = ({ titulo, itens }: { titulo: string; itens: TagConversa[] }) =>
    itens.length === 0 ? null : (
      <div className="space-y-1">
        <p className="px-0.5 text-[9px] font-medium uppercase tracking-wide text-muted-foreground/70">
          {titulo}
        </p>
        <div className="flex flex-wrap gap-1">
          {itens.map((t) => (
            <button key={t.id} type="button" onClick={() => marcar(t, true)}
                    className={`rounded-md border px-2 py-0.5 text-[11px] transition-opacity
                                hover:opacity-80 ${COR_TAG[t.cor] ?? COR_TAG.cinza}`}>
              {t.nome}
            </button>
          ))}
        </div>
      </div>
    );

  const totalDisponiveis = (tags ?? []).filter((t) => !minhas.has(t.id)).length;

  return (
    <div className="space-y-2 rounded-lg border border-border p-2.5" data-etiquetas>
      {/* O cabeçalho É o botão: a seta diz que abre e fecha, e o rótulo da
          direita diz o que o clique faz. */}
      <button type="button" onClick={() => setAberta(!aberta)} aria-expanded={aberta}
              className="flex w-full items-center gap-1.5 text-left">
        <TagIcon className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
        <span className="text-[12px] font-medium">Etiquetas</span>
        {aplicadas.length > 0 && (
          <span className="rounded-full bg-muted px-1.5 text-[10px] tabular-nums text-muted-foreground">
            {aplicadas.length}
          </span>
        )}
        <span className="ml-auto flex items-center gap-0.5 text-[11px] text-muted-foreground
                         hover:text-foreground">
          {aberta ? "Recolher" : `Mostrar ${totalDisponiveis}`}
          <ChevronDown className={`h-3.5 w-3.5 transition-transform ${aberta ? "rotate-180" : ""}`} />
        </span>
      </button>

      {aplicadas.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5">
          {aplicadas.map((t) => (
            <button key={t.id} type="button" title="Tirar esta etiqueta"
                    onClick={() => marcar(t, false)}
                    className={`group inline-flex items-center gap-1 rounded-md border
                                px-2 py-1 text-[11px] font-medium transition-opacity
                                hover:opacity-80 ${COR_TAG[t.cor] ?? COR_TAG.cinza}`}>
              {t.nome}
              <X className="h-2.5 w-2.5 opacity-60 transition-opacity group-hover:opacity-100" />
            </button>
          ))}
        </div>
      )}

      {aberta && (
        <div className="space-y-2.5 border-t border-border pt-2">
          <div className="relative">
            <Search className="pointer-events-none absolute left-2 top-1/2 h-3 w-3 -translate-y-1/2 text-muted-foreground" />
            <Input value={busca} onChange={(e) => setBusca(e.target.value)}
                   placeholder="Procurar ou criar"
                   className="h-8 border-border pl-6 text-[11px]"
                   onKeyDown={(e) => {
                     if (e.key !== "Enter") return;
                     e.preventDefault();
                     if (disponiveis.length === 1) { marcar(disponiveis[0], true); setBusca(""); }
                     else criar();
                   }} />
          </div>

          {porGrupo.map((g) => <Grupo key={g.id ?? "time"} titulo={g.titulo} itens={g.itens} />)}

          {disponiveis.length === 0 && !busca.trim() && (
            <p className="px-0.5 text-[10px] text-muted-foreground">
              Todas as etiquetas já estão nesta conversa.
            </p>
          )}

          {/* Criar: o nome é o que se procurou e a cor sai da paleta fechada.
              Etiqueta criada aqui vale para todo o time. */}
          {busca.trim() && !jaExiste && (
            <div className="flex flex-wrap items-center gap-1.5 border-t border-border pt-2">
              <div className="flex items-center gap-1" role="radiogroup" aria-label="Cor">
                {CORES.map((k) => (
                  <button key={k} type="button" role="radio" aria-checked={cor === k} aria-label={k}
                          onClick={() => setCor(k)}
                          className={`h-4 w-4 rounded-full border ${COR_TAG[k]} ${
                            cor === k ? "ring-2 ring-foreground/60 ring-offset-1 ring-offset-background" : ""}`} />
                ))}
              </div>
              <Button size="sm" variant="outline" className="ml-auto h-7 px-2 text-[11px]"
                      disabled={criarTag.isPending} onClick={criar}>
                Criar “{busca.trim()}”
              </Button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
