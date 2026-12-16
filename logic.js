// Logique pure du bot (aucune connexion WhatsApp ici) : testable seule.

export function normaliser(texte) {
  return (texte || '')
    .toLowerCase()
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/[''`]/g, ' ')
    .replace(/[^a-z0-9 ]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function contientMot(texteNorm, motCle) {
  const m = normaliser(motCle);
  if (!m) return false;
  // mot entier ou expression entière
  return (' ' + texteNorm + ' ').includes(' ' + m + ' ');
}

// Heure de Paris -> { jour: 1..7 (lundi=1), minutes: depuis minuit }
export function heureLocale(date, fuseau) {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: fuseau, weekday: 'short', hour: '2-digit', minute: '2-digit', hour12: false,
  }).formatToParts(date);
  const get = (t) => parts.find((p) => p.type === t).value;
  const jours = { Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6, Sun: 7 };
  return { jour: jours[get('weekday')], minutes: (parseInt(get('hour'), 10) % 24) * 60 + parseInt(get('minute'), 10) };
}

export function estOuvert(config, date = new Date()) {
  const { jour, minutes } = heureLocale(date, config.fuseauHoraire);
  const plage = config.horaires[String(jour)];
  if (!plage) return false;
  const [o, f] = plage.map((h) => { const [hh, mm] = h.split(':').map(Number); return hh * 60 + mm; });
  return minutes >= o && minutes < f;
}

/**
 * Décide quoi répondre.
 * @returns {{action: 'repondre'|'conseiller'|'silence', texte?: string, raison: string}}
 */
export function decider(config, texte, etatClient, maintenant = Date.now()) {
  const H = 3600 * 1000;
  const t = normaliser(texte);

  // Un humain a repris la conversation ou le client a demandé un conseiller : le bot se tait.
  if (etatClient.pauseJusqua && etatClient.pauseJusqua > maintenant) {
    return { action: 'silence', raison: 'pause-humain' };
  }

  // Demande de conseiller (prioritaire sur le reste)
  if (t === '0' || config.motsClesConseiller.filter((m) => m !== '0').some((m) => contientMot(t, m))) {
    return { action: 'conseiller', texte: config.messageConseiller, raison: 'demande-conseiller' };
  }

  // Choix par numéro
  const parNumero = config.faq.find((f) => t === f.numero);
  if (parNumero) return { action: 'repondre', texte: parNumero.reponse, raison: 'faq-' + parNumero.id };

  // Mots-clés FAQ : on prend la FAQ qui a le plus de correspondances
  let meilleure = null, score = 0;
  for (const f of config.faq) {
    const s = f.motsCles.filter((m) => contientMot(t, m)).length;
    if (s > score) { score = s; meilleure = f; }
  }

  const ouvert = estOuvert(config, new Date(maintenant));
  const premierContact = !etatClient.dernierMenu || maintenant - etatClient.dernierMenu > config.delaiAvantNouveauMenuHeures * H;

  if (meilleure) return { action: 'repondre', texte: meilleure.reponse, raison: 'faq-' + meilleure.id };

  if (config.motsClesMenu.some((m) => contientMot(t, m)) && t.split(' ').length <= 4) {
    return { action: 'repondre', texte: ouvert ? config.messageAccueil : config.messageHorsHoraires, raison: 'menu', menu: true };
  }

  if (premierContact) {
    // Premier message du client (commande, photo, question libre…) : accueil, ou absence si fermé
    return { action: 'repondre', texte: ouvert ? config.messageAccueil : config.messageHorsHoraires, raison: ouvert ? 'accueil' : 'hors-horaires', menu: true };
  }

  // Le client écrit librement (liste de produits, commande…) : on ne spamme pas, un humain lira.
  if (etatClient.nonComprisEnvoye && maintenant - etatClient.nonComprisEnvoye < config.delaiAvantNouveauMenuHeures * H) {
    return { action: 'silence', raison: 'libre-deja-guide', aTraiter: true };
  }
  return { action: 'repondre', texte: config.messageNonCompris, raison: 'non-compris', nonCompris: true, aTraiter: true };
}
