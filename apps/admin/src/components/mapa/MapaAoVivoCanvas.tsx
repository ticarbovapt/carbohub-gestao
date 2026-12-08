import { forwardRef, useEffect, useImperativeHandle, useRef } from "react";
import { AMARELO, K_PROJ, VERDE, rgbaDe, type Anel, type CidadeDoDia, type Local, type Malha } from "@/lib/mapaAoVivo";

// ─────────────────────────────────────────────────────────────────────────────
// O desenho do Mapa ao vivo, num <canvas> só.
//
//   fundo     o Brasil (país, UFs e os 5.570 municípios da malha do IBGE), com
//             os municípios que JÁ venderam pintados de VERDE — pintado UMA vez
//             num canvas de apoio, refeito só ao redimensionar ou quando a lista
//             de conquistados muda
//   hoje      cada cidade com venda HOJE pisca em AMARELO até o fim do dia (o
//             município acende e apaga, com brilho e um anel que abre); a fase é
//             por cidade, senão o Brasil inteiro piscaria em uníssono
//   gota      a venda nova cai como meteoro (curva, rastro e faíscas), bate,
//             espirra e abre duas ondas; o rótulo fica alguns segundos ao lado
//
// ⚠️ A gota oficial do CarboZé entra trocando um arquivo: se existir
// `public/mapa/gota.png` (gota em pé, ponta para CIMA, fundo transparente), ela
// é desenhada no lugar da gota vetorial. Sem o arquivo, vale a vetorial.
// ─────────────────────────────────────────────────────────────────────────────

export interface MapaAoVivoApi {
  /** A gota cai em `local`; `aoBater` roda no impacto (é quando a cidade acende). */
  cair(local: Local, rotulo: { titulo: string; sub: string }, aoBater?: () => void, rotuloMs?: number): void;
}

interface Props {
  malha: Malha;
  /** Códigos IBGE dos municípios que já venderam (verde). */
  conquistadas: Set<string>;
  /** As cidades com venda hoje (amarelo piscando). */
  hoje: CidadeDoDia[];
  /** Largura (px) à direita reservada ao painel, para o Brasil não ficar por baixo dele. */
  reservaDireita?: number;
  className?: string;
}

interface Pt { x: number; y: number }
interface Meteoro {
  de: Pt; ctrl: Pt; para: Pt; t0: number; dur: number;
  rastro: Pt[]; rotulo: { titulo: string; sub: string }; aoBater?: () => void; local: Local; rotuloMs: number;
}
interface Impacto { p: Pt; t0: number }
interface Particula { x: number; y: number; vx: number; vy: number; t0: number; vida: number; cor: [number, number, number]; r: number }
interface Rotulo { local: Local; t0: number; titulo: string; sub: string; dur: number }

