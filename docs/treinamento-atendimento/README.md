# Trilha de treinamento da célula de atendimento (Carbo Academy)

O curso **"Atendimento e pós-venda CarboZé"** no Carbo Academy
(`academy.carbohub.com.br`, repositório carbohub-produtos) sai inteiro DAQUI:
vídeos narrados, leituras e exercícios. Pedido do dono do processo (01/12/2026):
vídeos com voz da Microsoft, casos simulados de "como você segue", tipificação
que chegou errada, e questões que façam pensar.

```
curso.mjs         módulos e aulas, na ordem (vídeo → leitura → exercício)
roteiros.mjs      os 9 vídeos: cenas e a fala de cada uma
leituras.mjs      as 5 leituras (markdown; os fluxos entram como imagem)
questoes.mjs      os 5 exercícios, 55 questões (escolha · caso · tipificação)
gerar-videos.mjs  roteiros → MP4 (voz pt-BR-AntonioNeural, 720p)
gerar-sql.mjs     curso + leituras + questões → SQL do Academy
```

## O segundo curso: gestão da célula (`gestor/`)

**"Gestão da célula de atendimento"** (02/12/2026, pedido do dono do processo:
"um minicurso para o gestor de atendimento saber gestionar"): 5 módulos, 6
vídeos, 5 leituras e 36 questões, sobre o Admin → Atendimento. Mesmos
geradores, com `TRILHA=gestor`:

```bash
TRILHA=gestor node docs/treinamento-atendimento/gerar-sql.mjs > ../carbohub-produtos/supabase/_aplicar_manual/201_curso_gestao_celula_atendimento.sql
TRILHA=gestor PYTHON=python3 PW=… node docs/treinamento-atendimento/gerar-videos.mjs <saida>
```

- As cenas `print` levam `app: "admin"` e usam os prints da Documentação do
  Admin (`apps/admin/public/docs`, marcadores em `apps/admin/src/docs/marcadores.ts`).
- ⚠️ Fiel a `apps/admin/src/docs/secoes/atendimento.ts`: mudou tela ou regra
  do Admin → Atendimento, revise a leitura, a questão e o vídeo.
- `publico: "equipe"` de propósito: "Só a gestão" do Academy segue papéis do
  Portal e esconderia o curso do time interno. Quem vê decide a liberação do TI.

## Gerar os vídeos

Precisa de Python 3.10+ com `edge-tts`, Playwright/Chromium e ffmpeg.

```bash
pip install edge-tts
PYTHON=python3 PW=<playwright>/index.mjs node docs/treinamento-atendimento/gerar-videos.mjs <saida> [ids…]
```

- Atrás de proxy com CA própria: `TTS_CA=<bundle.crt>` (o edge-tts usa o certifi).
- `TTS_VOZ` troca a voz (padrão `pt-BR-AntonioNeural`), `TTS_RITMO` a velocidade.
- A fala fica em cache em `<saida>/.cache`: mudar a CENA não regrava a voz.
- Cenas: `titulo`, `texto`, `chat` (conversa fictícia com ficha), `fluxo` (o
  slide do fluxo do pós-venda com o passo aceso — as caixas vêm de
  `docs/posvenda/fluxos-pos-venda.json`) e `print` (print da Documentação do
  Atendimento com o marcador aceso — `apps/atendimento/src/docs/marcadores.ts`).
- ⚠️ Fluxo ou tela mudou ⇒ os vídeos que mostram aquilo ficam velhos. Gere de
  novo e troque o MP4 na aula pelo editor do Academy.
- ⚠️ Pessoas, pedidos e telefones dos vídeos são FICTÍCIOS. Nunca use cliente real.

## Gerar o SQL do curso

```bash
node docs/treinamento-atendimento/gerar-sql.mjs > ../carbohub-produtos/supabase/_aplicar_manual/200_curso_atendimento_posvenda.sql
```

- Ids FIXOS: rodar de novo não duplica (`on conflict do nothing`) — e também
  NÃO atualiza o que já existe. Corrigir depois de criado é pela tela do Academy.
- O curso nasce em RASCUNHO, com as aulas de vídeo SEM arquivo: cada MP4 sobe
  pelo editor (Academy → Cursos → o curso → a aula), e só então se publica.
- Precisa da migração das aulas de leitura e exercício
  (`20261118120000_academy_exercicios.sql`, no produtos) — o SQL aborta se faltar.
- ⚠️ A âncora do "material de apoio" usa a MESMA regra de `ancora()` do
  `Markdown.tsx` do Academy; o gerador recusa apoio para seção que não existe.
- ⚠️ A resposta certa vai para a letra do rodízio (espalha por igual entre
  A–D). E a certa não pode ser a mais longa: a questão passaria a testar leitura.

## Questão boa

As erradas são o erro que se comete de verdade (tipo pelo pedido em vez do
problema, prazo contado errado, decidir pelo cliente o que é escolha dele),
nunca absurdos. O caso traz o detalhe que decide (data, embalagem, rastreio) e
a explicação diz por que a certa vale e por que a tentadora não.
