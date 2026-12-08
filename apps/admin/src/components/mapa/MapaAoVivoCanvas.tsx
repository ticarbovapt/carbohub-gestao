import { forwardRef, useEffect, useImperativeHandle, useRef } from "react";
import { COR, K_PROJ, type BrasilPontos, type CidadeDoDia, type Local, type TipoVenda } from "@/lib/mapaAoVivo";

// ─────────────────────────────────────────────────────────────────────────────
// O desenho do Mapa ao vivo, num <canvas> só.
//
//   fundo     a grade de pontos do Brasil + os contornos das UFs, pintados UMA
//             vez num canvas de apoio (refeito só ao redimensionar ou quando um
//             estado ganha a primeira venda do dia)
//   cidades   cada cidade com venda hoje pisca até o fim do dia (anel que abre
//             e some, núcleo que respira); a fase é por cidade, senão o Brasil
//             inteiro piscaria em uníssono
//   gota      a venda nova cai como meteoro (curva, rastro e faíscas), bate,
//             espirra e abre duas ondas; o rótulo fica 6 s ao lado da cidade
//
// ⚠️ A gota oficial do CarboZé entra trocando um arquivo: se existir
// `public/mapa/gota.png` (gota em pé, ponta para CIMA, fundo transparente), ela
// é desenhada no lugar da gota vetorial. Sem o arquivo, vale a vetorial.
// ─────────────────────────────────────────────────────────────────────────────

export interface MapaAoVivoApi {
  /** A gota cai em `local`; `aoBater` roda no impacto (é quando a cidade acende). */
  cair(local: Local, tipo: TipoVenda, rotulo: { titulo: string; sub: string }, aoBater?: () => void, rotuloMs?: number): void;
}

interface Props {
  brasil: BrasilPontos;
  cidades: CidadeDoDia[];
  /** Largura (px) à direita reservada ao painel, para o Brasil não ficar por baixo dele. */
  reservaDireita?: number;
  className?: string;
}

interface Pt { x: number; y: number }
interface Meteoro {
  de: Pt; ctrl: Pt; para: Pt; t0: number; dur: number; tipo: TipoVenda;
  rastro: Pt[]; rotulo: { titulo: string; sub: string }; aoBater?: () => void; local: Local; rotuloMs: number;
}
interface Impacto { p: Pt; t0: number; tipo: TipoVenda }
interface Particula { x: number; y: number; vx: number; vy: number; t0: number; vida: number; tipo: TipoVenda; r: number }
interface Rotulo { local: Local; t0: number; titulo: string; sub: string; tipo: TipoVenda; dur: number }

const DUR_QUEDA = 1500;
const DUR_ROTULO = 6000;

const rgba = (t: TipoVenda, a: number) => `rgba(${COR[t][0]},${COR[t][1]},${COR[t][2]},${a})`;
const hash = (s: string) => { let h = 0; for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0; return Math.abs(h); };
const easeIn = (t: number) => t * t * (1.2 - 0.2 * t);

/** Gota vetorial: ponta para CIMA, centro da parte redonda em (0, 0), raio r. */
function desenharGota(ctx: CanvasRenderingContext2D, r: number) {
  ctx.beginPath();
  ctx.moveTo(0, -r * 2.1);
  ctx.bezierCurveTo(r * 0.35, -r * 1.35, r * 1.05, -r * 0.65, r, 0);
  ctx.arc(0, 0, r, 0, Math.PI, false);
  ctx.bezierCurveTo(-r * 1.05, -r * 0.65, -r * 0.35, -r * 1.35, 0, -r * 2.1);
  ctx.closePath();
}