const DUR_QUEDA = 1500;
const DUR_ROTULO = 6000;
const GOTA: [number, number, number] = [74, 222, 128];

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
  { malha, conquistadas, hoje, reservaDireita = 0, className }, ref,
) {
  const caixaRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  // Estado da animação mora em refs: o laço roda fora do React.
  const proj = useRef({ esc: 1, ox: 0, oy: 0 });
  const fundo = useRef<HTMLCanvasElement | null>(null);
  const caminhos = useRef(new Map<string, Path2D>());
  const hojeRef = useRef<CidadeDoDia[]>(hoje);
  const conqRef = useRef<Set<string>>(conquistadas);
  const apareceu = useRef(new Map<string, number>());
  const meteoros = useRef<Meteoro[]>([]);
  const impactos = useRef<Impacto[]>([]);
  const particulas = useRef<Particula[]>([]);
  const rotulos = useRef<Rotulo[]>([]);
  const gotaImg = useRef<HTMLImageElement | null>(null);
  const tamanho = useRef({ w: 0, h: 0, dpr: 1 });

  const p = (lon: number, lat: number): Pt => {
    const { esc, ox, oy } = proj.current;
    return { x: ox + lon * K_PROJ * esc, y: oy - lat * esc };
  };
  const caminho = (aneis: Anel[]) => {
    const c = new Path2D();
    for (const a of aneis) {
      for (let i = 0; i < a.length; i += 2) {
        const q = p(a[i], a[i + 1]);
        if (i) c.lineTo(q.x, q.y); else c.moveTo(q.x, q.y);
      }
      c.closePath();
    }
    return c;
  };

  // A gota oficial, se alguém pôs o arquivo.
  useEffect(() => {
    const img = new Image();
    img.onload = () => { gotaImg.current = img; };
    img.src = "/mapa/gota.png";
  }, []);

  /** O fundo: o país, os municípios (verdes os que já venderam), as UFs. */
  const pintarFundo = () => {
    const { w, h, dpr } = tamanho.current;
    if (!w || !h) return;
    const c = fundo.current ?? document.createElement("canvas");
    fundo.current = c;
    c.width = Math.round(w * dpr); c.height = Math.round(h * dpr);
    const ctx = c.getContext("2d")!;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    ctx.lineJoin = "round";

    // o país, com um halo azul em volta
    const pais = caminho(malha.pais);
    ctx.save();
    ctx.shadowColor = "rgba(56,189,248,0.45)";
    ctx.shadowBlur = 36;
    const g = ctx.createLinearGradient(0, 0, w, h);
    g.addColorStop(0, "#12223f");
    g.addColorStop(1, "#0b162c");
    ctx.fillStyle = g;
    ctx.fill(pais);
    ctx.restore();

    // municípios: os que já venderam em verde; o contorno de todos, bem fraco
    ctx.fillStyle = rgbaDe(VERDE, 0.78);
    ctx.strokeStyle = rgbaDe(VERDE, 0.78);
    ctx.lineWidth = 0.6;
    for (const cod of conqRef.current) {
      const cm = caminhos.current.get(cod);
      if (cm) { ctx.fill(cm); ctx.stroke(cm); }
    }
    ctx.strokeStyle = "rgba(160,190,240,0.09)";
    ctx.lineWidth = 0.5;
    caminhos.current.forEach((cm) => ctx.stroke(cm));

    // UFs e o contorno do país
    ctx.strokeStyle = "rgba(160,200,255,0.42)";
    ctx.lineWidth = 1;
    for (const aneis of Object.values(malha.ufs)) ctx.stroke(caminho(aneis));
    ctx.strokeStyle = "rgba(125,211,252,0.8)";
    ctx.lineWidth = 1.6;
    ctx.stroke(pais);
  };

  /** Enquadra o Brasil na caixa (menos o painel) e refaz os caminhos e o fundo. */
  const enquadrar = () => {
    const caixa = caixaRef.current, canvas = canvasRef.current;
    if (!caixa || !canvas) return;
    const w = caixa.clientWidth, h = caixa.clientHeight;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    tamanho.current = { w, h, dpr };
    canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
    canvas.style.width = `${w}px`; canvas.style.height = `${h}px`;

    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    for (const a of malha.pais) {
      for (let i = 0; i < a.length; i += 2) {
        const x = a[i] * K_PROJ, y = -a[i + 1];
        if (x < minX) minX = x; if (x > maxX) maxX = x;
        if (y < minY) minY = y; if (y > maxY) maxY = y;
      }
    }
    const folga = Math.max(20, Math.min(w, h) * 0.05);
    const largura = Math.max(120, w - reservaDireita - folga * 2);
    const altura = Math.max(120, h - folga * 2);
    const esc = Math.min(largura / (maxX - minX), altura / (maxY - minY));
    const ox = folga + (largura - (maxX - minX) * esc) / 2 - minX * esc;
    const oy = folga + (altura - (maxY - minY) * esc) / 2 - minY * esc;
    proj.current = { esc, ox, oy };

    const novos = new Map<string, Path2D>();
    malha.mun.forEach((aneis, cod) => novos.set(cod, caminho(aneis)));
    caminhos.current = novos;
    pintarFundo();
  };

  useEffect(() => {
    enquadrar();
    const ro = new ResizeObserver(() => enquadrar());
    if (caixaRef.current) ro.observe(caixaRef.current);
    return () => ro.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [malha, reservaDireita]);

  // Conquistados mudaram: repinta o fundo (só se mudou de verdade).
  useEffect(() => {
    const antes = conqRef.current;
    conqRef.current = conquistadas;
    if (antes.size !== conquistadas.size || [...conquistadas].some((c) => !antes.has(c))) pintarFundo();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [conquistadas]);

  // Cidades de hoje: anotam a hora em que aparecem. Na PRIMEIRA carga (mapa
  // vazio) entram em cascata, uma depois da outra, em vez de todas de uma vez.
  useEffect(() => {
    hojeRef.current = hoje;
    const agora = performance.now();
    const primeira = apareceu.current.size === 0 && hoje.length > 1;
    const passo = primeira ? Math.min(60, 2200 / hoje.length) : 0;
    [...hoje].sort((a, b) => a.ultima - b.ultima).forEach((c, i) => {
      if (!apareceu.current.has(c.chave)) apareceu.current.set(c.chave, agora + i * passo);
    });
    const vivas = new Set(hoje.map((c) => c.chave));
    for (const k of [...apareceu.current.keys()]) if (!vivas.has(k)) apareceu.current.delete(k);
  }, [hoje]);

  useImperativeHandle(ref, () => ({
    cair(local, rotulo, aoBater, rotuloMs = DUR_ROTULO) {
      const para = p(local.lon, local.lat);
      const { w, h } = tamanho.current;
      const dist = Math.max(260, Math.min(w, h) * 0.75);
      // vem de cima (um pouco para a direita ou para a esquerda), nunca de trás do painel
      const ang = (-90 + (hash(rotulo.titulo + Date.now()) % 50) - 25) * (Math.PI / 180);
      const de = { x: para.x + Math.cos(ang) * dist, y: para.y + Math.sin(ang) * dist };
      const meio = { x: (de.x + para.x) / 2, y: (de.y + para.y) / 2 };
      const nx = -(para.y - de.y), ny = para.x - de.x, nl = Math.hypot(nx, ny) || 1;
      const ctrl = { x: meio.x + (nx / nl) * dist * 0.18, y: meio.y + (ny / nl) * dist * 0.18 };
      meteoros.current.push({ de, ctrl, para, t0: performance.now(), dur: DUR_QUEDA, rastro: [], rotulo, aoBater, local, rotuloMs });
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
        const esc = Math.max(0.7, Math.min(1.6, proj.current.esc / 22));
        const recente = Date.now() - 60 * 60_000;

        // ── vendas de hoje: o município acende em amarelo e pisca ──────
        const estado = (c: CidadeDoDia) => {
          const t0 = apareceu.current.get(c.chave);
          if (t0 === undefined || agora < t0) return null;
          const ent = Math.min(1, (agora - t0) / 600);
          const fase = (hash(c.chave) % 1800) / 1800;
          const ciclo = ((agora / 1800) + fase) % 1;
          return {
            ent, ciclo,
            pisca: 0.5 + 0.5 * Math.sin(ciclo * Math.PI * 2),
            forca: (c.ultima > recente ? 1 : 0.8) * (c.local.aproximado ? 0.6 : 1),
          };
        };
        for (const c of hojeRef.current) {
          const s = estado(c);
          const cm = s && c.local.codigo ? caminhos.current.get(c.local.codigo) : undefined;
          if (!s || !cm) continue;
          ctx.fillStyle = rgbaDe(AMARELO, (0.35 + 0.55 * s.pisca) * s.forca * s.ent);
          ctx.fill(cm);
        }
        ctx.globalCompositeOperation = "lighter";
        for (const c of hojeRef.current) {
          const s = estado(c);
          if (!s) continue;
          const q = p(c.local.lon, c.local.lat);
          const pop = s.ent < 1 ? 1 + Math.sin(s.ent * Math.PI) * 0.6 : 1;
          const lv = Math.log2(1 + c.vendas);

          const R = (10 + 5 * lv) * esc * pop * (0.85 + 0.3 * s.pisca);
          const g = ctx.createRadialGradient(q.x, q.y, 0, q.x, q.y, R);
          g.addColorStop(0, rgbaDe(AMARELO, 0.75 * s.forca * s.ent));
          g.addColorStop(1, rgbaDe(AMARELO, 0));
          ctx.fillStyle = g;
          ctx.beginPath(); ctx.arc(q.x, q.y, R, 0, Math.PI * 2); ctx.fill();

          const nucleo = (2 + 0.8 * lv) * esc;
          ctx.strokeStyle = rgbaDe(AMARELO, (1 - s.ciclo) * 0.8 * s.forca * s.ent);
          ctx.lineWidth = 1.5 * esc;
          ctx.beginPath(); ctx.arc(q.x, q.y, nucleo + s.ciclo * (16 + 4 * lv) * esc, 0, Math.PI * 2); ctx.stroke();

          ctx.fillStyle = `rgba(255,250,220,${(0.55 + 0.45 * s.pisca) * s.forca * s.ent})`;
          ctx.beginPath(); ctx.arc(q.x, q.y, nucleo * pop, 0, Math.PI * 2); ctx.fill();
        }

        // ── impactos (clarão + duas ondas) ─────────────────────────────
        impactos.current = impactos.current.filter((im) => agora - im.t0 < 1400);
        for (const im of impactos.current) {
          const t = (agora - im.t0) / 1000;
          if (t < 0.45) {
            const k = t / 0.45;
            const R = (6 + 32 * k) * esc;
            const g = ctx.createRadialGradient(im.p.x, im.p.y, 0, im.p.x, im.p.y, R);
            g.addColorStop(0, `rgba(255,255,255,${0.95 * (1 - k)})`);
            g.addColorStop(0.4, rgbaDe(AMARELO, 0.75 * (1 - k)));
            g.addColorStop(1, rgbaDe(AMARELO, 0));
            ctx.fillStyle = g;
            ctx.beginPath(); ctx.arc(im.p.x, im.p.y, R, 0, Math.PI * 2); ctx.fill();
          }
          for (const atraso of [0, 0.18]) {
            const k = (t - atraso) / 1.1;
            if (k <= 0 || k >= 1) continue;
            ctx.strokeStyle = rgbaDe(AMARELO, 0.85 * (1 - k));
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
          ctx.fillStyle = rgbaDe(pt.cor, a);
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

          for (let i = 1; i < m.rastro.length; i++) {
            const a = i / m.rastro.length;
            ctx.strokeStyle = rgbaDe(GOTA, 0.55 * a);
            ctx.lineWidth = (1 + 7 * a) * esc;
            ctx.lineCap = "round";
            ctx.beginPath();
            ctx.moveTo(m.rastro[i - 1].x, m.rastro[i - 1].y);
            ctx.lineTo(m.rastro[i].x, m.rastro[i].y);
            ctx.stroke();
          }
          for (let i = 0; i < 2; i++) {
            particulas.current.push({
              x: pos.x, y: pos.y, vx: (Math.random() - 0.5) * 60, vy: (Math.random() - 0.5) * 60,
              t0: agora, vida: 350 + Math.random() * 300, cor: GOTA, r: 1 + Math.random() * 1.6,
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
          halo.addColorStop(0, rgbaDe(GOTA, 0.38));
          halo.addColorStop(1, rgbaDe(GOTA, 0));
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
            ctx.shadowColor = rgbaDe(GOTA, 0.9);
            ctx.shadowBlur = 18 * esc;
            ctx.fill();
            ctx.shadowBlur = 0;
            ctx.fillStyle = "rgba(255,255,255,0.75)";
            ctx.beginPath(); ctx.ellipse(-r * 0.35, -r * 0.25, r * 0.22, r * 0.38, -0.4, 0, Math.PI * 2); ctx.fill();
          }
          ctx.restore();
          ctx.globalCompositeOperation = "lighter";

          if (k >= 1) {
            impactos.current.push({ p: m.para, t0: agora });
            for (let i = 0; i < 18; i++) {
              const a = (i / 18) * Math.PI * 2 + Math.random() * 0.3;
              const v = 70 + Math.random() * 110;
              particulas.current.push({
                x: m.para.x, y: m.para.y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 40,
                t0: agora, vida: 600 + Math.random() * 400, cor: i % 2 ? AMARELO : GOTA, r: 1.4 + Math.random() * 1.8,
              });
            }
            rotulos.current.push({ local: m.local, t0: agora, titulo: m.rotulo.titulo, sub: m.rotulo.sub, dur: m.rotuloMs });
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
          ctx.fillStyle = "rgba(8,15,30,0.88)";
          ctx.strokeStyle = rgbaDe(AMARELO, 0.75);
          ctx.lineWidth = 1;
          ctx.beginPath(); ctx.roundRect(x, y, largura, altura, 8); ctx.fill(); ctx.stroke();
          ctx.fillStyle = rgbaDe(AMARELO, 1);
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
