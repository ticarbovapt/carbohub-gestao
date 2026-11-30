import re,glob,json,textwrap,os
os.chdir(os.path.dirname(os.path.abspath(__file__)))
# nomes criados pelas migrações dos 4 repositórios (o que está fora não é tocado)
names=set()
pat=re.compile(r"create\s+(?:or\s+replace\s+)?(?:unlogged\s+)?(?:materialized\s+)?(?:table|view|function)\s+(?:if\s+not\s+exists\s+)?(?:\"?(\w+)\"?\.)?\"?(\w+)\"?",re.I)
ren=re.compile(r"rename\s+to\s+\"?(\w+)\"?",re.I)
for r in ["carbohub-gestao","carbohub-controle","carbohub-licenciados","carbohub-produtos"]:
  for f in glob.glob(f"/home/user/{r}/supabase/**/*.sql",recursive=True):
    t=open(f,encoding='utf8',errors='ignore').read()
    for m in pat.finditer(t): names.add(m.group(2).lower())
    for m in ren.finditer(t): names.add(m.group(1).lower())
lit=json.load(open('literais.json'))
json.dump({'conhecidos':sorted(names),'uso':{a:sorted(set(v)&names) for a,v in lit.items()}},open('uso_filtrado.json','w'))
d=json.load(open('uso_filtrado.json'))
out=[open('corpo.sql').read()]
def arr(xs):
    s=", ".join("'"+x+"'" for x in xs)
    return "array[\n"+textwrap.fill(s,width=100,initial_indent="  ",subsequent_indent="  ")+"\n]"
out.append("\n-- ── Os nomes que as migrações dos 4 repositórios criam (o que está fora disto não é tocado) ──")
out.append("truncate public.carbo_seg_conhecidos;")
out.append("insert into public.carbo_seg_conhecidos(nome) select unnest("+arr(d['conhecidos'])+");")
out.append("\n-- ── O que cada app USA (código alcançável a partir do main.tsx, medido em 30/11/2026) ──")
out.append("truncate public.carbo_seg_uso;")
for app,v in d['uso'].items():
    if app=='controle_repo': continue   # repositório parado desde 06/2026: a raiz viva é o src/ do gestao
    out.append(f"insert into public.carbo_seg_uso(app, nome) select '{app}', unnest("+arr(v)+") on conflict do nothing;")
out.append(open('funcoes.sql').read())
out.append('''

-- ═══════════════════════════════════════════════════════════════════════════
-- Calcula o plano e ENSAIA a aplicação inteira (tudo é desfeito no fim).
-- ⚠️ Falha do ensaio NÃO derruba a migração: ela roda pela integração, sem
-- ninguém ler, e abortar aqui travaria todas as migrações seguintes. O
-- resultado (bom ou ruim) fica em `carbo_seg_ensaio` para a consulta ler.
-- ═══════════════════════════════════════════════════════════════════════════
create table if not exists public.carbo_seg_ensaio (
  feito_em timestamptz not null default now(),
  ok       boolean not null,
  detalhe  text
);
alter table public.carbo_seg_ensaio enable row level security;
revoke all on public.carbo_seg_ensaio from anon, authenticated;

do $$
declare v_plano jsonb; v_ensaio jsonb;
begin
  v_plano  := public.carbo_seg_calcular();
  v_ensaio := public.carbo_seg_aplicar(true);
  if exists (select 1 from public.carbo_seg_aplicado) then
    raise exception 'o ensaio deixou rastro em carbo_seg_aplicado — não deveria';
  end if;
  insert into public.carbo_seg_ensaio(ok, detalhe)
  values (true, jsonb_build_object('plano', v_plano, 'ensaio', v_ensaio)::text);
exception when others then
  raise warning 'segurança: o ensaio falhou: % (%)', sqlerrm, sqlstate;
  insert into public.carbo_seg_ensaio(ok, detalhe) values (false, sqlstate || ' · ' || sqlerrm);
end $$;
''')
open('migracao.sql','w').write("\n".join(out))
print(len(open('migracao.sql').read()))
