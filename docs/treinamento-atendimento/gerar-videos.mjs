// ─────────────────────────────────────────────────────────────────────────────
// Gera os VÍDEOS da trilha de atendimento (Carbo Academy) a partir de
// `roteiros.mjs`: cada cena vira uma imagem 1280×720 (Chromium) e uma fala
// (voz neural pt-BR-AntonioNeural, da Microsoft, pelo `edge-tts`), e o ffmpeg
// junta tudo num MP4 720p leve (H.264 + AAC, "faststart").
//
//   node docs/treinamento-atendimento/gerar-videos.mjs [saida] [id…]
//
// Precisa de: node 22 + playwright (Chromium), ffmpeg, python 3 com `edge-tts`
// (pip install edge-tts). Atrás de proxy com certificado próprio, aponte
// SSL_CERT_FILE / TTS_CA para o bundle (o edge-tts usa o certifi).
//
// As imagens vêm do próprio repositório: os slides dos fluxos
// (`apps/atendimento/public/fluxos-posvenda/`, com a posição de cada passo em
// `docs/posvenda/fluxos-pos-venda.json`) e os prints da documentação do
// Atendimento (`apps/atendimento/public/docs/`, com os marcadores em
// `apps/atendimento/src/docs/marcadores.ts`). Dados dos prints são FICTÍCIOS.
// Fluxo ou tela mudou ⇒ gere de novo.
// ─────────────────────────────────────────────────────────────────────────────
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const AQUI = dirname(fileURLToPath(import.meta.url));
const RAIZ = resolve(AQUI, "../..");
const SAIDA = resolve(process.argv[2] ?? join(AQUI, "saida"));
const SO = process.argv.slice(3);
const CACHE = join(SAIDA, ".cache");
mkdirSync(CACHE, { recursive: true });

const VOZ = process.env.TTS_VOZ ?? "pt-BR-AntonioNeural";
const RITMO = process.env.TTS_RITMO ?? "+0%";
const PY = process.env.PYTHON ?? "python3";
const PW = process.env.PW ?? "playwright";
const CHROME = process.env.CHROME;

const { chromium } = await import(PW);
// TRILHA=gestor lê os roteiros de ./gestor/ (o curso do gestor da célula).
const TRILHA = process.env.TRILHA ? `./${process.env.TRILHA}/` : "./";
const { ROTEIROS } = await import(`${TRILHA}roteiros.mjs`);

// ── Insumos ─────────────────────────────────────────────────────────────────
const FLUXOS = JSON.parse(readFileSync(join(RAIZ, "docs/posvenda/fluxos-pos-venda.json"), "utf8"));
// Os prints da Documentação de cada app (`app` na cena; padrão: atendimento).
const MARC = {};
function marcadoresDe(app) {
  if (!MARC[app]) {
    const t = readFileSync(join(RAIZ, `apps/${app}/src/docs/marcadores.ts`), "utf8");
    MARC[app] = new Function(`return ${t.slice(t.indexOf("= {") + 2).replace(/;\s*$/, "")}`)();
  }
  return MARC[app];
}
const dataUri = (arq) => `data:image/jpeg;base64,${readFileSync(arq).toString("base64")}`;
const slideArq = (n) => join(RAIZ, `apps/atendimento/public/fluxos-posvenda/pagina-${n}.jpg`);
const printArq = (k, app = "atendimento") => join(RAIZ, `apps/${app}/public/docs/${k}.jpg`);

/** A caixa (em polegadas do slide) vira % da imagem. */
function caixaDoPasso(slide, passo) {
  const s = FLUXOS.slides.find((x) => x.n === slide);
  const c = s?.passos?.[passo];
  if (!c) throw new Error(`slide ${slide} não tem o passo "${passo}"`);
  return { x: (100 * c.x) / FLUXOS.largura, y: (100 * c.y) / FLUXOS.altura, w: (100 * c.w) / FLUXOS.largura, h: (100 * c.h) / FLUXOS.altura };
}

// ── O desenho da cena (HTML) ────────────────────────────────────────────────
const esc = (t = "") => String(t).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const negrito = (t) => esc(t).replace(/\*\*([^*]+)\*\*/g, "<b>$1</b>").replace(/\n/g, "<br>");

