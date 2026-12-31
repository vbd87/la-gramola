import { DurableObject } from 'cloudflare:workers';

const JUEGO = 'https://vbd87.github.io';
const hoy = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid' }).format(new Date());
const corto = (x) => String(x || '').slice(0, 80);

/* Lo único que se guarda: día, ciudad, región, país y cuántas partidas */
export class Cuenta extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    ctx.storage.sql.exec('CREATE TABLE IF NOT EXISTS partidas (dia TEXT, ciudad TEXT, region TEXT, pais TEXT, n INTEGER, PRIMARY KEY (dia, ciudad, region, pais)) WITHOUT ROWID');
    ctx.storage.sql.exec('CREATE TABLE IF NOT EXISTS lectura (llave TEXT)');
  }
  sumar(dia, ciudad, region, pais) {
    this.ctx.storage.sql.exec('INSERT INTO partidas VALUES (?, ?, ?, ?, 1) ON CONFLICT DO UPDATE SET n = n + 1', dia, ciudad, region, pais);
  }
  /* llave al azar para el enlace que solo enseña los recuentos; no da acceso a nada más */
  llave() {
    const sql = this.ctx.storage.sql;
    if (!sql.exec('SELECT llave FROM lectura').toArray().length) sql.exec('INSERT INTO lectura VALUES (?)', [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, '0')).join(''));
    return sql.exec('SELECT llave FROM lectura').toArray()[0].llave;
  }
  ver() {
    const q = (s) => this.ctx.storage.sql.exec(s).toArray();
    return {
      total: q('SELECT COALESCE(SUM(n), 0) n FROM partidas')[0].n,
      ciudades: q('SELECT ciudad, region, pais, SUM(n) n, MAX(dia) dia FROM partidas GROUP BY ciudad, region, pais ORDER BY n DESC, ciudad LIMIT 300'),
      dias: q('SELECT dia, ciudad, region, pais, n FROM partidas ORDER BY dia DESC, n DESC, ciudad LIMIT 500'),
    };
  }
}

const cuenta = (env) => env.CUENTA.get(env.CUENTA.idFromName('todo'));

async function igual(a, b) {
  const h = (x) => crypto.subtle.digest('SHA-256', new TextEncoder().encode(x));
  return crypto.subtle.timingSafeEqual(await h(a), await h(b));
}

async function entra(req, env) {
  const [tipo, dato] = (req.headers.get('Authorization') || '').split(' ');
  if (tipo !== 'Basic' || !dato) return false;
  let clave;
  try {
    const t = new TextDecoder().decode(Uint8Array.from(atob(dato), (c) => c.charCodeAt(0)));
    clave = t.slice(t.indexOf(':') + 1);
  } catch { return false; }
  return igual(clave, env.CLAVE);
}

const esc = (x) => String(x).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const fecha = (d) => new Intl.DateTimeFormat('es-ES', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(d + 'T12:00:00Z'));
const nombre = new Intl.DisplayNames(['es'], { type: 'region' });
const pais = (p) => { try { return nombre.of(p) || p; } catch { return p; } };
const sitio = (r) => `<b>${esc(r.ciudad || 'Ciudad desconocida')}</b><small>${esc([r.region !== r.ciudad && r.region, r.pais && pais(r.pais)].filter(Boolean).join(', '))}</small>`;

function pagina({ total, ciudades, dias }, enlace) {
  let dia = '';
  const filas = dias.map((r) => (r.dia === dia ? '' : `<tr class="d"><th colspan="2" scope="colgroup">${esc(fecha((dia = r.dia)))}</th></tr>`) + `<tr><td>${sitio(r)}</td><td>${r.n}</td></tr>`).join('');
  return `<!doctype html><html lang="es"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><meta name="robots" content="noindex"><title>Partidas de La Gramola</title>
<style>body{margin:0;background:#0b2226;color:#0d2529;font:17px/1.45 system-ui,sans-serif}main{max-width:640px;margin:auto;padding:20px 16px 60px}h1{color:#fff6e6;margin:8px 0}section{background:#fff6e6;border-radius:16px;padding:16px 18px;margin:16px 0}h2{margin:0 0 8px;font-size:20px}p{margin:0}.t{font-size:54px;font-weight:900;line-height:1.1}table{width:100%;border-collapse:collapse}td{padding:9px 0;border-top:1px solid #d9d0bd}td:last-child{text-align:right;font-weight:800;font-size:20px}.e{margin-top:10px;padding:12px;background:#fff;border-radius:10px;overflow-wrap:anywhere;-webkit-user-select:all;user-select:all}small{display:block;color:#55524a;font-size:15px}.d th{text-align:left;padding:16px 0 6px;color:#a52a20}</style>
<main><h1>La Gramola</h1><section><h2>Partidas empezadas</h2><p class="t">${total}</p></section>${total ? `<section><h2>Por ciudad</h2><table>${ciudades.map((r) => `<tr><td>${sitio(r)}<small>Última: ${esc(fecha(r.dia))}</small></td><td>${r.n}</td></tr>`).join('')}</table></section><section><h2>Por día</h2><table>${filas}</table></section>` : '<section><p>Todavía no hay ninguna.</p></section>'}<section><h2>Enlace para Claude</h2><p>Solo enseña estos recuentos, no permite cambiar nada. Cópialo y pégalo en el chat del proyecto.</p><p class="e">${esc(enlace)}</p></section></main></html>`;
}

