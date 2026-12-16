// Bot WhatsApp MJ BAZAR — version OFFICIELLE (WhatsApp Cloud API + Coexistence).
// Ton numéro reste dans l'appli WhatsApp Business ; ce serveur reçoit les messages via webhook et répond via l'API.
// Aucune dépendance externe : Node.js 20+ suffit.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { decider } from './logic.js';

const RACINE = path.dirname(new URL(import.meta.url).pathname);
const config = JSON.parse(fs.readFileSync(path.join(RACINE, process.env.FICHIER_CONFIG || 'config.json'), 'utf8'));

// ---------- Paramètres (variables d'environnement) ----------
const ENV = process.env;
const FOURNISSEUR = (ENV.FOURNISSEUR || '360dialog').toLowerCase(); // "360dialog" ou "meta"
const CLE_API = ENV.CLE_API || '';                 // 360dialog : D360-API-KEY / meta : jeton d'accès
const PHONE_NUMBER_ID = ENV.PHONE_NUMBER_ID || ''; // uniquement pour "meta"
const JETON_VERIF = ENV.JETON_VERIFICATION || 'mjbazar-verif'; // uniquement pour "meta"
const CLE_TABLEAU = ENV.CLE_TABLEAU || '';         // mot de passe de la page /a-traiter
const NUMERO_ALERTE = (ENV.NUMERO_ALERTE || '').replace(/\D/g, '');
const MODELE_ALERTE = ENV.MODELE_ALERTE || '';     // nom d'un modèle WhatsApp approuvé (1 variable) pour alerter l'équipe
const MODE_TEST = ENV.MODE_TEST === '1';           // 1 = n'envoie rien, journalise seulement
const PORT = Number(ENV.PORT || 3000);
const DOSSIER_DATA = ENV.DOSSIER_DATA || path.join(RACINE, 'data');
fs.mkdirSync(DOSSIER_DATA, { recursive: true });

const URL_ENVOI = FOURNISSEUR === 'meta'
  ? `https://graph.facebook.com/v21.0/${PHONE_NUMBER_ID}/messages`
  : FOURNISSEUR === 'sandbox'
    ? 'https://waba-sandbox.360dialog.io/v1/messages' // test gratuit 360dialog
    : 'https://waba-v2.360dialog.io/messages';
const ENTETES = FOURNISSEUR === 'meta'
  ? { Authorization: `Bearer ${CLE_API}`, 'Content-Type': 'application/json' }
  : { 'D360-API-KEY': CLE_API, 'Content-Type': 'application/json' };

