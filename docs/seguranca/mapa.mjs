// Mapa de uso do banco por app: segue os imports a partir do main.tsx
// (código não alcançável não conta) e lista .from / .rpc / storage.
import fs from "node:fs";
import path from "node:path";

const G = "/home/user/carbohub-gestao";
const pk = (p) => path.join(G, "packages", p, "src");
const ALIAS_G = { "@carbo/chat": pk("chat"), "@carbo/demandas": pk("demandas"), "@carbo/shell": pk("shell"), "@carbo/call": pk("call"), "@carbo/posvenda": pk("posvenda") };

const apps = [];
for (const a of ["admin", "atendimento", "crm", "financas", "mkt", "ops", "prevendas", "ti"])
  apps.push({ app: a, root: `${G}/apps/${a}/src`, alias: ALIAS_G });
apps.push({ app: "raiz", root: `${G}/src`, alias: ALIAS_G });
apps.push({ app: "controle_repo", root: "/home/user/carbohub-controle/src", alias: {} });
apps.push({ app: "lojas", root: "/home/user/carbohub-produtos/src", alias: {} });
apps.push({ app: "md", root: "/home/user/carbohub-produtos/apps/micro/src", alias: {} });
apps.push({ app: "academy", root: "/home/user/carbohub-produtos/apps/academy/src", alias: {} });
apps.push({ app: "licenciados", root: "/home/user/carbohub-licenciados/src", alias: {} });
apps.push({ app: "hub", root: "/home/user/carbohub-landing/src", alias: {} });

const EXT = ["", ".ts", ".tsx", ".js", ".jsx", "/index.ts", "/index.tsx", "/index.js"];
function resolve(spec, fromFile, a) {
  let base = null;
  if (spec.startsWith(".")) base = path.resolve(path.dirname(fromFile), spec);
  else if (spec === "@" || spec.startsWith("@/")) base = path.join(a.root, spec.slice(2));
  else {
    for (const [k, v] of Object.entries(a.alias)) {
      if (spec === k) base = v;
      else if (spec.startsWith(k + "/")) base = path.join(v, spec.slice(k.length + 1));
    }
  }
  if (!base) return null;
  for (const e of EXT) {
    const p = base + e;
    if (fs.existsSync(p) && fs.statSync(p).isFile()) return p;
  }
  return null;
}

