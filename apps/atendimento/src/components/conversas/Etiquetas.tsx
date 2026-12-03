/**
 * Etiquetas da conversa — as aplicadas à vista, a lista atrás do "+ etiqueta".
 *
 * ⚠️ Duas origens, um lugar: as do SISTEMA (`padrao`, o pós-venda: extravio,
 * novo envio, estorno…, 20261253) e as criadas pelo time. As duas valem para
 * todo mundo; a lista só as separa para achar rápido.
 *
 * ⚠️ A etiqueta aparece NO CLIQUE: a conversa inteira só relê depois que o
 * banco grava, e esperar por isso fazia parecer que o clique não pegou. Errou
 * no banco ⇒ volta e avisa.
 */
import { useEffect, useMemo, useState } from "react";
import { Tag as TagIcon, X, Search } from "lucide-react";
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

const chave = (s: string) =>
  s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();

export function EtiquetasDaConversa({ c }: { c: Conversa }) {
  const marcarTag = useMarcarTag();
  const criarTag = useCriarTag();
  const { data: tags } = useTags();
  const [aberta, setAberta] = useState(false);
  const [busca, setBusca] = useState("");
  const [cor, setCor] = useState<string>("cinza");
  /* id → etiqueta (pôs) ou null (tirou), até a conversa relida concordar. */
  const [pendente, setPendente] = useState<Record<string, TagConversa | null>>({});

  // Troca de conversa: nada pendente de uma vale para a outra.
  const chaveConversa = `${c.numero_id ?? ""}:${c.wa_id}`;
  useEffect(() => { setPendente({}); setAberta(false); setBusca(""); }, [chaveConversa]);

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

  const aplicadas = useMemo(() => {
    const lista = c.tags.filter((t) => pendente[t.id] !== null);
    for (const v of Object.values(pendente)) if (v && !lista.some((t) => t.id === v.id)) lista.push(v);
    return lista;
  }, [c.tags, pendente]);

  const marcar = (t: TagConversa, sim: boolean) => {
    setPendente((p) => ({ ...p, [t.id]: sim ? t : null }));
    marcarTag.mutate({ wa_id: c.wa_id, numero_id: c.numero_id, tag_id: t.id, marcar: sim }, {
      onError: (e) => {
        setPendente((p) => { const n = { ...p }; delete n[t.id]; return n; });
        toast.error((e as Error).message);
      },
    });
  };

  const minhas = new Set(aplicadas.map((t) => t.id));
  const termo = chave(busca);
  const disponiveis = (tags ?? [])
    .filter((t) => !minhas.has(t.id))
    .filter((t) => !termo || chave(t.nome).includes(termo));
  const doSistema = disponiveis.filter((t) => t.padrao);
  const doTime = disponiveis.filter((t) => !t.padrao);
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

  return (
    <div className="space-y-2" data-etiquetas>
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
        <button type="button" onClick={() => setAberta((v) => !v)}
                aria-expanded={aberta}
                className={`inline-flex items-center gap-1 rounded-md border border-dashed
                            border-border px-2 py-1 text-[11px] transition-colors ${
                  aberta ? "bg-muted/60 text-foreground"
                         : "text-muted-foreground hover:bg-muted/40 hover:text-foreground"}`}>
          <TagIcon className="h-2.5 w-2.5" /> {aberta ? "Fechar" : "+ etiqueta"}
        </button>
      </div>

      {aberta && (
        <div className="space-y-2.5 rounded-md border border-border bg-background/60 p-2">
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

          <Grupo titulo="Pós-venda" itens={doSistema} />
          <Grupo titulo="Do time" itens={doTime} />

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