const CSS = `
*{box-sizing:border-box;margin:0;padding:0}
body{width:1280px;height:720px;overflow:hidden;font-family:Inter,sans-serif;background:#f4f6f5;color:#16201b}
.topo{height:52px;display:flex;align-items:center;justify-content:space-between;padding:0 36px;border-bottom:1px solid #dfe5e1;background:#fff}
.marca{display:flex;align-items:center;gap:10px;font-weight:700;font-size:15px;letter-spacing:.2px}
.marca i{width:10px;height:10px;border-radius:50%;background:#3BC770;display:inline-block}
.vtitulo{font-size:14px;color:#5b6b62;font-weight:500}
.palco{position:absolute;top:52px;left:0;right:0;bottom:0}
.leg{position:absolute;left:36px;right:36px;bottom:22px;background:rgba(14,22,18,.86);color:#fff;font-size:21px;line-height:1.35;font-weight:500;padding:12px 18px;border-radius:10px;text-align:center}
.leg b{color:#7ee2a6}
.cap{position:absolute;inset:0}
.tit{display:flex;flex-direction:column;justify-content:center;height:100%;padding:0 110px;gap:22px}
.tit .kick{color:#1f9d55;font-weight:700;font-size:20px;text-transform:uppercase;letter-spacing:2px}
.tit h1{font-family:'Inter Display',Inter;font-size:60px;line-height:1.08;font-weight:800;max-width:1000px}
.tit p{font-size:25px;color:#45554c;max-width:900px;line-height:1.4}
.tit .barra{width:90px;height:6px;border-radius:3px;background:#3BC770}
.txt{padding:40px 80px 120px;display:flex;flex-direction:column;gap:22px;height:100%}
.txt h2{font-family:'Inter Display',Inter;font-size:40px;font-weight:800;line-height:1.1}
.txt ul{list-style:none;display:flex;flex-direction:column;gap:14px}
.txt li{background:#fff;border:1px solid #dfe5e1;border-left:6px solid #3BC770;border-radius:10px;padding:14px 20px;font-size:23px;line-height:1.35}
.txt li.nao{border-left-color:#e5484d}
.txt li.alerta{border-left-color:#f5a524}
.txt li b{font-weight:700}
.chat{display:flex;gap:34px;padding:26px 60px 110px;height:100%}
.fone{width:560px;background:#efeae2;border-radius:18px;border:1px solid #d9d3c8;display:flex;flex-direction:column;overflow:hidden}
.fone .cab{background:#1f7a4d;color:#fff;padding:14px 18px;font-weight:600;font-size:18px;display:flex;justify-content:space-between}
.fone .cab span{font-weight:400;opacity:.85;font-size:15px}
.msgs{flex:1;padding:16px;display:flex;flex-direction:column;gap:10px;justify-content:flex-end}
.b{max-width:80%;padding:10px 14px;border-radius:12px;font-size:19px;line-height:1.35;box-shadow:0 1px 0 rgba(0,0,0,.08)}
.b.c{background:#fff;align-self:flex-start;border-top-left-radius:3px}
.b.v{background:#d9fdd3;align-self:flex-end;border-top-right-radius:3px}
.b.s{align-self:center;background:#fdf6d8;color:#6b5a1a;font-size:15px;border-radius:8px}
.b.novo{outline:3px solid #f5a524;outline-offset:2px}
.b .q{display:block;font-size:13px;color:#5b6b62;margin-bottom:2px;font-weight:600}
.lado{flex:1;display:flex;flex-direction:column;gap:16px;padding-top:6px}
.ficha{background:#fff;border:1px solid #dfe5e1;border-radius:12px;padding:16px 20px;display:flex;flex-direction:column;gap:8px}
.ficha h3{font-size:15px;text-transform:uppercase;letter-spacing:1.2px;color:#5b6b62}
.ficha div{display:flex;gap:10px;font-size:20px}
.ficha div span:first-child{color:#5b6b62;min-width:150px}
.ficha div span:last-child{font-weight:600}
.nota{background:#fff;border:2px solid #3BC770;border-radius:12px;padding:16px 20px;font-size:22px;line-height:1.4}
.nota.alerta{border-color:#f5a524}
.nota .r{font-size:14px;text-transform:uppercase;letter-spacing:1.2px;color:#1f9d55;font-weight:700;display:block;margin-bottom:4px}
.nota.alerta .r{color:#b26b00}
.cam{position:absolute;left:30px;right:30px;top:16px;bottom:96px;overflow:hidden;border-radius:12px;background:#fff;border:1px solid #dfe5e1}
.cam .mov{position:absolute;left:0;top:0;transform-origin:0 0}
.cam img{display:block}
.box{position:absolute;border-radius:10px}
.box.atual{border:5px solid #e5484d;box-shadow:0 0 0 9999px rgba(10,20,15,.18)}
.box.feito{border:4px dashed #1f9d55}
.box .n{position:absolute;left:-18px;top:-18px;width:34px;height:34px;border-radius:50%;background:#e5484d;color:#fff;font-weight:800;font-size:18px;display:flex;align-items:center;justify-content:center}
.etq{position:absolute;right:46px;top:30px;background:#16201b;color:#fff;font-size:17px;font-weight:600;padding:8px 14px;border-radius:8px}
`;

