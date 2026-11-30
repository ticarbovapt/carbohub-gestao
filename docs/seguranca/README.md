# Acesso por app — como regerar o mapa (20261208000001)

O mapa `carbo_seg_uso` (o que cada app usa) sai do CÓDIGO, não do banco.
Regerar quando um app passar a usar tabela/função que antes não usava:

```bash
node docs/seguranca/mapa.mjs          # segue os imports a partir do main.tsx de cada app (precisa dos 4 repos em /home/user)
python3 docs/seguranca/gerar.py       # monta a migração: corpo.sql + dados + funcoes.sql
```

`gerar.py` cruza as palavras do código (`literais.json`) com os nomes que as
migrações dos 4 repositórios criam e escreve `migracao.sql`. Copie para uma migração NOVA (não edite a antiga) com
só o `truncate`/`insert` de `carbo_seg_uso` e um `select public.carbo_seg_aplicar(false);`.

Teste local (Postgres 16 descartável): `teste_schema.sql` → migração →
`teste_dados.sql` → `teste_acesso.sql` → `reescrita.sql`.
