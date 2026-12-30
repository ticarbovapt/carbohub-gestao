import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import {
  MessageSquare, Save, Loader2, CheckCircle2, XCircle, Clock, AlertTriangle, Send, Eye,
  ArrowLeft, Lock,
} from "lucide-react";
import { toast } from "sonner";
import { confirmar, useParamUrl, ErroDeLeitura } from "@carbo/shell";
import { CarboPageHeader } from "@/components/ui/carbo-page-header";
import { CarboCard, CarboCardContent } from "@/components/ui/carbo-card";
import { CarboBadge } from "@/components/ui/carbo-badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { ConexaoWhatsApp } from "@/components/ConexaoWhatsApp";
import {
  useTemplatesMsg, useSalvarTemplate, useEnviosMsg, useFilaMsg, useNumerosWa,
  montarPreview, montarPreviewMeta, VARIAVEIS, EXEMPLO, EXEMPLO_META,
  type TemplateMsg, type EtapaMsg,
  GRUPOS, GRUPO_DA_ETAPA, type GrupoMsg,
} from "@/hooks/useMensagensCliente";

/**
 * Mensagens automáticas ao cliente.
 *
 * Aqui se escreve o que o cliente recebe a cada avanço da esteira. A tela NÃO
 * dispara nada: quem detecta a movimentação é o banco, quem monta o texto é a
 * edge function `kanban-n8n` e quem entrega é o n8n pelo WhatsApp.
 *
 * ⚠️ Todo texto nasce DESLIGADO. Ligar é uma decisão de quem fala com o
 * cliente, tomada olhando a pré-visualização — não um efeito colateral de rodar
 * uma migração.
 */

/** ⚠️ Os nomes têm de ser os MESMOS da esteira. Eu tinha chamado `em_transito`
 *  de "Saiu para entrega" — e como sair para entrega é outro fato, dias depois,
 *  parecia faltar a mensagem do rastreio, que existia com o nome errado. */
const NOME_ETAPA: Record<EtapaMsg, string> = {
  pagamento:    "Pagamento confirmado",
  problema_transporte: "Problema no transporte · aviso",
  problema_transporte_sac: "Problema no transporte · SAC",
  confirmado:   "Confirmado",
  nf_emitida:   "NF emitida",
  etiqueta:     "Etiqueta gerada",
  em_transito:  "Em trânsito",
  saiu_entrega: "Saiu para entrega",
  entregue:     "Entregue",
  recompra:     "Recompra (oferta antiga)",
  ...(Object.fromEntries((["sache", "frasco"] as const).flatMap((f) =>
    [1, 2, 3, 4, 5, 6, 7].map((d) => [`recompra_${f}_d${d}`, `${f === "sache" ? "Sachês" : "Frascos"} — Dia ${d}`]))) as Record<string, string>),
  carrinho_1:   "Carrinho — 1ª",
  carrinho_2:   "Carrinho — 2ª",
  carrinho_3:   "Carrinho — 3ª",
} as Record<EtapaMsg, string>;

/** Etapa que não é coluna da esteira. O aviso explica de onde ela vem, senão
 *  alguém procura essa coluna no quadro e não acha. */
const FORA_DO_QUADRO: Partial<Record<EtapaMsg, string>> = {
  pagamento: "Sai quando o cliente paga, na coluna Pago (PayT e Nuvemshop).",
  problema_transporte: "Sai pelo CarboZé quando a transportadora registra avaria, extravio ou devolução.",
  problema_transporte_sac: "Sai pelo SAC junto com o aviso do CarboZé: é a mensagem que abre o atendimento.",
  saiu_entrega: "Vem do rastreio da transportadora.",
  // ⚠️ O aviso importa mais aqui do que no `saiu_entrega`: estas três vão para
  // quem NÃO é cliente, sem pedido nenhum para justificar o contato. Quem liga
  // o texto precisa saber disso antes de clicar, não depois.
  carrinho_1: "Vai para quem não comprou (loja própria).",
  carrinho_2: "Vai para quem não comprou (loja própria).",
  carrinho_3: "Vai para quem não comprou (loja própria).",
};