function moldura(video, corpo, legenda) {
  return `<!doctype html><html><head><meta charset="utf-8"><style>${CSS}</style></head><body>
<div class="topo"><div class="marca"><i></i>Carbo Academy · Atendimento</div><div class="vtitulo">${esc(video.titulo)}</div></div>
<div class="palco">${corpo}${legenda ? `<div class="leg">${negrito(legenda)}</div>` : ""}</div></body></html>`;
}

function htmlCena(video, c) {
  switch (c.tipo) {
    case "titulo":
      return moldura(video, `<div class="tit">${c.kick ? `<div class="kick">${esc(c.kick)}</div>` : ""}<div class="barra"></div><h1>${esc(c.titulo)}</h1>${c.sub ? `<p>${negrito(c.sub)}</p>` : ""}</div>`);
    case "texto":
      return moldura(video, `<div class="txt"><h2>${esc(c.titulo)}</h2><ul>${c.pontos.map((p) => {
        const cls = p.startsWith("✗ ") ? "nao" : p.startsWith("! ") ? "alerta" : "";
        return `<li class="${cls}">${negrito(p.replace(/^(✗|!) /, ""))}</li>`;
      }).join("")}</ul></div>`, c.legenda);
    case "chat": {
      const msgs = c.mensagens.slice(0, c.ate ?? c.mensagens.length);
      const ult = msgs.length - 1;
      const CLS = { cliente: "c", atendente: "v", sistema: "s" };
      const bolhas = msgs.map((m, i) => `<div class="b ${CLS[m.de]}${c.ate != null && c.marcarNova !== false && i === ult ? " novo" : ""}">${m.quem ? `<span class="q">${esc(m.quem)}</span>` : ""}${negrito(m.texto)}</div>`).join("");
      const ficha = c.ficha ? `<div class="ficha"><h3>${esc(c.fichaTitulo ?? "O pedido")}</h3>${c.ficha.map(([r, v]) => `<div><span>${esc(r)}</span><span>${negrito(v)}</span></div>`).join("")}</div>` : "";
      const nota = c.nota ? `<div class="nota ${c.notaAlerta ? "alerta" : ""}"><span class="r">${esc(c.notaRotulo ?? "Como ler")}</span>${negrito(c.nota)}</div>` : "";
      return moldura(video, `<div class="chat"><div class="fone"><div class="cab">${esc(c.cliente ?? "Cliente")}<span>${esc(c.canal ?? "WhatsApp · CarboZé SAC")}</span></div><div class="msgs">${bolhas}</div></div><div class="lado">${ficha}${nota}</div></div>`, c.legenda);
    }
    case "fluxo":
    case "print": {
      const ehFluxo = c.tipo === "fluxo";
      const img = ehFluxo ? dataUri(slideArq(c.slide)) : dataUri(printArq(c.print, c.app));
      const caixas = [];
      if (ehFluxo) {
        for (const p of c.feitos ?? []) caixas.push({ ...caixaDoPasso(c.slide, p), cls: "feito" });
        for (const p of [].concat(c.passo ?? [])) caixas.push({ ...caixaDoPasso(c.slide, p), cls: "atual" });
      } else {
        const m = marcadoresDe(c.app ?? "atendimento")[c.print] ?? {};
        for (const n of [].concat(c.marcador ?? [])) {
          if (!m[n]) throw new Error(`print ${c.print} sem marcador ${n}`);
          caixas.push({ ...m[n], cls: "atual", n: c.numero === false ? null : n });
        }
      }
      const foco = c.foco ?? (caixas.filter((b) => b.cls === "atual").length ? uniao(caixas.filter((b) => b.cls === "atual")) : null);
      const zoom = c.zoom ?? (ehFluxo ? 1.7 : 2.0);
      return moldura(video, `<div class="cam" id="cam"><div class="mov" id="mov"><img id="img" src="${img}">${caixas.map((b) =>
        `<div class="box ${b.cls}" data-x="${b.x}" data-y="${b.y}" data-w="${b.w}" data-h="${b.h}">${b.n ? `<span class="n">${b.n}</span>` : ""}</div>`).join("")}</div></div>
${c.etiqueta ? `<div class="etq">${esc(c.etiqueta)}</div>` : ""}
<script>(()=>{
const foco=${JSON.stringify(foco)}, zoomMax=${zoom}, inteiro=${c.inteiro ? "true" : "false"};
const img=document.getElementById('img'), mov=document.getElementById('mov'), cam=document.getElementById('cam');
function arma(){
  const W=img.naturalWidth,H=img.naturalHeight,CW=cam.clientWidth,CH=cam.clientHeight;
  const fit=Math.min(CW/W,CH/H);
  let s=fit, tx=(CW-W*fit)/2, ty=(CH-H*fit)/2;
  if(foco && !inteiro){
    const fx=foco.x/100*W, fy=foco.y/100*H, fw=foco.w/100*W, fh=foco.h/100*H;
    s=Math.max(fit, Math.min(Math.max(fit*zoomMax, 1.15), CW/(fw*1.9), CH/(fh*2.6)));
    tx=CW/2-(fx+fw/2)*s; ty=CH/2-(fy+fh/2)*s;
    if(W*s>=CW){tx=Math.min(0,Math.max(CW-W*s,tx))}else{tx=(CW-W*s)/2}
    if(H*s>=CH){ty=Math.min(0,Math.max(CH-H*s,ty))}else{ty=(CH-H*s)/2}
  }
  img.style.width=W+'px'; img.style.height=H+'px';
  mov.style.transform='translate('+tx+'px,'+ty+'px) scale('+s+')';
  document.querySelectorAll('.box').forEach(b=>{
    const pad=6/s;
    b.style.left=(b.dataset.x/100*W-pad)+'px'; b.style.top=(b.dataset.y/100*H-pad)+'px';
    b.style.width=(b.dataset.w/100*W+2*pad)+'px'; b.style.height=(b.dataset.h/100*H+2*pad)+'px';
    b.style.borderWidth=(b.classList.contains('atual')?5:4)/s+'px'; b.style.borderRadius=10/s+'px';
    const n=b.querySelector('.n'); if(n){n.style.transform='scale('+(1/s)+')';n.style.transformOrigin='0 0';}
  });
  document.body.dataset.pronto='1';
}
if(img.complete) arma(); else img.onload=arma;
})();</script>`, c.legenda);
    }
    default:
      throw new Error(`cena sem tipo: ${JSON.stringify(c).slice(0, 80)}`);
  }
}

