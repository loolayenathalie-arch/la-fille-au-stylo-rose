/* Livre à feuilleter (/feuilleter) : la porte d'entrée, côté serveur.
   - Sans le cookie d'accès : /feuilleter montre la page du code ; toute adresse sous /livre-prive/ renvoie vers /feuilleter.
   - Le code attendu vit dans la variable d'environnement Vercel FEUILLETER_CODE (jamais dans le dépôt).
   - Bon code : cookie « feuilleter » signé (HMAC avec le code comme clé), HttpOnly, Secure, SameSite=Lax, 30 jours.
     Changer le code dans Vercel invalide donc tous les cookies déjà posés.
   - Essais : au plus 10 par heure et par visiteur (compteur signé en cookie + mémoire par adresse IP). */
import { next, rewrite, ipAddress } from '@vercel/functions';

export const config = { matcher: ['/feuilleter', '/feuilleter/:path*', '/livre-prive/:path*'] };

const DUREE_ACCES = 30 * 24 * 3600;        // secondes
const MAX_ESSAIS = 10;
const FENETRE_ESSAIS = 3600;               // secondes
const ROBOTS = 'noindex, nofollow, noarchive';
const essaisParIp = new Map();             // mémoire vive de l'instance : complément, pas garantie

const enc = new TextEncoder();
const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');

async function signer(secret, message) {
  const cle = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return hex(await crypto.subtle.sign('HMAC', cle, enc.encode(message)));
}
async function memeChaine(secret, a, b) {       // comparaison sans fuite de temps : on compare deux HMAC
  const [x, y] = await Promise.all([signer(secret, 'cmp:' + a), signer(secret, 'cmp:' + b)]);
  return x === y;
}

function lireCookies(request) {
  const out = {};
  for (const part of (request.headers.get('cookie') || '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0) out[part.slice(0, i).trim()] = part.slice(i + 1).trim();
  }
  return out;
}
const cookie = (nom, valeur, maxAge) =>
  `${nom}=${valeur}; Path=/; Max-Age=${maxAge}; HttpOnly; Secure; SameSite=Lax`;

async function accesValide(request, secret) {
  const v = lireCookies(request).feuilleter;
  if (!v) return false;
  const [exp, sig] = v.split('.');
  if (!exp || !sig || Number(exp) < Date.now() / 1000) return false;
  return (await signer(secret, 'acces:' + exp)) === sig;
}
async function cookieAcces(secret) {
  const exp = Math.floor(Date.now() / 1000) + DUREE_ACCES;
  return cookie('feuilleter', `${exp}.${await signer(secret, 'acces:' + exp)}`, DUREE_ACCES);
}

/* Compteur d'essais : « n.debut.signature », une heure glissante. */
async function lireEssais(request, secret) {
  const v = lireCookies(request).feuilleter_essais;
  const maintenant = Math.floor(Date.now() / 1000);
  let n = 0, debut = maintenant;
  if (v) {
    const [vn, vd, sig] = v.split('.');
    if (sig && (await signer(secret, `essais:${vn}.${vd}`)) === sig && maintenant - Number(vd) < FENETRE_ESSAIS) {
      n = Number(vn) || 0; debut = Number(vd);
    }
  }
  const ip = ipAddress(request) || request.headers.get('x-forwarded-for') || 'inconnue';
  const m = essaisParIp.get(ip);
  if (m && maintenant - m.debut < FENETRE_ESSAIS) n = Math.max(n, m.n);
  else essaisParIp.delete(ip);
  if (essaisParIp.size > 5000) essaisParIp.clear();
  return { n, debut, ip, maintenant };
}
async function cookieEssais(secret, e) {
  const n = e.n + 1;
  essaisParIp.set(e.ip, { n, debut: e.debut });
  return cookie('feuilleter_essais', `${n}.${e.debut}.${await signer(secret, `essais:${n}.${e.debut}`)}`, FENETRE_ESSAIS);
}

function rediriger(request, chemin, status = 303, entetes = []) {
  const h = new Headers({ Location: new URL(chemin, request.url).toString(), 'X-Robots-Tag': ROBOTS, 'Cache-Control': 'no-store' });
  for (const c of entetes) h.append('Set-Cookie', c);
  return new Response(null, { status, headers: h });
}
function montrer(request, fichier) {
  const r = rewrite(new URL(fichier, request.url), { headers: { 'X-Robots-Tag': ROBOTS, 'Cache-Control': 'private, no-store' } });
  return r;
}

export default async function middleware(request) {
  const url = new URL(request.url);
  const secret = process.env.FEUILLETER_CODE || '';
  const chemin = url.pathname.replace(/\/+$/, '') || '/';

  /* Les fichiers du livre : seulement avec le cookie. */
  if (chemin.startsWith('/livre-prive')) {
    if (secret && (await accesValide(request, secret))) {
      return next({ headers: { 'X-Robots-Tag': ROBOTS, 'Cache-Control': 'private, no-store' } });
    }
    return rediriger(request, '/feuilleter', 302);
  }

  /* Le code envoyé par le formulaire. */
  if (request.method === 'POST') {
    const e = await lireEssais(request, secret || 'sans-code');
    if (e.n >= MAX_ESSAIS) return rediriger(request, '/feuilleter?etat=patience');
    let code = '';
    try { code = String((await request.formData()).get('code') || ''); } catch { code = ''; }
    code = code.trim();
    const bon = Boolean(secret) && code.length > 0 && (await memeChaine(secret, code, secret));
    if (bon) return rediriger(request, '/feuilleter', 303, [await cookieAcces(secret), cookie('feuilleter_essais', '', 0)]);
    const c = await cookieEssais(secret || 'sans-code', e);
    return rediriger(request, e.n + 1 >= MAX_ESSAIS ? '/feuilleter?etat=patience' : '/feuilleter?etat=reessayer', 303, [c]);
  }

  /* /feuilleter en lecture : le livre si le cookie est bon, sinon la page du code. */
  if (secret && (await accesValide(request, secret))) return montrer(request, '/livre-prive/livre.html');
  const etat = url.searchParams.get('etat');
  if (etat === 'reessayer') return montrer(request, '/livre-prive/code-reessayer.html');
  if (etat === 'patience') return montrer(request, '/livre-prive/code-patience.html');
  return montrer(request, '/livre-prive/code.html');
}
