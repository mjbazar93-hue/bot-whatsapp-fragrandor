# Bot WhatsApp MJ BAZAR — version officielle (zéro risque de suspension)

Ton numéro reste **dans ton appli WhatsApp Business** : l'équipe continue de répondre depuis le téléphone comme aujourd'hui.
Le bot est connecté **officiellement** au même numéro grâce à la « Coexistence » de Meta, via le prestataire agréé **360dialog**.

## Ce que fait le bot
- **Menu interactif** au premier message (bouton « Voir le menu » : prix, minimum, adresse, livraison, commander, paiement, nouveautés, conseiller).
- **Réponses automatiques** aux questions fréquentes, par mots-clés ou par choix dans le menu.
- **Message d'absence** hors horaires, avec le lien mjbazar.fr.
- **Accusé de lecture + « en train d'écrire… »** avant chaque réponse.
- **Dès qu'un membre de l'équipe répond depuis l'appli, le bot se tait 6 h sur cette conversation.**
- **« Conseiller »** → le bot se tait 12 h, le client apparaît sur la page équipe et une alerte WhatsApp est envoyée (si configurée).
- **Page équipe** `/a-traiter` : la liste des clients qui attendent un humain (commandes écrites, demandes de conseiller). Elle s'ouvre sur le téléphone. Une ligne disparaît dès que l'équipe a répondu au client.
- Le journal de tous les échanges est dans `data/journal.csv`.

Le bot ne voit pas les **appels** (ils sonnent sur le téléphone comme avant). Pour les appels manqués, voir la fin de ce guide.

---

## Étape 1 — Préparer le téléphone (5 min)
- Le numéro doit être sur l'appli **WhatsApp Business** (pas le WhatsApp classique), à jour.
- Garder le téléphone allumé et connecté pendant la connexion.
- Ensuite, ouvrir l'appli **au moins une fois tous les 13 jours** (sinon la connexion se coupe).

## Étape 2 — Connecter le numéro à 360dialog (15 min)
1. Créer un compte sur https://hub.360dialog.com
2. **Add channel** → choisir de connecter un numéro **déjà utilisé dans l'appli WhatsApp Business** (option « Coexistence »).
3. Suivre la fenêtre Meta : se connecter avec Facebook, créer ou choisir le portefeuille business « MJ BAZAR », valider le nom affiché, puis **scanner le QR code avec l'appli WhatsApp Business**.
4. Accepter le partage de l'historique si proposé.
5. Dans le Hub 360dialog : **générer une clé API** pour ce numéro et la garder de côté (= `CLE_API`).
6. Ajouter un moyen de paiement chez Meta (messages facturés au-delà du quota gratuit mensuel).

## Étape 3 — Mettre le bot en ligne sur Render (15 min)
1. Mettre ce dossier dans un dépôt GitHub privé.
2. Sur https://render.com : **New > Web Service** → choisir le dépôt.
   - Build command : `npm install` — Start command : `npm start`
   - Offre **Starter** conseillée (l'offre gratuite s'endort et efface les données).
   - **Disks** : ajouter un disque de 1 Go monté sur `/data`.
3. Variables d'environnement :

| Variable | Valeur |
|---|---|
| `FOURNISSEUR` | `360dialog` |
| `CLE_API` | la clé API 360dialog |
| `DOSSIER_DATA` | `/data` |
| `CLE_TABLEAU` | un mot de passe pour la page équipe (ex. `mjb-2026-xyz`) |
| `NUMERO_ALERTE` | numéro qui reçoit les alertes, ex. `33612345678` (facultatif) |
| `MODELE_ALERTE` | nom du modèle d'alerte approuvé (facultatif, voir plus bas) |
| `MODE_TEST` | `1` pour un premier essai sans envoi, puis supprimer |

4. Noter l'adresse du service, ex. `https://mjbazar-bot.onrender.com`

## Étape 4 — Brancher le webhook (2 min)
Dans un terminal (remplacer la clé et l'adresse) :
```
curl -X POST https://waba-v2.360dialog.io/v1/configs/webhook \
  -H "D360-API-KEY: TA_CLE_API" -H "Content-Type: application/json" \
  -d '{"url":"https://mjbazar-bot.onrender.com/webhook"}'
```

## Étape 5 — Tester
1. Avec `MODE_TEST=1` : écrire « Bonjour » au numéro depuis un autre téléphone. Dans les **Logs** Render, on voit ce que le bot aurait envoyé.
2. Supprimer `MODE_TEST`, puis refaire le test : le menu arrive.
3. Répondre depuis l'appli au client test, puis réécrire « prix » depuis le téléphone client : **le bot doit rester silencieux**.
4. Page équipe : `https://mjbazar-bot.onrender.com/a-traiter?cle=TON_MOT_DE_PASSE` (à ajouter sur l'écran d'accueil du téléphone).

---

## Modifier les textes
Tout est dans `config.json` : horaires, messages, FAQ (mots-clés + réponses), menu. Après modification, pousser sur GitHub : Render redéploie tout seul.
Les champs **A COMPLETER** doivent être remplis avant le lancement.

## Alertes équipe sur WhatsApp (facultatif)
WhatsApp n'autorise un message libre vers un numéro que si celui-ci a écrit dans les 24 dernières heures. Pour des alertes fiables :
créer dans le Hub 360dialog un **modèle** de catégorie « Utilitaire », langue français, nommé `alerte_conseiller`, avec le texte
`🔔 Client à rappeler : {{1}}`. Une fois approuvé, mettre `MODELE_ALERTE=alerte_conseiller`.
Sans modèle, la page `/a-traiter` suffit.

## Coûts
- **360dialog** : abonnement mensuel (voir leur grille tarifaire).
- **Meta** : les réponses aux clients sont gratuites jusqu'à 1 000 par mois et par numéro, puis facturées à l'unité. Les messages que l'équipe envoie depuis l'appli restent gratuits.
- **Render** : offre Starter + disque.

## Appels téléphoniques manqués
Ils ne passent pas par le bot. Pour envoyer un SMS automatique après un appel manqué, installer une appli Android de réponse automatique aux appels manqués sur le téléphone de la boutique.

## Utiliser Meta directement (sans 360dialog)
Le code marche aussi avec l'API Meta : `FOURNISSEUR=meta`, `CLE_API` = jeton d'accès, `PHONE_NUMBER_ID`, `JETON_VERIFICATION`,
avec le webhook `…/webhook` abonné aux champs `messages` et `smb_message_echoes`. La Coexistence se fait normalement via un prestataire agréé.
