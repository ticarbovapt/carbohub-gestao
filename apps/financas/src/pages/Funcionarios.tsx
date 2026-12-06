import { useState } from "react";
import { useParamUrl, ErroDeLeitura } from "@carbo/shell";
import { Users, Pencil, CheckCircle2, AlertCircle, UserPlus, Link2, Cake } from "lucide-react";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { CarboPageHeader } from "@/components/ui/carbo-page-header";
import { CarboCard, CarboCardContent } from "@/components/ui/carbo-card";
import { CarboButton } from "@/components/ui/carbo-button";
import { CarboBadge } from "@/components/ui/carbo-badge";
import { CarboInput } from "@/components/ui/carbo-input";
import { CarboSearchInput } from "@/components/ui/carbo-input";
import { DatePickerInput } from "@/components/ui/date-picker-input";
import { CarboTable, CarboTableHeader, CarboTableBody, CarboTableRow, CarboTableHead, CarboTableCell } from "@/components/ui/carbo-table";
import { CarboSkeleton } from "@/components/ui/CarboSkeleton";
import { CarboEmptyState } from "@/components/ui/carbo-empty-state";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useEmployeesFinance, useUpsertEmployeeFinance, type EmployeeRow, type EmployeeFinance, type SystemProfile } from "@/hooks/useEmployeeFinance";
import { useOrgLabels } from "@/hooks/useTeamMembers";
import { useAuth } from "@/contexts/AuthContext";
import { Aniversariantes } from "@/components/funcionarios/Aniversariantes";
import { parseBirth } from "@/lib/birthdays";

const initials = (name: string) => name.split(" ").filter(Boolean).slice(0, 2).map((p) => p[0]?.toUpperCase() ?? "").join("");

function Avatar({ url, name }: { url: string | null; name: string }) {
  return url
    ? <img src={url} alt={name} className="h-8 w-8 rounded-full object-cover shrink-0" />
    : <div className="h-8 w-8 rounded-full bg-muted flex items-center justify-center text-xs font-semibold text-muted-foreground shrink-0">{initials(name) || "?"}</div>;
}

const NO_USER = "__none__";