// ---------- État persistant ----------
const FICHIER_ETAT = path.join(DOSSIER_DATA, 'etat.json');
const FICHIER_A_TRAITER = path.join(DOSSIER_DATA, 'a_traiter.json');
const FICHIER_JOURNAL = path.join(DOSSIER_DATA, 'journal.csv');
const lireJson = (f, defaut) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return defaut; } };
let etat = lireJson(FICHIER_ETAT, {});
let aTraiter = lireJson(FICHIER_A_TRAITER, []);
let minuterie = null;
function sauver() {
  clearTimeout(minuterie);
  minuterie = setTimeout(() => {
    fs.writeFileSync(FICHIER_ETAT, JSON.stringify(etat));
    fs.writeFileSync(FICHIER_A_TRAITER, JSON.stringify(aTraiter.slice(-500)));
  }, 500);
}
const client = (num) => (etat[num] ??= {});
const horodatage = () => new Date().toLocaleString('fr-FR', { timeZone: config.fuseauHoraire });
function journal(cols) {
  if (!fs.existsSync(FICHIER_JOURNAL)) fs.writeFileSync(FICHIER_JOURNAL, '﻿date;nom;numero;message;action\n');
  fs.appendFileSync(FICHIER_JOURNAL, cols.map((c) => '"' + String(c ?? '').replace(/"/g, '""').replace(/\n/g, ' ') + '"').join(';') + '\n');
}
function ajouterATraiter(numero, nom, texte, motif) {
  aTraiter.push({ date: Date.now(), numero, nom, texte, motif, fait: false });
  sauver();
}

// ---------- Appels API WhatsApp ----------
async function api(corps) {
  if (MODE_TEST) { console.log('[TEST] envoi :', JSON.stringify(corps)); return { ok: true }; }
  const r = await fetch(URL_ENVOI, { method: 'POST', headers: ENTETES, body: JSON.stringify({ messaging_product: 'whatsapp', ...corps }) });
  const json = await r.json().catch(() => ({}));
  if (!r.ok) console.error('❌ API', r.status, JSON.stringify(json));
  return { ok: r.ok, json };
}
const dest = (id) => (/^\d+$/.test(id) ? { to: id } : { recipient: id }); // numéro ou identifiant BSUID
const envoyerTexte = (to, texte) => api({ recipient_type: 'individual', ...dest(to), type: 'text', text: { body: texte, preview_url: true } });

async function envoyerMenu(to, ouvert) {
  if (!ouvert) return envoyerTexte(to, config.messageHorsHoraires);
  const m = config.menuInteractif;
  const r = await api({
    recipient_type: 'individual', ...dest(to), type: 'interactive',
    interactive: {
      type: 'list',
      header: { type: 'text', text: m.titre },
      body: { text: m.intro },
      action: { button: m.bouton, sections: [{ title: 'Options', rows: m.lignes.map(([id, titre]) => ({ id, title: titre.slice(0, 24) })) }] },
    },
  });
  return r.ok ? r : envoyerTexte(to, config.messageAccueil); // si le menu interactif est refusé : menu en texte
}
// Accusé de lecture + "en train d'écrire…" (officiel)
const marquerLu = (messageId) => api({ status: 'read', message_id: messageId, typing_indicator: { type: 'text' } });

async function alerterEquipe(numero, nom, texte) {
  if (!NUMERO_ALERTE) return;
  const resume = `${nom || 'Client'} (+${numero}) : "${(texte || '').slice(0, 200)}"`;
  if (MODELE_ALERTE) {
    await api({ to: NUMERO_ALERTE, type: 'template', template: { name: MODELE_ALERTE, language: { code: 'fr' }, components: [{ type: 'body', parameters: [{ type: 'text', text: resume }] }] } });
  } else {
    await envoyerTexte(NUMERO_ALERTE, '🔔 Client à rappeler : ' + resume); // ne marche que si ce numéro a écrit au bot dans les 24 h
  }
}

// ---------- Limites (bon sens, l'API officielle n'a pas de risque de ban) ----------
function peutRepondre(c) {
  const H = 3600e3, now = Date.now();
  c.envois = (c.envois || []).filter((t) => now - t < H);
  return c.envois.length < config.maxReponsesBotParClientParHeure;
}

// ---------- Traitement des webhooks ----------
function texteMessage(m) {
  switch (m.type) {
    case 'text': return m.text?.body || '';
    case 'interactive': return m.interactive?.list_reply?.id || m.interactive?.button_reply?.id || '';
    case 'button': return m.button?.text || '';
    case 'image': return m.image?.caption || '[photo]';
    case 'video': return m.video?.caption || '[vidéo]';
    case 'audio': return '[vocal]';
    case 'document': return '[document]';
    case 'location': return '[localisation]';
    default: return `[${m.type}]`;
  }
}

const dejaVus = new Set(); // WhatsApp peut renvoyer le même webhook plusieurs fois
const files = new Map();
const enFile = (cle, tache) => { const p = (files.get(cle) || Promise.resolve()).then(tache).catch((e) => console.error(e)); files.set(cle, p); return p; };

async function traiterMessageClient(m, nom) {
  if (dejaVus.has(m.id)) return; dejaVus.add(m.id); if (dejaVus.size > 5000) dejaVus.clear();
  const numero = m.from;
  const texte = texteMessage(m);
  const c = client(numero);
  const d = decider(config, texte, c);
  journal([horodatage(), nom, numero, texte, d.raison]);
  if (d.aTraiter) ajouterATraiter(numero, nom, texte, 'message libre / commande');
  if (d.action === 'silence' || !peutRepondre(c)) { sauver(); return; }

  await marquerLu(m.id);
  await new Promise((r) => setTimeout(r, 1200));

  let res;
  if (d.menu) {
    res = await envoyerMenu(numero, d.texte !== config.messageHorsHoraires);
  } else {
    res = await envoyerTexte(numero, d.texte);
  }
  if (!res.ok) return;
  c.envois = [...(c.envois || []), Date.now()];
  if (d.menu) c.dernierMenu = Date.now();
  if (d.nonCompris) c.nonComprisEnvoye = Date.now();
  if (d.action === 'conseiller') {
    c.pauseJusqua = Date.now() + config.pauseApresDemandeConseillerHeures * 3600e3;
    ajouterATraiter(numero, nom, texte, 'demande conseiller');
    await alerterEquipe(numero, nom, texte);
  }
  sauver();
}

// Message envoyé par l'équipe depuis l'appli WhatsApp Business → le bot se tait sur cette conversation
function traiterEchoEquipe(e) {
  const numero = e.to || e.to_user_id;
  if (!numero) return;
  client(numero).pauseJusqua = Date.now() + config.pauseApresReponseHumaineHeures * 3600e3;
  journal([horodatage(), 'ÉQUIPE', numero, e.text?.body || `[${e.type}]`, 'reponse-humaine-pause-bot']);
  // L'équipe a répondu : les demandes en attente de ce client sont considérées comme prises en charge
  aTraiter.forEach((a) => { if (a.numero === numero) a.fait = true; });
  sauver();
}

function traiterWebhook(corps) {
  for (const entry of corps.entry || []) {
    for (const ch of entry.changes || []) {
      const v = ch.value || {};
      if (ch.field === 'messages') {
        const noms = Object.fromEntries((v.contacts || []).map((c) => [c.wa_id || c.user_id, c.profile?.name || '']));
        for (const m of v.messages || []) {
          m.from = m.from || m.from_user_id;
          if (m.from && !m.group_id) enFile(m.from, () => traiterMessageClient(m, noms[m.from] || ''));
        }
      } else if (ch.field === 'smb_message_echoes') {
        for (const e of v.message_echoes || v.messages || []) traiterEchoEquipe(e);
      }
    }
  }
}

// ---------- Page équipe : demandes à traiter ----------
function pageATraiter() {
  const lignes = aTraiter.filter((a) => !a.fait).slice().reverse().map((a) => `
    <tr><td>${new Date(a.date).toLocaleString('fr-FR', { timeZone: config.fuseauHoraire })}</td>
    <td>${esc(a.nom)}</td><td><a href="https://wa.me/${a.numero}">+${a.numero}</a></td>
    <td>${esc(a.motif)}</td><td>${esc(a.texte)}</td></tr>`).join('');
  return `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
  <meta http-equiv="refresh" content="60"><title>${esc(config.nomBoutique)} — À traiter</title>
  <style>body{font-family:system-ui;margin:16px}table{border-collapse:collapse;width:100%}td,th{border-bottom:1px solid #ddd;padding:8px;text-align:left;vertical-align:top}th{background:#111;color:#fff}</style>
  <h2>📋 Clients à traiter (${aTraiter.filter((a) => !a.fait).length})</h2>
  <p>Une ligne disparaît dès qu'un membre de l'équipe répond au client depuis l'appli. Page actualisée chaque minute.</p>
  <table><tr><th>Date</th><th>Nom</th><th>Numéro</th><th>Motif</th><th>Message</th></tr>${lignes || '<tr><td colspan=5>Rien à traiter ✅</td></tr>'}</table>`;
}
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// ---------- Serveur HTTP ----------
http.createServer((req, res) => {
  const url = new URL(req.url, 'http://x');
  if (req.method === 'GET' && url.pathname === '/webhook') { // vérification Meta (mode "meta")
    if (url.searchParams.get('hub.verify_token') === JETON_VERIF) { res.writeHead(200); return res.end(url.searchParams.get('hub.challenge')); }
    res.writeHead(403); return res.end();
  }
  if (req.method === 'POST' && url.pathname === '/webhook') {
    let corps = '';
    req.on('data', (d) => { corps += d; if (corps.length > 2e6) req.destroy(); });
    req.on('end', () => {
      res.writeHead(200); res.end('ok'); // répondre vite, traiter ensuite
      try { traiterWebhook(JSON.parse(corps)); } catch (e) { console.error('Webhook illisible', e.message); }
    });
    return;
  }
  if (req.method === 'GET' && url.pathname === '/a-traiter') {
    if (!CLE_TABLEAU || url.searchParams.get('cle') !== CLE_TABLEAU) { res.writeHead(401); return res.end('Accès refusé'); }
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }); return res.end(pageATraiter());
  }
  res.writeHead(200); res.end(`Bot ${config.nomBoutique} en ligne ✅`);
}).listen(PORT, async () => {
  console.log(`✅ Bot ${config.nomBoutique} (${FOURNISSEUR}${MODE_TEST ? ', MODE TEST' : ''}) sur le port ${PORT}`);
  const urlPublique = ENV.URL_PUBLIQUE || ENV.RENDER_EXTERNAL_URL;
  if (urlPublique && CLE_API && FOURNISSEUR !== 'meta') {
    const base = FOURNISSEUR === 'sandbox' ? 'https://waba-sandbox.360dialog.io' : 'https://waba-v2.360dialog.io';
    try {
      const r = await fetch(base + '/v1/configs/webhook', { method: 'POST', headers: ENTETES, body: JSON.stringify({ url: urlPublique + '/webhook' }) });
      console.log(r.ok ? `🔗 Webhook branché : ${urlPublique}/webhook` : `⚠️ Webhook non branché (${r.status}) : ${await r.text()}`);
    } catch (e) { console.log('⚠️ Webhook non branché :', e.message); }
  }
});
