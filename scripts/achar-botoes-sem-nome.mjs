// Lista botões só de ícone sem nome (aria-label/title/data-dica). Rodar em apps/: node ../scripts/achar-botoes-sem-nome.mjs [app…]
// Tem falsos positivos (texto vindo de variável): confira cada linha.
import fs from "fs"; import path from "path";
const apps=process.argv.slice(2).length?process.argv.slice(2):["crm","ops","ti","financas","mkt","admin","atendimento","prevendas"];
function walk(d,o=[]){for(const f of fs.readdirSync(d)){const p=path.join(d,f);const s=fs.statSync(p);if(s.isDirectory()){if(!/components\/ui$/.test(p))walk(p,o)}else if(p.endsWith(".tsx"))o.push(p)}return o}
// read a JSX opening tag starting at i ('<'), honoring {} nesting and strings; returns end index (after '>') and selfClosing
function tagEnd(t,i){let d=0,q=null;for(let j=i+1;j<t.length;j++){const c=t[j];if(q){if(c===q&&t[j-1]!=="\\")q=null;continue}
 if(c==='"'||c==="'"||c==="`"){if(d>0||c!=="`")q=c;continue}if(c==="{")d++;else if(c==="}")d--;else if(c===">"&&d===0)return{end:j+1,self:t[j-1]==="/"}}return null}
// find matching close for name from pos, counting nested same-name tags
function closeOf(t,name,pos){let depth=1;const re=new RegExp(`<(/?)${name}\\b`,"g");re.lastIndex=pos;let m;while((m=re.exec(t))){if(m[1]){depth--;if(!depth)return m.index}else{const e=tagEnd(t,m.index);if(e&&!e.self)depth++;if(e)re.lastIndex=e.end}}return -1}
// visible text of children: strip tags (honoring {}) and JS expressions; keep string literals inside {} as text
function visible(s){let out="";let i=0;while(i<s.length){const c=s[i];if(c==="<"){const e=tagEnd(s,i);if(!e){i++;continue}i=e.end;continue}
 if(c==="{"){let d=1,j=i+1;for(;j<s.length&&d;j++){if(s[j]==="{")d++;else if(s[j]==="}")d--}const expr=s.slice(i+1,j-1);const strs=expr.match(/["'`][^"'`<>]*[A-Za-zÀ-ú]{2,}[^"'`<>]*["'`]/g);if(strs)out+=strs.join(" ");i=j;continue}out+=c;i++}return out.replace(/\s+/g," ").trim()}
for(const a of apps)for(const f of walk(`${a}/src`)){const t=fs.readFileSync(f,"utf8");const re=/<(Button|CarboButton|button)\b/g;let m;
 while((m=re.exec(t))){const e=tagEnd(t,m.index);if(!e||e.self)continue;const attrs=t.slice(m.index,e.end);if(/\b(title|aria-label|data-dica)=/.test(attrs))continue;
  const c=closeOf(t,m[1],e.end);if(c<0)continue;const inner=t.slice(e.end,c);if(visible(inner))continue;if(!/<[A-Z]/.test(inner))continue;
  console.log(f+":"+t.slice(0,m.index).split("\n").length)}}