function uniao(bs) {
  const x0 = Math.min(...bs.map((b) => b.x)), y0 = Math.min(...bs.map((b) => b.y));
  const x1 = Math.max(...bs.map((b) => b.x + b.w)), y1 = Math.max(...bs.map((b) => b.y + b.h));
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

// ── Voz, imagem e vídeo ─────────────────────────────────────────────────────
const hash = (s) => createHash("sha1").update(s).digest("hex").slice(0, 16);
const falarPy = join(CACHE, "falar.py");
writeFileSync(falarPy, `import sys, os, certifi
ca = os.environ.get("TTS_CA") or os.environ.get("SSL_CERT_FILE")
if ca: certifi.where = lambda: ca
import asyncio, edge_tts
voz, entrada, saida, ritmo = sys.argv[1:5]
asyncio.run(edge_tts.Communicate(open(entrada, encoding="utf-8").read(), voz, rate=ritmo).save(saida))
`);

function falar(texto) {
  const h = hash(`${VOZ}|${RITMO}|${texto}`);
  const mp3 = join(CACHE, `${h}.mp3`);
  if (!existsSync(mp3)) {
    const txt = join(CACHE, `${h}.txt`);
    writeFileSync(txt, texto);
    for (let t = 1; ; t++) {
      try { execFileSync(PY, [falarPy, VOZ, txt, mp3, RITMO], { stdio: "pipe" }); break; }
      catch (e) { if (t >= 4) throw e; }
    }
  }
  const dur = Number(execFileSync("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", mp3]).toString());
  return { mp3, dur };
}