/* Lee una lista o un disco públicos de Spotify para jugar con ellos. No guarda nada: ni la lista ni quién la pide */
const abre = async (tipo, id) => {
  const r = await fetch(`https://open.spotify.com/embed/${tipo}/${id}`, { headers: { 'Accept-Language': 'es' }, cf: { cacheTtl: tipo === 'track' ? 2592000 : 3600, cacheEverything: true } });
  if (r.status === 404) return null;
  if (!r.ok) throw new Error('spotify ' + r.status);
  const m = (await r.text()).match(/<script id="__NEXT_DATA__"[^>]*>(.*?)<\/script>/s);
  return (m && JSON.parse(m[1]).props?.pageProps?.state?.data?.entity) || null;
};
async function lista(tipo, id) {
  const e = await abre(tipo, id);
  if (!e?.trackList) return null;
  const s = e.trackList.filter((t) => /^spotify:track:\w{22}$/.test(t.uri || '') && t.audioPreview?.url).map((t) => [t.uri.slice(14), t.title, String(t.subtitle || '').replace(/\u00a0/g, ' '), t.audioPreview.url.split('/').pop().split('?')[0]]);
  return { n: e.title || e.name || 'Lista', d: e.subtitle || '', img: (e.coverArt?.sources || [])[0]?.url || e.visualIdentity?.image?.[0]?.url || '', s };
}
const fechas = async (ids) => Object.fromEntries((await Promise.all(ids.map(async (i) => { try { return [i, +((await abre('track', i))?.releaseDate?.isoString || '').slice(0, 4) || 0]; } catch { return [i, 0]; } }))));

export default {
  async fetch(req, env) {
    const { pathname, origin, searchParams } = new URL(req.url);
    const pide = pathname.match(/^\/(playlist|album)\/(\w{22})$/);
    if (pide || pathname === '/fechas') {
      if (req.method !== 'GET' || req.headers.get('Origin') !== JUEGO) return new Response(null, { status: 403 });
      const h = { 'Access-Control-Allow-Origin': JUEGO, 'Vary': 'Origin' };
      try {
        if (pide) { const l = await lista(pide[1], pide[2]); return l ? Response.json(l, { headers: { ...h, 'Cache-Control': 'private, max-age=3600' } }) : new Response(null, { status: 404, headers: h }); }
        const ids = [...new Set((searchParams.get('ids') || '').split(','))].filter((i) => /^\w{22}$/.test(i)).slice(0, 40);
        return Response.json(await fechas(ids), { headers: { ...h, 'Cache-Control': 'private, max-age=86400' } });
      } catch { return new Response(null, { status: 502, headers: h }); }
    }
    if (pathname === '/partida') {
      if (req.method !== 'POST' || req.headers.get('Origin') !== JUEGO) return new Response(null, { status: 403 });
      const c = req.cf || {};
      try { await cuenta(env).sumar(hoy(), corto(c.city), corto(c.region), corto(c.country)); } catch { /* si falla, el juego no se entera */ }
      return new Response(null, { status: 204, headers: { 'Access-Control-Allow-Origin': JUEGO } });
    }
    const lee = pathname.match(/^\/ver\/([0-9a-f]{32})$/);
    if (lee && req.method === 'GET') {
      const c = cuenta(env);
      if (!(await igual(lee[1], await c.llave()))) return new Response(null, { status: 404 });
      return Response.json(await c.ver(), { headers: { 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' } });
    }
    if (pathname !== '/' || req.method !== 'GET') return new Response(null, { status: 404 });
    const fija = { 'Cache-Control': 'no-store', 'Content-Type': 'text/html; charset=utf-8', 'X-Robots-Tag': 'noindex', 'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'" };
    if (!env.CLAVE) return new Response('<meta charset="utf-8">Falta la contraseña. En Cloudflare: Settings, Variables and Secrets, añade CLAVE.', { status: 503, headers: fija });
    if (!(await entra(req, env))) return new Response('<meta charset="utf-8">Contraseña incorrecta.', { status: 401, headers: { ...fija, 'WWW-Authenticate': 'Basic realm="La Gramola", charset="UTF-8"' } });
    const c = cuenta(env);
    return new Response(pagina(await c.ver(), `${origin}/ver/${await c.llave()}`), { headers: fija });
  },
};