function Editor({ t }: { t: TemplateMsg }) {
  const salvar = useSalvarTemplate();
  const [rascunho, setRascunho] = useState(t);
  // ⚠️ Ao reler do banco, o que a pessoa digitou e ainda não salvou FICA: o
  // interruptor grava sozinho e a releitura não pode apagar o rascunho do texto.
  const anterior = useRef(t);
  useEffect(() => {
    const a = anterior.current;
    anterior.current = t;
    setRascunho((r) => ({
      ...t,
      texto: r.texto === a.texto ? t.texto : r.texto,
      atraso_min: r.atraso_min === a.atraso_min ? t.atraso_min : r.atraso_min,
    }));
  }, [t]);

  /** ⚠️ O interruptor GRAVA NA HORA. Ele dependia do Salvar no pé do cartão, e
   *  quem desligava e saía da tela continuava disparando WhatsApp. Grava só o
   *  `ativo` da versão salva (`t`): texto em edição não vai junto. */
  const alternar = async (v: boolean) => {
    if (v && !(await confirmar({
      titulo: `Ligar "${NOME_ETAPA[t.etapa]}"?`,
      mensagem: "A mensagem passa a sair para os clientes a partir da próxima rodada.",
      confirmar: "Ligar",
    }))) return;
    setRascunho((r) => ({ ...r, ativo: v }));
    salvar.mutate({ ...t, ativo: v }, {
      onSuccess: () => toast.success(v ? "Mensagem ligada" : "Mensagem desligada"),
      onError: (e) => {
        setRascunho((r) => ({ ...r, ativo: t.ativo }));
        toast.error(`Não gravou: ${(e as Error).message}`);
      },
    });
  };

  /** ⚠️ Nas seis etapas da esteira a redação mora na META, não aqui. O campo
   *  vira espelho de conferência: editar não muda o que o cliente recebe. */
  const daMeta = t.canal_envio === "meta";

  const mudou =
    (!daMeta && rascunho.texto !== t.texto) ||
    rascunho.atraso_min !== t.atraso_min;

  // ⚠️ Duas regras opostas, uma por canal. Na Evolution, linha com variável
  // vazia SOME; na Meta, variável obrigatória vazia SEGURA o envio inteiro.
  // Usar a mesma prévia nos dois faria a tela prometer uma mensagem que a Meta
  // recusaria — e o único sintoma seria o cliente não receber.
  const previewMeta = useMemo(
    () => montarPreviewMeta(t.texto, EXEMPLO_META, t.meta_variaveis, t.meta_botao_url_de),
    [t.texto, t.meta_variaveis, t.meta_botao_url_de],
  );
  const previewEvolution = useMemo(
    () => montarPreview(rascunho.texto, EXEMPLO), [rascunho.texto],
  );
  const preview = daMeta ? previewMeta.texto : previewEvolution;

  /** Variável escrita errada não some calada: ela aparece aqui, e o texto sai
   *  com o marcador cru para o cliente se ninguém corrigir. */
  const desconhecidas = useMemo(() => {
    const usadas = [...rascunho.texto.matchAll(/\{\{\s*(\w+)\s*\}\}/g)].map((m) => m[1]);
    const validas = new Set(VARIAVEIS.map((v) => v.chave));
    return [...new Set(usadas.filter((u) => !validas.has(u)))];
  }, [rascunho.texto]);

  const inserir = (chave: string) =>
    setRascunho((r) => ({ ...r, texto: `${r.texto}{{${chave}}}` }));

  return (
    <CarboCard className={rascunho.ativo ? "" : "opacity-75"}>
      <CarboCardContent className="p-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <h3 className="flex items-center gap-2 text-sm font-semibold">
              {NOME_ETAPA[t.etapa]}
              {rascunho.ativo
                ? <CarboBadge variant="secondary" className="text-emerald-500">ligada</CarboBadge>
                : <CarboBadge variant="secondary">desligada</CarboBadge>}
            </h3>
            {FORA_DO_QUADRO[t.etapa] && (
              <p className="mt-0.5 text-[11px] text-muted-foreground/70">{FORA_DO_QUADRO[t.etapa]}</p>
            )}
          </div>
          <div className="flex items-center gap-2">
            <span className="text-[11px] text-muted-foreground">enviar</span>
            <Switch checked={rascunho.ativo} disabled={salvar.isPending}
                    aria-label={rascunho.ativo ? "Desligar o envio" : "Ligar o envio"}
                    onCheckedChange={alternar} />
          </div>
        </div>

        <div className="mt-3 grid gap-3 lg:grid-cols-2">
          <div className="min-w-0">
            {daMeta && (
              <div className="mb-2 rounded-md border border-sky-500/30 bg-sky-500/5 p-2.5">
                <p className="flex items-start gap-1.5 text-[11px] text-sky-500">
                  <Lock className="mt-px h-3 w-3 shrink-0" />
                  <span className="min-w-0 break-words">
                    Texto do template
                    <code className="mx-1 rounded bg-muted px-1 font-mono text-[10px]">
                      {t.meta_template_nome}
                    </code>
                    aprovado pela Meta — <strong>editar aqui não muda o que o cliente recebe</strong>.
                  </span>
                </p>
                <p className="mt-1.5 text-[10px] text-muted-foreground">
                  Status na Meta:{" "}
                  <strong className={t.meta_status === "APPROVED" ? "text-emerald-500" : "text-amber-500"}>
                    {t.meta_status ?? "—"}
                  </strong>
                  {t.meta_status !== "APPROVED" && " — nada é enviado até a aprovação."}
                </p>
              </div>
            )}

            <Textarea
              value={daMeta ? t.texto : rascunho.texto}
              onChange={(e) => setRascunho((r) => ({ ...r, texto: e.target.value }))}
              readOnly={daMeta}
              rows={9}
              className={`resize-y font-mono text-xs leading-relaxed${
                daMeta ? " cursor-default bg-muted/40 text-muted-foreground" : ""}`}
            />

            {daMeta ? (
              <div className="mt-2 space-y-1.5">
                <div className="flex flex-wrap gap-1">
                  {(t.meta_variaveis ?? []).map((v) => (
                    <span key={v.nome}
                          title={v.fallback ? `Reserva: "${v.fallback}"` : "Obrigatória"}
                          className={`rounded border px-1.5 py-0.5 font-mono text-[10px] ${
                            v.fallback
                              ? "text-muted-foreground"
                              : "border-amber-500/40 text-amber-500"}`}>
                      {`{{${v.nome}}}`}{v.fallback ? "" : " *"}
                    </span>
                  ))}
                </div>
              </div>
            ) : (
              <div className="mt-2 flex flex-wrap gap-1">
                {VARIAVEIS.map((v) => (
                  <button key={v.chave} type="button" title={v.descricao}
                          onClick={() => inserir(v.chave)}
                          className="rounded border px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground transition-colors hover:border-carbo-green/50 hover:text-foreground">
                    {`{{${v.chave}}}`}
                  </button>
                ))}
              </div>
            )}

            {!daMeta && desconhecidas.length > 0 && (
              <p className="mt-2 flex items-start gap-1.5 text-[11px] text-amber-500">
                <AlertTriangle className="mt-px h-3 w-3 shrink-0" />
                Variável que não existe: {desconhecidas.map((d) => `{{${d}}}`).join(", ")} —
                vai sair assim mesmo para o cliente.
              </p>
            )}

            {t.etapa === "entregue" && (
              <div className="mt-3 flex flex-wrap items-center gap-x-2 gap-y-1 sm:flex-nowrap">
                <span className="text-[11px] text-muted-foreground">esperar</span>
                <Input type="number" min={0} className="h-8 w-20"
                       value={rascunho.atraso_min}
                       onChange={(e) => setRascunho((r) => ({ ...r, atraso_min: Number(e.target.value) || 0 }))} />
                <span className="text-[11px] text-muted-foreground">minutos após a entrega</span>
              </div>
            )}
          </div>

          {/* Pré-visualização com a MESMA regra do envio, inclusive a de apagar
              a linha cuja variável está vazia. */}
          <div className="min-w-0">
            <div className="mb-1 flex items-center gap-1.5 text-[11px] text-muted-foreground">
              <Eye className="h-3 w-3" /> Como chega no WhatsApp
            </div>
            <div className="rounded-lg rounded-bl-sm border bg-carbo-green/5 p-3">
              <p className="whitespace-pre-wrap break-words text-xs leading-relaxed">
                {preview || <span className="text-muted-foreground">mensagem vazia</span>}
              </p>
            </div>
            {daMeta && previewMeta.faltando.length > 0 && (
              <p className="mt-1.5 flex items-start gap-1.5 text-[10px] text-amber-500">
                <AlertTriangle className="mt-px h-3 w-3 shrink-0" />
                Sem {previewMeta.faltando.join(", ")}, a mensagem espera.
              </p>
            )}
          </div>
        </div>

        <div className="mt-3 flex items-center gap-2">
          <Button size="sm" className="h-8 gap-1.5" disabled={!mudou || salvar.isPending}
                  onClick={() => salvar.mutate(rascunho, {
                    onSuccess: () => toast.success("Mensagem salva"),
                    onError: (e) => toast.error(`Não salvou: ${(e as Error).message}`),
                  })}>
            {salvar.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
            Salvar
          </Button>
          {mudou && <span className="text-[11px] text-amber-500">alterações não salvas</span>}
          <span className="ml-auto text-[10px] text-muted-foreground">
            {preview.length} caracteres
          </span>
        </div>
      </CarboCardContent>
    </CarboCard>
  );
}

const ICONE_STATUS = {
  enviado:  <CheckCircle2 className="h-3.5 w-3.5 text-emerald-500" />,
  erro:     <XCircle className="h-3.5 w-3.5 text-red-500" />,
  pendente: <Clock className="h-3.5 w-3.5 text-amber-500" />,
  ignorado: <XCircle className="h-3.5 w-3.5 text-muted-foreground" />,
};

export default function MensagensCliente() {
  const [params] = useSearchParams();
  /* De onde a pessoa veio. A Esteira manda o próprio caminho porque ele muda
     entre os apps; sem o parâmetro (link direto, favorito), o padrão é o do
     admin, que é onde esta tela nasceu. */
  const voltar = params.get("voltar") || "/ecommerce/esteira";

  const { data: templates, isLoading, error: erroTemplates, refetch: refetchTemplates } = useTemplatesMsg();
  const { data: numerosWa } = useNumerosWa();
  const usaEvolution = (templates ?? []).some((t) => t.canal_envio !== "meta");
  const nomeDoNumero = (t: TemplateMsg) => {
    if (t.canal_envio !== "meta") return t.instancia ?? "padrão (atendimento)";
    // Nulo cai no número de serviço — a MESMA reserva da `carbo_msg_fila`.
    const id = t.numero_id ?? "1255756280958635";
    const n = (numerosWa ?? []).find((x) => x.phone_number_id === id);
    return n
      ? `${n.rotulo}${n.numero_exibicao ? ` · ${n.numero_exibicao}` : ""} · API oficial`
      : `${id} · API oficial`;
  };
  const { data: envios, error: erroEnvios, refetch: refetchEnvios } = useEnviosMsg();
  const { data: naFila, error: erroFila } = useFilaMsg();

  /* Grupo selecionado. A recompra não é a sétima etapa da entrega — é outra
     conversa, de outro número — e empilhá-la no fim da mesma lista fazia
     parecer continuação do mesmo fluxo. */
  /* Na URL (`?aba=recompra`): F5 e link voltam ao mesmo grupo. "entrega" é o
     padrão e não vai para o endereço. */
  const [abaUrl, setAbaUrl] = useParamUrl("aba", "entrega");
  const grupo: GrupoMsg = GRUPOS.some((g) => g.id === abaUrl) ? (abaUrl as GrupoMsg) : "entrega";
  const setGrupo = (g: GrupoMsg) => setAbaUrl(g);
  const doGrupo = (templates ?? []).filter((t) => GRUPO_DA_ETAPA[t.etapa] === grupo);
  const ligadasNoGrupo = doGrupo.filter((t) => t.ativo).length;

  const ligadas = (templates ?? []).filter((t) => t.ativo).length;

  return (
    <div className="space-y-4 p-4 md:p-6">
      <CarboPageHeader
        icon={MessageSquare}
        title="Mensagens ao cliente"
        actions={
          <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
            <Button asChild size="sm" variant="outline" className="h-8 gap-1.5">
              <Link to={voltar}>
                <ArrowLeft className="h-3.5 w-3.5" /> Voltar à Esteira
              </Link>
            </Button>
            <div className="flex items-center gap-1.5">
              <Send className="h-3.5 w-3.5 text-carbo-green" />
              <span className="text-sm font-semibold tabular-nums">{erroTemplates ? "—" : `${ligadas}/6`}</span>
              <span className="text-[11px] text-muted-foreground">ligadas</span>
            </div>
            <div className="flex items-center gap-1.5">
              <Clock className="h-3.5 w-3.5 text-amber-500" />
              <span className="text-sm font-semibold tabular-nums">{erroFila ? "—" : naFila ?? 0}</span>
              <span className="text-[11px] text-muted-foreground">na fila agora</span>
            </div>
          </div>
        }
      />

      {/* Antes dos textos: de nada adianta a redação estar perfeita se o
          número que envia está desconectado.

          ⚠️ SÓ enquanto alguma etapa ainda sai pela Evolution. Este cartão é
          a conexão DELA; com as três pipelines na Cloud API, ele dizia em
          vermelho "os avisos automáticos não estão saindo" sobre uma tela onde
          os avisos estavam saindo — pela Meta, que ele não enxerga. Alarme
          sobre o canal errado ensina a ignorar alarme. Volta sozinho se
          alguma etapa voltar para a Evolution. */}
      {usaEvolution && <ConexaoWhatsApp />}

      {!erroTemplates && !isLoading && ligadas === 0 && (
        <div className="flex items-start gap-2 rounded-lg border border-amber-500/40 bg-amber-500/5 px-3 py-2 text-xs text-amber-600 dark:text-amber-500">
          <AlertTriangle className="mt-px h-4 w-4 shrink-0" />
          <span>Nenhuma mensagem ligada — nada é enviado.</span>
        </div>
      )}

      {erroTemplates ? (
        <ErroDeLeitura erro={erroTemplates} tentar={refetchTemplates} o="as mensagens" />
      ) : isLoading ? (
        <div className="flex items-center justify-center py-16 text-muted-foreground">
          <Loader2 className="mr-2 h-5 w-5 animate-spin" /> Carregando…
        </div>
      ) : (
        <div className="space-y-3">
          {/* Seletor de grupo ANTES da lista: ele troca o conjunto inteiro, e
              quem chega precisa saber em qual conversa está mexendo antes de
              ler qualquer texto. */}
          <div className="flex flex-wrap items-center gap-2">
            {GRUPOS.map((g) => {
              const n = (templates ?? []).filter(
                (t) => GRUPO_DA_ETAPA[t.etapa] === g.id && t.ativo).length;
              return (
                <Button key={g.id} size="sm"
                        variant={grupo === g.id ? "default" : "outline"}
                        className="gap-1.5" onClick={() => setGrupo(g.id)}>
                  {g.label}
                  {n > 0 && (
                    <span className="rounded bg-background/20 px-1 text-[11px] tabular-nums">{n}</span>
                  )}
                </Button>
              );
            })}
          </div>

          {/* ⚠️ De qual número este grupo sai. Sem isto escrito, ligar a
              recompra e ver a mensagem chegar pelo número de atendimento seria
              descoberto pelo cliente, não por nós. */}
          {doGrupo.length > 0 && (
            <p className="text-[11px] text-muted-foreground">
              Sai pelo número{" "}
              {/* ⚠️ Na Meta o número é `numero_id`, nunca `instancia` — que é o
                  nome da instância na EVOLUTION. Lendo só ela, a aba da
                  Recompra dizia "carbo-comercial" enquanto as ofertas saíam
                  pelo Clube: o mesmo engano que este aviso existe para evitar,
                  cometido pelo próprio aviso. */}
              <strong>{nomeDoNumero(doGrupo[0])}</strong>
              {ligadasNoGrupo === 0 && " · nenhuma mensagem ligada neste grupo"}
            </p>
          )}

          {doGrupo.map((t) => <Editor key={t.etapa} t={t} />)}
        </div>
      )}

      <CarboCard>
        <CarboCardContent className="p-4">
          <h3 className="mb-2 text-sm font-semibold">Últimos envios</h3>
          {erroEnvios ? (
            <ErroDeLeitura compacto erro={erroEnvios} tentar={refetchEnvios} o="os últimos envios" />
          ) : !envios?.length ? (
            <p className="text-[11px] text-muted-foreground">Nada enviado ainda.</p>
          ) : (
            <div className="max-h-80 space-y-1 overflow-y-auto">
              {envios.map((e) => (
                <div key={`${e.bling_id}-${e.etapa}`}
                     className="flex flex-wrap items-center gap-x-2 gap-y-0.5 border-b border-border/40 py-1.5 text-xs last:border-0">
                  {ICONE_STATUS[e.status]}
                  <span className="shrink-0 font-medium">{NOME_ETAPA[e.etapa as EtapaMsg] ?? e.etapa}</span>
                  <span className="shrink-0 font-mono text-[10px] text-muted-foreground">{e.telefone ?? "—"}</span>
                  <span className="order-last w-full min-w-0 truncate text-[11px] text-muted-foreground sm:order-none sm:w-auto sm:flex-1">
                    {e.motivo ?? e.mensagem?.split("\n")[0] ?? ""}
                  </span>
                  <span className="shrink-0 text-[10px] tabular-nums text-muted-foreground">
                    {new Date(e.enviado_em ?? e.detectado_em).toLocaleString("pt-BR", {
                      day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit",
                    })}
                  </span>
                </div>
              ))}
            </div>
          )}
        </CarboCardContent>
      </CarboCard>
    </div>
  );
}