/** Pronúncia: o que a voz lê diferente do que se escreve na tela. */
function paraFala(t) {
  return t
    .replace(/\*\*/g, "")
    .replace(/\/([a-z_]+)/g, (_, a) => `barra ${a.replace(/_/g, " ")}`)
    .replace(/\bCarboZé\b/g, "Carbozé").replace(/\bCarboVAPT\b/g, "Carbovapt")
    .replace(/\bSAC\b/g, "sac").replace(/\bCDC\b/g, "Código de Defesa do Consumidor")
    .replace(/\bart\. (\d+)/gi, "artigo $1").replace(/\b24 h\b/g, "24 horas").replace(/\bML\b/g, "Mercado Livre")
    .replace(/\bPix\b/g, "pix").replace(/\bNF\b/g, "nota fiscal").replace(/\b(\d+) h\b/g, "$1 horas");
}

const browser = await chromium.launch(CHROME ? { executablePath: CHROME } : {});
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
page.on("pageerror", (e) => console.error("  [cena] erro na página:", e.message));

for (const v of ROTEIROS) {
  if (SO.length && !SO.includes(v.id)) continue;
  console.log(`▶ ${v.id} — ${v.titulo}`);
  const partes = [];
  for (const [i, c] of v.cenas.entries()) {
    const html = htmlCena(v, c);
    const hImg = hash(html);
    const png = join(CACHE, `${hImg}.png`);
    if (!existsSync(png)) {
      await page.setContent(html, { waitUntil: "load" });
      if (c.tipo === "fluxo" || c.tipo === "print") await page.waitForFunction(() => document.body.dataset.pronto === "1");
      await page.evaluate(() => document.fonts.ready);
      await page.screenshot({ path: png });
    }
    const { mp3, dur } = falar(paraFala(c.fala));
    const total = dur + 0.35 + (c.pausa ?? 0.55);
    const seg = join(CACHE, `${hash(hImg + mp3 + total)}.mp4`);
    if (!existsSync(seg)) {
      execFileSync("ffmpeg", ["-y", "-v", "error", "-loop", "1", "-framerate", "30", "-i", png, "-i", mp3,
        "-filter_complex", `[0:v]fade=in:st=0:d=0.25,fade=out:st=${(total - 0.25).toFixed(2)}:d=0.25,format=yuv420p[v];[1:a]adelay=350|350,apad,aresample=44100[a]`,
        "-map", "[v]", "-map", "[a]", "-t", total.toFixed(2), "-c:v", "libx264", "-preset", "medium", "-tune", "stillimage", "-crf", "24",
        "-r", "30", "-c:a", "aac", "-b:a", "96k", "-ac", "1", seg]);
    }
    partes.push(seg);
    process.stdout.write(`  cena ${i + 1}/${v.cenas.length} · ${dur.toFixed(1)} s\n`);
  }
  const lista = join(CACHE, `${v.id}.txt`);
  writeFileSync(lista, partes.map((p) => `file '${p}'`).join("\n"));
  const mp4 = join(SAIDA, `${v.arquivo ?? v.id}.mp4`);
  execFileSync("ffmpeg", ["-y", "-v", "error", "-f", "concat", "-safe", "0", "-i", lista, "-c", "copy", "-movflags", "+faststart", mp4]);
  const dur = Number(execFileSync("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", mp4]).toString());
  const seg = Math.round(dur);
  console.log(`  ✓ ${mp4} · ${Math.floor(seg / 60)}:${String(seg % 60).padStart(2, "0")}`);
}
await browser.close();