export const MapaAoVivoCanvas = forwardRef<MapaAoVivoApi, Props>(function MapaAoVivoCanvas(
  { brasil, cidades, reservaDireita = 0, className }, ref,
) {
  const caixaRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  // Estado da animação mora em refs: o laço roda fora do React.
  const proj = useRef<{ esc: number; ox: number; oy: number; passo: number }>({ esc: 1, ox: 0, oy: 0, passo: 6 });
  const fundo = useRef<HTMLCanvasElement | null>(null);
  const cidadesRef = useRef<CidadeDoDia[]>(cidades);
  const apareceu = useRef(new Map<string, number>());
  const meteoros = useRef<Meteoro[]>([]);
  const impactos = useRef<Impacto[]>([]);
  const particulas = useRef<Particula[]>([]);
  const rotulos = useRef<Rotulo[]>([]);
  const gotaImg = useRef<HTMLImageElement | null>(null);
  const ufsAtivasRef = useRef("");
  const tamanho = useRef({ w: 0, h: 0, dpr: 1 });

  const p = (lon: number, lat: number): Pt => {
    const { esc, ox, oy } = proj.current;
    return { x: ox + lon * K_PROJ * esc, y: oy - lat * esc };
  };

  // A gota oficial, se alguém pôs o arquivo.
  useEffect(() => {
    const img = new Image();
    img.onload = () => { gotaImg.current = img; };
    img.src = "/mapa/gota.png";
  }, []);

  /** O fundo: pontos e contornos, com os estados que já venderam hoje em verde. */
  const pintarFundo = () => {
    const { w, h, dpr } = tamanho.current;
    if (!w || !h) return;
    const c = fundo.current ?? document.createElement("canvas");
    fundo.current = c;
    c.width = Math.round(w * dpr); c.height = Math.round(h * dpr);
    const ctx = c.getContext("2d")!;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    const ativas = new Set(ufsAtivasRef.current.split(",").filter(Boolean));

    ctx.lineJoin = "round";
    ctx.lineWidth = 1;
    for (const uf of brasil.ufs) {
      ctx.strokeStyle = ativas.has(uf) ? "rgba(110,200,220,0.16)" : "rgba(125,160,230,0.09)";
      for (const anel of brasil.contornos[uf] ?? []) {
        ctx.beginPath();
        anel.forEach(([lon, lat], i) => { const q = p(lon, lat); i ? ctx.lineTo(q.x, q.y) : ctx.moveTo(q.x, q.y); });
        ctx.closePath();
        ctx.stroke();
      }
    }
    const r = Math.max(0.9, proj.current.passo * 0.26);
    for (const [lon, lat, i] of brasil.pontos) {
      const q = p(lon, lat);
      const ativa = ativas.has(brasil.ufs[i]);
      ctx.fillStyle = ativa ? "rgba(120,190,215,0.34)" : "rgba(110,140,200,0.24)";
      ctx.beginPath(); ctx.arc(q.x, q.y, r, 0, Math.PI * 2); ctx.fill();
    }
  };

  /** Enquadra o Brasil na caixa (menos o painel) e refaz o fundo. */
  const enquadrar = () => {
    const caixa = caixaRef.current, canvas = canvasRef.current;
    if (!caixa || !canvas) return;
    const w = caixa.clientWidth, h = caixa.clientHeight;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    tamanho.current = { w, h, dpr };
    canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
    canvas.style.width = `${w}px`; canvas.style.height = `${h}px`;

    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    for (const [lon, lat] of brasil.pontos) {
      const x = lon * K_PROJ, y = -lat;
      if (x < minX) minX = x; if (x > maxX) maxX = x;
      if (y < minY) minY = y; if (y > maxY) maxY = y;
    }
    const folga = Math.max(16, Math.min(w, h) * 0.05);
    const largura = Math.max(120, w - reservaDireita - folga * 2);
    const altura = Math.max(120, h - folga * 2);
    const esc = Math.min(largura / (maxX - minX), altura / (maxY - minY));
    const ox = folga + (largura - (maxX - minX) * esc) / 2 - minX * esc;
    const oy = folga + (altura - (maxY - minY) * esc) / 2 - minY * esc;
    // passo da grade em px (a grade de origem é de 0,33° de latitude)
    proj.current = { esc, ox, oy, passo: 0.33 * esc };
    pintarFundo();
  };

  useEffect(() => {
    enquadrar();
    const ro = new ResizeObserver(() => enquadrar());
    if (caixaRef.current) ro.observe(caixaRef.current);
    return () => ro.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [brasil, reservaDireita]);

  // Cidades novas: anotam a hora em que aparecem. Na PRIMEIRA carga (mapa
  // vazio) entram em cascata, uma depois da outra, em vez de todas de uma vez.
  useEffect(() => {
    cidadesRef.current = cidades;
    const agora = performance.now();
    const primeira = apareceu.current.size === 0 && cidades.length > 1;
    const passo = primeira ? Math.min(60, 2200 / cidades.length) : 0;
    [...cidades].sort((a, b) => a.ultima - b.ultima).forEach((c, i) => {
      if (!apareceu.current.has(c.chave)) apareceu.current.set(c.chave, agora + i * passo);
    });
    const vivas = new Set(cidades.map((c) => c.chave));
    for (const k of [...apareceu.current.keys()]) if (!vivas.has(k)) apareceu.current.delete(k);

    const ufs = [...new Set(cidades.map((c) => c.local.uf).filter(Boolean))].sort().join(",");
    if (ufs !== ufsAtivasRef.current) { ufsAtivasRef.current = ufs; pintarFundo(); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cidades]);

  useImperativeHandle(ref, () => ({
    cair(local, tipo, rotulo, aoBater, rotuloMs = DUR_ROTULO) {
      const para = p(local.lon, local.lat);
      const { w, h } = tamanho.current;
      const dist = Math.max(260, Math.min(w, h) * 0.75);
      // vem de cima (um pouco para a direita ou para a esquerda), nunca de trás do painel
      const ang = (-90 + (hash(rotulo.titulo + Date.now()) % 50) - 25) * (Math.PI / 180);
      const de = { x: para.x + Math.cos(ang) * dist, y: para.y + Math.sin(ang) * dist };
      const meio = { x: (de.x + para.x) / 2, y: (de.y + para.y) / 2 };
      const nx = -(para.y - de.y), ny = para.x - de.x, nl = Math.hypot(nx, ny) || 1;
      const ctrl = { x: meio.x + (nx / nl) * dist * 0.18, y: meio.y + (ny / nl) * dist * 0.18 };
      meteoros.current.push({ de, ctrl, para, t0: performance.now(), dur: DUR_QUEDA, tipo, rastro: [], rotulo, aoBater, local, rotuloMs });
    },
  }));

  // O laço de desenho.
  useEffect(() => {
    let vivo = true;
    let ultimo = performance.now();
    const quadro = (agora: number) => {
      if (!vivo) return;
      const dt = Math.min(64, agora - ultimo) / 1000;
      ultimo = agora;
      const canvas = canvasRef.current;
      const { w, h, dpr } = tamanho.current;
      if (canvas && w && h) {
        const ctx = canvas.getContext("2d")!;
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.clearRect(0, 0, w, h);
        if (fundo.current) ctx.drawImage(fundo.current, 0, 0, w, h);
        const esc = Math.max(0.7, Math.min(1.6, proj.current.passo / 7));

        // ── cidades do dia ─────────────────────────────────────────────
        ctx.globalCompositeOperation = "lighter";
        const recente = Date.now() - 60 * 60_000;
        for (const c of cidadesRef.current) {
          const t0 = apareceu.current.get(c.chave);
          if (t0 === undefined || agora < t0) continue;
          const q = p(c.local.lon, c.local.lat);
          const ent = Math.min(1, (agora - t0) / 600);
          const pop = ent < 1 ? 1 + Math.sin(ent * Math.PI) * 0.6 : 1;
          const forca = (c.ultima > recente ? 1 : 0.72) * (c.local.aproximado ? 0.6 : 1);
          const lv = Math.log2(1 + c.vendas);
          const fase = (hash(c.chave) % 2400) / 2400;
          const ciclo = ((agora / 2400) + fase) % 1;

          // brilho
          const R = (12 + 5 * lv) * esc * pop;
          const g = ctx.createRadialGradient(q.x, q.y, 0, q.x, q.y, R);
          g.addColorStop(0, rgba(c.tipo, 0.55 * forca * ent));
          g.addColorStop(1, rgba(c.tipo, 0));
          ctx.fillStyle = g;
          ctx.beginPath(); ctx.arc(q.x, q.y, R, 0, Math.PI * 2); ctx.fill();

          // anel que abre e some
          const nucleo = (2.2 + 0.9 * lv) * esc;
          ctx.strokeStyle = rgba(c.tipo, (1 - ciclo) * 0.75 * forca * ent);
          ctx.lineWidth = 1.6 * esc;
          ctx.beginPath(); ctx.arc(q.x, q.y, nucleo + ciclo * (20 + 4 * lv) * esc, 0, Math.PI * 2); ctx.stroke();

          // núcleo que respira
          const resp = 0.7 + 0.3 * Math.sin((ciclo + 0.25) * Math.PI * 2);
          ctx.fillStyle = `rgba(255,255,255,${0.85 * resp * forca * ent})`;
          ctx.beginPath(); ctx.arc(q.x, q.y, nucleo * 0.55 * pop, 0, Math.PI * 2); ctx.fill();
          ctx.fillStyle = rgba(c.tipo, resp * forca * ent);
          ctx.beginPath(); ctx.arc(q.x, q.y, nucleo * pop, 0, Math.PI * 2); ctx.fill();
        }

        // ── impactos (clarão + duas ondas) ─────────────────────────────
        impactos.current = impactos.current.filter((im) => agora - im.t0 < 1400);
        for (const im of impactos.current) {
          const t = (agora - im.t0) / 1000;
          if (t < 0.45) {
            const k = t / 0.45;
            const R = (6 + 30 * k) * esc;
            const g = ctx.createRadialGradient(im.p.x, im.p.y, 0, im.p.x, im.p.y, R);
            g.addColorStop(0, `rgba(255,255,255,${0.95 * (1 - k)})`);
            g.addColorStop(0.4, rgba(im.tipo, 0.7 * (1 - k)));
            g.addColorStop(1, rgba(im.tipo, 0));
            ctx.fillStyle = g;
            ctx.beginPath(); ctx.arc(im.p.x, im.p.y, R, 0, Math.PI * 2); ctx.fill();
          }
          for (const atraso of [0, 0.18]) {
            const k = (t - atraso) / 1.1;
            if (k <= 0 || k >= 1) continue;
            ctx.strokeStyle = rgba(im.tipo, 0.85 * (1 - k));
            ctx.lineWidth = (2.6 - 2 * k) * esc;
            ctx.beginPath(); ctx.arc(im.p.x, im.p.y, 4 + k * 72 * esc, 0, Math.PI * 2); ctx.stroke();
          }
        }

        // ── partículas (faíscas do rastro e respingos) ─────────────────
        particulas.current = particulas.current.filter((pt) => agora - pt.t0 < pt.vida);
        for (const pt of particulas.current) {
          pt.x += pt.vx * dt; pt.y += pt.vy * dt;
          pt.vx *= 0.96; pt.vy = pt.vy * 0.96 + 120 * dt;
          const a = 1 - (agora - pt.t0) / pt.vida;
          ctx.fillStyle = rgba(pt.tipo, a);
          ctx.beginPath(); ctx.arc(pt.x, pt.y, pt.r * esc * (0.4 + 0.6 * a), 0, Math.PI * 2); ctx.fill();
        }

        // ── meteoros ───────────────────────────────────────────────────
        const caindo: Meteoro[] = [];
        for (const m of meteoros.current) {
          const k = Math.min(1, (agora - m.t0) / m.dur);
          const e = easeIn(k);
          const u = 1 - e;
          const pos = {
            x: u * u * m.de.x + 2 * u * e * m.ctrl.x + e * e * m.para.x,
            y: u * u * m.de.y + 2 * u * e * m.ctrl.y + e * e * m.para.y,
          };
          m.rastro.push(pos);
          if (m.rastro.length > 22) m.rastro.shift();

          // rastro
          for (let i = 1; i < m.rastro.length; i++) {
            const a = i / m.rastro.length;
            ctx.strokeStyle = rgba(m.tipo, 0.55 * a);
            ctx.lineWidth = (1 + 7 * a) * esc;
            ctx.lineCap = "round";
            ctx.beginPath();
            ctx.moveTo(m.rastro[i - 1].x, m.rastro[i - 1].y);
            ctx.lineTo(m.rastro[i].x, m.rastro[i].y);
            ctx.stroke();
          }
          // faíscas soltas pelo caminho
          for (let i = 0; i < 2; i++) {
            particulas.current.push({
              x: pos.x, y: pos.y, vx: (Math.random() - 0.5) * 60, vy: (Math.random() - 0.5) * 60,
              t0: agora, vida: 350 + Math.random() * 300, tipo: m.tipo, r: 1 + Math.random() * 1.6,
            });
          }

          // a gota, com a ponta para trás (de onde veio)
          const ant = m.rastro.length > 2 ? m.rastro[m.rastro.length - 3] : m.de;
          const ang = Math.atan2(pos.y - ant.y, pos.x - ant.x);
          ctx.save();
          ctx.translate(pos.x, pos.y);
          // a ponta (para cima, −π/2) vai para ang + π: girar ang − π/2
          ctx.rotate(ang - Math.PI / 2);
          const halo = ctx.createRadialGradient(0, 0, 0, 0, 0, 36 * esc);
          halo.addColorStop(0, rgba(m.tipo, 0.38));
          halo.addColorStop(1, rgba(m.tipo, 0));
          ctx.fillStyle = halo;
          ctx.beginPath(); ctx.arc(0, 0, 36 * esc, 0, Math.PI * 2); ctx.fill();
          ctx.globalCompositeOperation = "source-over";
          const r = 10 * esc;
          if (gotaImg.current) {
            const im = gotaImg.current;
            const alt = r * 3.2, larg = alt * (im.width / im.height);
            ctx.drawImage(im, -larg / 2, -alt * 0.66, larg, alt);
          } else {
            desenharGota(ctx, r);
            const gg = ctx.createLinearGradient(-r, -r * 2, r, r);
            gg.addColorStop(0, "#bbf7d0");
            gg.addColorStop(0.45, "#4ade80");
            gg.addColorStop(1, "#15803d");
            ctx.fillStyle = gg;
            ctx.shadowColor = rgba(m.tipo, 0.9);
            ctx.shadowBlur = 18 * esc;
            ctx.fill();
            ctx.shadowBlur = 0;
            ctx.fillStyle = "rgba(255,255,255,0.75)";
            ctx.beginPath(); ctx.ellipse(-r * 0.35, -r * 0.25, r * 0.22, r * 0.38, -0.4, 0, Math.PI * 2); ctx.fill();
          }
          ctx.restore();
          ctx.globalCompositeOperation = "lighter";

          if (k >= 1) {
            impactos.current.push({ p: m.para, t0: agora, tipo: m.tipo });
            for (let i = 0; i < 18; i++) {
              const a = (i / 18) * Math.PI * 2 + Math.random() * 0.3;
              const v = 70 + Math.random() * 110;
              particulas.current.push({
                x: m.para.x, y: m.para.y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 40,
                t0: agora, vida: 600 + Math.random() * 400, tipo: m.tipo, r: 1.4 + Math.random() * 1.8,
              });
            }
            rotulos.current.push({ local: m.local, t0: agora, titulo: m.rotulo.titulo, sub: m.rotulo.sub, tipo: m.tipo, dur: m.rotuloMs });
            // no máximo 4 rótulos ao mesmo tempo: sai o mais antigo
            if (rotulos.current.length > 4) rotulos.current = rotulos.current.slice(-4);
            m.aoBater?.();
          } else {
            caindo.push(m);
          }
        }
        meteoros.current = caindo;
        ctx.globalCompositeOperation = "source-over";

        // ── rótulos das que acabaram de cair ───────────────────────────
        rotulos.current = rotulos.current.filter((r) => agora - r.t0 < r.dur);
        rotulos.current.forEach((r, i) => {
          const q = p(r.local.lon, r.local.lat);
          const vida = (agora - r.t0) / r.dur;
          const a = Math.min(1, (agora - r.t0) / 250) * (vida > 0.85 ? (1 - vida) / 0.15 : 1);
          ctx.font = "600 13px Inter, system-ui, sans-serif";
          const l1 = ctx.measureText(r.titulo).width;
          ctx.font = "500 11px Inter, system-ui, sans-serif";
          const l2 = ctx.measureText(r.sub).width;
          const largura = Math.max(l1, l2) + 22, altura = 40;
          let x = q.x + 16, y = q.y - altura - 10 - (rotulos.current.length - 1 - i) * 6;
          if (x + largura > w - 8 - reservaDireita) x = q.x - 16 - largura;
          if (y < 8) y = q.y + 14;
          ctx.globalAlpha = a;
          ctx.fillStyle = "rgba(8,15,30,0.86)";
          ctx.strokeStyle = rgba(r.tipo, 0.7);
          ctx.lineWidth = 1;
          ctx.beginPath(); ctx.roundRect(x, y, largura, altura, 8); ctx.fill(); ctx.stroke();
          ctx.fillStyle = rgba(r.tipo, 1);
          ctx.beginPath(); ctx.arc(x + 10, y + 14, 3, 0, Math.PI * 2); ctx.fill();
          ctx.fillStyle = "#f8fafc";
          ctx.font = "600 13px Inter, system-ui, sans-serif";
          ctx.fillText(r.titulo, x + 18, y + 18);
          ctx.fillStyle = "rgba(203,213,225,0.9)";
          ctx.font = "500 11px Inter, system-ui, sans-serif";
          ctx.fillText(r.sub, x + 10, y + 33);
          ctx.globalAlpha = 1;
        });
      }
      requestAnimationFrame(quadro);
    };
    requestAnimationFrame(quadro);
    return () => { vivo = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reservaDireita]);

  return (
    <div ref={caixaRef} className={className}>
      <canvas ref={canvasRef} className="block" aria-label="Mapa do Brasil com as vendas do dia" />
    </div>
  );
});