const IMP = /(?:import|export)\s[^'"]*?from\s*['"]([^'"]+)['"]|import\(\s*['"]([^'"]+)['"]\s*\)|import\s*['"]([^'"]+)['"]/g;

function scan(a) {
  const entry = resolve("./main", path.join(a.root, "x.ts"), a);
  const seen = new Set();
  const stack = [entry];
  while (stack.length) {
    const f = stack.pop();
    if (!f || seen.has(f)) continue;
    seen.add(f);
    if (!/\.(t|j)sx?$/.test(f)) continue;
    const src = fs.readFileSync(f, "utf8");
    for (const m of src.matchAll(IMP)) {
      const r = resolve(m[1] || m[2] || m[3], f, a);
      if (r) stack.push(r);
    }
  }
  const tables = {}, rpcs = {}, buckets = {}, dyn = [];
  for (const f of seen) {
    if (!/\.(t|j)sx?$/.test(f)) continue;
    const src = fs.readFileSync(f, "utf8");
    const rel = f.replace("/home/user/", "");
    // storage
    for (const m of src.matchAll(/storage\s*\.from\(\s*(["'`])([^"'`]+)\1/g)) (buckets[m[2]] ??= new Set()).add(rel);
    // rpc
    for (const m of src.matchAll(/\.rpc\(\s*(["'`])(\w+)\1/g)) (rpcs[m[2]] ??= new Set()).add(rel);
    for (const m of src.matchAll(/\.rpc\(\s*([A-Za-z_][\w.]*)\s*[,)]/g)) dyn.push(`${rel}: rpc(${m[1]})`);
    // tables
    for (const m of src.matchAll(/(?<!storage\s*)\.from\(\s*(["'`])([\w]+)\1\s*\)/g)) {
      const before = src.slice(Math.max(0, m.index - 80), m.index);
      if (/storage\s*$/.test(before)) continue;
      const sch = before.match(/\.schema\(\s*["'`](\w+)["'`]\s*\)\s*$/);
      const name = (sch ? sch[1] : "public") + "." + m[2];
      const after = src.slice(m.index + m[0].length, m.index + m[0].length + 700);
      const cut = after.search(/\.from\(/);
      const chain = cut >= 0 ? after.slice(0, cut) : after;
      const w = /\.(insert|upsert|update|delete)\(/.exec(chain);
      const t = (tables[name] ??= { read: new Set(), write: new Set() });
      (w ? t.write : t.read).add(rel);
    }
    for (const m of src.matchAll(/\.from\(\s*([A-Za-z_][\w.]*)\s*\)/g)) {
      const before = src.slice(Math.max(0, m.index - 20), m.index);
      if (/storage\s*$/.test(before)) continue;
      dyn.push(`${rel}: from(${m[1]})`);
    }
  }
  return { files: seen.size, tables, rpcs, buckets, dyn };
}

const out = {};
for (const a of apps) {
  const r = scan(a);
  out[a.app] = {
    files: r.files,
    tables: Object.fromEntries(Object.entries(r.tables).map(([k, v]) => [k, { read: v.read.size > 0, write: v.write.size > 0, files: [...new Set([...v.read, ...v.write])].slice(0, 4) }])),
    rpcs: Object.fromEntries(Object.entries(r.rpcs).map(([k, v]) => [k, [...v].slice(0, 3)])),
    buckets: Object.fromEntries(Object.entries(r.buckets).map(([k, v]) => [k, [...v].slice(0, 3)])),
    dyn: [...new Set(r.dyn)],
  };
  console.error(a.app, r.files, "arquivos", Object.keys(r.tables).length, "tabelas", Object.keys(r.rpcs).length, "rpcs");
}
fs.writeFileSync(path.join(path.dirname(new URL(import.meta.url).pathname), "mapa.json"), JSON.stringify(out, null, 1));

// ── literais: todo identificador entre aspas no código ALCANÇÁVEL ──
const lit = {};
for (const a of apps) {
  const entry = resolve("./main", path.join(a.root, "x.ts"), a);
  const seen = new Set(); const stack = [entry];
  while (stack.length) {
    const f = stack.pop(); if (!f || seen.has(f)) continue; seen.add(f);
    if (!/\.(t|j)sx?$/.test(f)) continue;
    const src = fs.readFileSync(f, "utf8");
    for (const m of src.matchAll(IMP)) { const r = resolve(m[1] || m[2] || m[3], f, a); if (r) stack.push(r); }
  }
  const s = new Set();
  for (const f of seen) {
    if (!/\.(t|j)sx?$/.test(f)) continue;
    const src = fs.readFileSync(f, "utf8");
    // toda palavra de TODO texto entre aspas (pega também "*, carboze_orders(id)" de um select)
    for (const m of src.matchAll(/"((?:[^"\\\n]|\\.)*)"|'((?:[^'\\\n]|\\.)*)'|`((?:[^`\\]|\\.)*)`/g)) {
      const txt = (m[1] ?? m[2] ?? m[3] ?? "").toLowerCase();
      for (const w of txt.matchAll(/[a-z_][a-z0-9_]{2,62}/g)) s.add(w[0]);
    }
    // template literal com prefixo: `bling${x}_nfe` não é pego — vai para revisão
  }
  lit[a.app] = [...s].sort();
}
{
  const s = new Set();
  const dirs = ["/home/user/carbohub-gestao/supabase/functions", "/home/user/carbohub-licenciados/supabase/functions", "/home/user/carbohub-produtos/supabase/functions"];
  const walk = (d) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) { if (e.name !== "node_modules") walk(p); } else if (/\.(t|j)s$/.test(e.name)) {
    const src = fs.readFileSync(p, "utf8");
    for (const m of src.matchAll(/"((?:[^"\\\n]|\\.)*)"|'((?:[^'\\\n]|\\.)*)'|`((?:[^`\\]|\\.)*)`/g)) {
      const txt = (m[1] ?? m[2] ?? m[3] ?? "").toLowerCase();
      for (const w of txt.matchAll(/[a-z_][a-z0-9_]{2,62}/g)) s.add(w[0]);
    } } } };
  for (const d of dirs) if (fs.existsSync(d)) walk(d);
  lit.edge = [...s].sort();
}
fs.writeFileSync(path.join(path.dirname(new URL(import.meta.url).pathname), "literais.json"), JSON.stringify(lit));
for (const [k, v] of Object.entries(lit)) console.error("literais", k, v.length);