function EditDialog({
  open, initial, title, allowLink, unlinkedProfiles, onClose,
}: {
  open: boolean; initial: EmployeeFinance | null; title: string; allowLink: boolean;
  unlinkedProfiles: SystemProfile[]; onClose: () => void;
}) {
  const upsert = useUpsertEmployeeFinance();
  const [form, setForm] = useState<EmployeeFinance | null>(null);
  const [lastKey, setLastKey] = useState<string>("");
  // Reinicia o form ao abrir outro funcionário
  const key = (initial?.id ?? "") + "|" + (initial?.user_id ?? "") + "|" + (initial?.full_name ?? "");
  if (open && initial && key !== lastKey) { setLastKey(key); setForm({ ...initial }); }
  const f = form;
  const set = (k: keyof EmployeeFinance, v: string | null) => f && setForm({ ...f, [k]: v });

  if (!open || !f) return null;

  const save = () => {
    if (!f.full_name || !f.full_name.trim()) { return; }
    upsert.mutate(f, { onSuccess: onClose });
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-2xl max-h-[90dvh] overflow-y-auto">
        <DialogHeader><DialogTitle>{title}</DialogTitle></DialogHeader>

        <div className="grid sm:grid-cols-2 gap-4 py-2">
          <div className="space-y-1.5">
            <Label>Nome completo *</Label>
            <CarboInput value={f.full_name ?? ""} onChange={(e) => set("full_name", e.target.value)} placeholder="Nome completo" />
          </div>
          <div className="space-y-1.5">
            <Label>CPF</Label>
            <CarboInput value={f.cpf ?? ""} inputMode="numeric" onChange={(e) => set("cpf", mascaraCpf(e.target.value))} placeholder="000.000.000-00" />
          </div>
          <div className="space-y-1.5 sm:col-span-2">
            <Label>Data de aniversário</Label>
            <DatePickerInput
              value={f.birth_date ?? ""}
              onChange={(v) => set("birth_date", v || null)}
              monthYearDropdown
              disableFuture
              fromYear={1940}
              className="w-full h-9"
            />
          </div>

          {allowLink && (
            <div className="space-y-1.5 sm:col-span-2">
              <Label className="flex items-center gap-1.5"><Link2 className="h-3.5 w-3.5" /> Vincular usuário do sistema (opcional)</Label>
              <Select value={f.user_id ?? NO_USER} onValueChange={(v) => set("user_id", v === NO_USER ? null : v)}>
                <SelectTrigger><SelectValue placeholder="Sem usuário vinculado" /></SelectTrigger>
                <SelectContent>
                  <SelectItem value={NO_USER}>Sem usuário vinculado</SelectItem>
                  {unlinkedProfiles.map((p) => (
                    <SelectItem key={p.id} value={p.id}>{p.full_name || p.username || p.email || p.id}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}

          <div className="space-y-1.5">
            <Label>Tipo de chave PIX</Label>
            <Select value={f.pix_type ?? ""} onValueChange={(v) => set("pix_type", v)}>
              <SelectTrigger><SelectValue placeholder="Selecione" /></SelectTrigger>
              <SelectContent>
                <SelectItem value="cpf">CPF</SelectItem>
                <SelectItem value="cnpj">CNPJ</SelectItem>
                <SelectItem value="email">E-mail</SelectItem>
                <SelectItem value="telefone">Telefone</SelectItem>
                <SelectItem value="aleatoria">Aleatória</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label>Chave PIX</Label>
            <CarboInput value={f.pix_key ?? ""} onChange={(e) => set("pix_key", e.target.value)} placeholder="Chave PIX" />
          </div>

          <div className="space-y-1.5">
            <Label>Banco</Label>
            <CarboInput value={f.bank_name ?? ""} onChange={(e) => set("bank_name", e.target.value)} placeholder="Nome do banco" />
          </div>
          <div className="space-y-1.5">
            <Label>Código do banco</Label>
            <CarboInput value={f.bank_code ?? ""} onChange={(e) => set("bank_code", e.target.value)} placeholder="Ex.: 341" />
          </div>
          <div className="space-y-1.5">
            <Label>Agência</Label>
            <CarboInput value={f.bank_agency ?? ""} onChange={(e) => set("bank_agency", e.target.value)} placeholder="0000" />
          </div>
          <div className="space-y-1.5">
            <Label>Conta</Label>
            <CarboInput value={f.bank_account ?? ""} onChange={(e) => set("bank_account", e.target.value)} placeholder="00000-0" />
          </div>
          <div className="space-y-1.5">
            <Label>Tipo de conta</Label>
            <Select value={f.account_type ?? ""} onValueChange={(v) => set("account_type", v)}>
              <SelectTrigger><SelectValue placeholder="Selecione" /></SelectTrigger>
              <SelectContent>
                <SelectItem value="corrente">Corrente</SelectItem>
                <SelectItem value="poupanca">Poupança</SelectItem>
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-1.5">
            <Label>Telefone</Label>
            <CarboInput value={f.phone ?? ""} onChange={(e) => set("phone", e.target.value)} placeholder="(00) 00000-0000" />
          </div>
          <div className="space-y-1.5">
            <Label>Contato de emergência (nome)</Label>
            <CarboInput value={f.emergency_name ?? ""} onChange={(e) => set("emergency_name", e.target.value)} placeholder="Nome" />
          </div>
          <div className="space-y-1.5">
            <Label>Contato de emergência (telefone)</Label>
            <CarboInput value={f.emergency_phone ?? ""} onChange={(e) => set("emergency_phone", e.target.value)} placeholder="(00) 00000-0000" />
          </div>
          <div className="space-y-1.5 sm:col-span-2">
            <Label>Observações</Label>
            <CarboInput value={f.notes ?? ""} onChange={(e) => set("notes", e.target.value)} placeholder="Anotações" />
          </div>
        </div>

        <DialogFooter>
          <CarboButton variant="outline" onClick={onClose}>Cancelar</CarboButton>
          <CarboButton onClick={save} disabled={upsert.isPending || !f.full_name?.trim()}>{upsert.isPending ? "Salvando…" : "Salvar"}</CarboButton>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** 000.000.000-00 conforme se digita (só dígitos, até 11). */
const mascaraCpf = (v: string) => {
  const d = v.replace(/\D/g, "").slice(0, 11);
  return d.replace(/^(\d{3})(\d)/, "$1.$2").replace(/^(\d{3})\.(\d{3})(\d)/, "$1.$2.$3").replace(/\.(\d{3})(\d{1,2})$/, ".$1-$2");
};

export default function Funcionarios() {
  const { gestor } = useAuth();
  // Aba, setor e busca na URL (`?aba=aniversarios&setor=&busca=`), pra não
  // voltar pra "equipe" a cada F5. A aba era `?tab=`: o nome antigo continua
  // sendo LIDO (link salvo) e sai da URL na primeira troca. O setter parte da
  // URL atual (`useParamUrl`), nunca do `prev` do roteador — ver CLAUDE.md.
  const VALID_TABS = ["equipe", "aniversarios"];
  const [abaUrl, setAbaUrl] = useParamUrl("aba", "");
  const [tabAntiga, setTabAntiga] = useParamUrl("tab", "");
  const rawTab = abaUrl || tabAntiga || "equipe";
  const activeTab = VALID_TABS.includes(rawTab) ? rawTab : "equipe";
  const setActiveTab = (v: string) => { setAbaUrl(v === "equipe" ? null : v); setTabAntiga(null); };
  const { rows, unlinkedProfiles, isLoading, error, refetch } = useEmployeesFinance();
  const { data: labels } = useOrgLabels();
  const deptLabel = labels?.deptLabel ?? {};
  const [search, setSearch] = useParamUrl("busca", "", { replace: true });
  const [setor, setSetor] = useParamUrl("setor", "__all__");
  const [editing, setEditing] = useState<{ initial: EmployeeFinance; title: string; allowLink: boolean } | null>(null);

  // Setores presentes na lista (pra montar o filtro), com rótulo legível.
  const setores = Array.from(new Set(rows.map((r) => r.department).filter(Boolean) as string[]))
    .sort((a, b) => (deptLabel[a] ?? a).localeCompare(deptLabel[b] ?? b, "pt-BR"));

  const q = search.trim().toLowerCase();
  const list = rows.filter((r) => {
    if (setor !== "__all__" && r.department !== setor && r.secondaryDepartment !== setor) return false;
    if (q && !(r.displayName.toLowerCase().includes(q) || (r.username || "").toLowerCase().includes(q))) return false;
    return true;
  });

  const openEdit = (r: EmployeeRow) => setEditing({
    initial: {
      id: r.id, user_id: r.user_id, full_name: r.full_name ?? r.displayName, cpf: r.cpf, birth_date: r.birth_date,
      pix_key: r.pix_key, pix_type: r.pix_type, bank_name: r.bank_name, bank_code: r.bank_code,
      bank_agency: r.bank_agency, bank_account: r.bank_account, account_type: r.account_type,
      phone: r.phone, emergency_name: r.emergency_name, emergency_phone: r.emergency_phone, notes: r.notes,
    },
    title: `Dados financeiros — ${r.displayName}`,
    allowLink: r.origin === "avulso", // perfil do sistema já é o vínculo; avulso pode vincular
  });

  // "Novo funcionário" é pra gente que NÃO é usuário do sistema (avulso). Quem já
  // é usuário do sistema já aparece na lista — basta editar a linha dele. Por isso
  // aqui não oferecemos vínculo (evita duplicar). O vínculo aparece ao EDITAR um
  // avulso, quando ele passar a ter usuário no sistema.
  const openNew = () => setEditing({
    initial: { id: null, user_id: null, full_name: "", cpf: null, birth_date: null, pix_key: null, pix_type: null, bank_name: null, bank_code: null, bank_agency: null, bank_account: null, account_type: null, phone: null, emergency_name: null, emergency_phone: null, notes: null },
    title: "Novo funcionário (avulso)",
    allowLink: false,
  });

  if (!gestor) {
    return (
      <div className="space-y-6">
        <CarboPageHeader title="Funcionários" icon={Users} />
        <CarboCard><CarboCardContent>
          <CarboEmptyState icon={AlertCircle} title="Acesso restrito"
            description="Só gestores podem ver dados financeiros de funcionários." />
        </CarboCardContent></CarboCard>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <CarboPageHeader
        title="Funcionários"
        icon={Users}
        actions={<CarboButton className="gap-1.5" onClick={openNew}><UserPlus className="h-4 w-4" /> Novo funcionário</CarboButton>}
      />

      <Tabs value={activeTab} onValueChange={setActiveTab}>
        <TabsList>
          <TabsTrigger value="equipe" className="gap-1.5"><Users className="h-4 w-4" /> Equipe</TabsTrigger>
          <TabsTrigger value="aniversarios" className="gap-1.5"><Cake className="h-4 w-4" /> Aniversariantes</TabsTrigger>
        </TabsList>

        <TabsContent value="equipe" className="mt-4">
      <CarboCard>
        <CarboCardContent className="pt-6 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-end gap-3">
            <div className="w-full sm:w-56">
              <Select value={setor} onValueChange={setSetor}>
                <SelectTrigger><SelectValue placeholder="Setor" /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="__all__">Todos os setores</SelectItem>
                  {setores.map((d) => <SelectItem key={d} value={d}>{deptLabel[d] ?? d}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div className="w-full sm:w-72">
              <CarboSearchInput placeholder="Buscar funcionário…" value={search} onChange={(e) => setSearch(e.target.value)} />
            </div>
          </div>

          {error ? (
            <ErroDeLeitura erro={error} tentar={refetch} o="os funcionários" />
          ) : isLoading ? (
            <div className="space-y-2">{Array.from({ length: 5 }).map((_, i) => <CarboSkeleton key={i} className="h-12 w-full" />)}</div>
          ) : list.length === 0 ? (
            <CarboEmptyState icon={Users} title="Nenhum funcionário" description={search ? "Nenhum encontrado." : undefined} />
          ) : (
            <CarboTable>
              <CarboTableHeader>
                <CarboTableRow>
                  <CarboTableHead>Funcionário</CarboTableHead>
                  <CarboTableHead>Setor</CarboTableHead>
                  <CarboTableHead>Aniversário</CarboTableHead>
                  <CarboTableHead>PIX</CarboTableHead>
                  <CarboTableHead>Banco</CarboTableHead>
                  <CarboTableHead>Telefone</CarboTableHead>
                  <CarboTableHead>Cadastro</CarboTableHead>
                  <CarboTableHead className="text-right">Ação</CarboTableHead>
                </CarboTableRow>
              </CarboTableHeader>
              <CarboTableBody>
                {list.map((r) => (
                  <CarboTableRow key={r.key}>
                    <CarboTableCell className="font-medium">
                      <div className="flex items-center gap-2.5">
                        <Avatar url={r.avatarUrl} name={r.displayName} />
                        <span>{r.displayName}</span>
                      </div>
                    </CarboTableCell>
                    <CarboTableCell>
                      {r.department
                        ? <span>{deptLabel[r.department] ?? r.department}</span>
                        : <span className="text-muted-foreground text-xs">Avulso</span>}
                    </CarboTableCell>
                    <CarboTableCell>
                      {(() => {
                        const b = parseBirth(r.birth_date);
                        return b
                          ? <span className="tabular-nums flex items-center gap-1.5"><Cake className="h-3.5 w-3.5 text-muted-foreground" />{String(b.day).padStart(2, "0")}/{String(b.month).padStart(2, "0")}</span>
                          : <span className="text-muted-foreground text-xs">—</span>;
                      })()}
                    </CarboTableCell>
                    <CarboTableCell className="max-w-[180px] truncate">{r.pix_key || <span className="text-muted-foreground">—</span>}</CarboTableCell>
                    <CarboTableCell>{r.bank_name ? `${r.bank_name}${r.bank_agency ? ` · ag ${r.bank_agency}` : ""}` : <span className="text-muted-foreground">—</span>}</CarboTableCell>
                    <CarboTableCell>{r.phone || <span className="text-muted-foreground">—</span>}</CarboTableCell>
                    <CarboTableCell>
                      {r.hasData
                        ? <CarboBadge variant="success" className="gap-1"><CheckCircle2 className="h-3 w-3" /> Completo</CarboBadge>
                        : <CarboBadge variant="warning" className="gap-1"><AlertCircle className="h-3 w-3" /> Pendente</CarboBadge>}
                    </CarboTableCell>
                    <CarboTableCell className="text-right">
                      <CarboButton size="sm" variant="outline" className="gap-1.5" onClick={() => openEdit(r)}>
                        <Pencil className="h-3.5 w-3.5" /> Editar
                      </CarboButton>
                    </CarboTableCell>
                  </CarboTableRow>
                ))}
              </CarboTableBody>
            </CarboTable>
          )}
        </CarboCardContent>
      </CarboCard>
        </TabsContent>

        <TabsContent value="aniversarios" className="mt-4">
          {error ? <ErroDeLeitura erro={error} tentar={refetch} o="os funcionários" /> : <Aniversariantes rows={rows} />}
        </TabsContent>
      </Tabs>

      <EditDialog
        open={!!editing}
        initial={editing?.initial ?? null}
        title={editing?.title ?? ""}
        allowLink={editing?.allowLink ?? false}
        unlinkedProfiles={unlinkedProfiles}
        onClose={() => setEditing(null)}
      />
    </div>
  );
}
