# atelier_du_cv

Outil d'aide à la candidature : annonce, CV (bibliothèque + recomposition ATS), lettre de
motivation, annexe, suivi des candidatures et entraînement à l'entretien.

Tout fonctionne côté navigateur : bibliothèque, préférences et suivi des candidatures sont
stockés dans `localStorage`, rien n'est envoyé à un serveur. Les polices et les bibliothèques
PDF (html2canvas, jsPDF) sont hébergées avec le site (`vendor/`) : aucune ressource externe,
aucun cookie, aucun outil de mesure.

## Contenu du dépôt

| Élément | Rôle |
|---|---|
| `index.html` | Landing page (racine du site) |
| `app/index.html` | L'application (tout le HTML, le CSS et le JavaScript), servie sous `/app/` |
| `tarifs/` | Page « Gratuit pour le moment » (publique) |
| `saas/` | Maquettes de pages pour la version SaaS (non routées, `noindex`) |
| `site/`, `assets/` | Style et script communs des pages publiques ; captures (`assets/landing/`) et banque d'images de la plaquette (`assets/plaquette/`) |
| `functions/` | Fonctions serveur Cloudflare Pages |
| `legal/` | Pages légales |
| `docs/` | Documentation : `ARCHITECTURE.md` (référence complète), `ROADMAP.md`, `OFFRES-ET-TARIFS.md`, `PAGES-SAAS.md`, `MARKETING.md`, `METHODE-LETTRE-RAPOS.md` |

La documentation est tenue à jour à chaque modification (voir `CLAUDE.md`).

## Déploiement

Le site est 100 % statique (`index.html`, `app/`, `tarifs/`), aucun build n'est nécessaire.

**Cloudflare Pages (recommandé) :**
1. Cloudflare Dashboard → Workers & Pages → Create → Pages → Connect to Git.
2. Sélectionner ce dépôt (`johnapplewan/atelier_du_cv`).
3. Build command : laisser vide. Build output directory : `/`.
4. Déployer — chaque push sur `main` republie automatiquement.

Un sous-domaine personnalisé (ex. un sous-domaine de johnapple.fr) se configure ensuite dans
l'onglet *Custom domains* du projet Pages.

**En local :** ouvrir `app/index.html` dans un navigateur (l'application) ou `index.html` (la landing), ou `npx serve .` puis `/` et `/app/`.

## Lecture automatique d'une annonce par son lien

Le dossier `functions/` contient une Cloudflare Pages Function (`/api/annonce`). Cloudflare Pages la déploie
toute seule avec le site (aucune configuration ni clé). Elle récupère la page de l'annonce, lit les données
structurées (schema.org `JobPosting`) ou, à défaut, le texte de la page, et les renvoie à l'application.
Seule l'adresse de l'annonce transite par cette fonction ; rien n'est stocké. Les sites qui bloquent les
robots (LinkedIn, Indeed…) ne peuvent pas être lus : on colle alors le texte de l'annonce.

## Recherche d'entreprises

`functions/api/entreprises.js` et `functions/api/lieu.js` interrogent les API publiques « Recherche d'entreprises » et « API Adresse »
(data.gouv.fr, Licence Ouverte 2.0) pour l'onglet Recherche (candidatures spontanées). Seuls le secteur, la zone et la taille sont transmis.

## Pages légales et conformité

- Pages : `legal/mentions-legales.html`, `legal/confidentialite.html`, `legal/cgu.html`, `legal/accessibilite.html`.
- **À compléter avant production** : `legal/config.js` (identité de l'éditeur, adresse, contact, directeur de la publication). Les champs vides s'affichent en rouge « À COMPLÉTER ».
- Polices (`vendor/fonts*`) et bibliothèques PDF (`vendor/*.js`) sont hébergées sur le site : aucune ressource tierce n'est chargée.
- `_headers` : politique de sécurité du contenu (CSP), HSTS, X-Frame-Options, etc. (Cloudflare Pages). Les fichiers statiques (`/site/`, `/vendor/`, `/assets/`) sont revalidés à chaque visite (`max-age=0, must-revalidate`) : un navigateur ne garde pas une copie vide ou périmée après un déploiement (page sans mise en forme sur un téléphone).
- `robots.txt` et `sitemap.xml` : à garder à jour si le domaine change.

## Synchronisation entre appareils (bêta) et application installable

- **Appairage par QR** : le QR est généré dans le navigateur (`vendor/qrcode.js`, MIT) ; le scanner de l'appli utilise la caméra de l'appareil (`Permissions-Policy: camera=(self)` dans `_headers`) et, sans `BarcodeDetector`, `vendor/jsQR.js` (Apache 2.0). Aucune image n'est enregistrée ni envoyée.
- **Application installable (PWA)** : `app/manifest.webmanifest`, `app/sw.js` et `app/icons/`. Aucun réglage : sur téléphone, « Ajouter à l'écran d'accueil ». Le service worker met en cache les fichiers statiques et ne touche jamais à `/api/`.
- **Relais de synchronisation chiffrée** (`functions/api/sync/[[path]].js`) : désactivé par défaut. Pour l'activer, dans Cloudflare : créer une base **D1** (la base `atelier-sync` existe déjà sur le compte, tables créées), la lier au projet Pages sous le nom `SYNC_DB` (Réglages, Fonctions, Liaisons), ajouter la variable `SYNC_ENABLED` = `1`, puis redéployer. **Pas de R2** : les révisions chiffrées sont découpées en morceaux de 1 Mo dans la table `chunks` de D1. Le schéma (`functions/api/sync/schema.sql`) est aussi créé automatiquement au premier appel. Sans la liaison et la variable, la section « Synchronisation » de l'atelier indique que la fonction n'est pas activée. Le relais ne stocke que du texte chiffré par les appareils (voir `docs/ARCHITECTURE.md`). Volume : 8 Mo au plus par révision, 5 révisions conservées par espace ; la limite d'une base D1 est de 500 Mo (plan gratuit).

## Sources d'offres d'emploi

Variables du projet Cloudflare Pages : `BONNE_ALTERNANCE_KEY` (**utilisée** par `functions/api/alternance.js` : offres d'alternance de l'onglet Offres) et `PIPE_KEY` (**utilisée** par `functions/api/jobspipe.js` : offres tous contrats, phase de test ; `JOBSPIPE_OFF = 1` coupe la source). Les clés `APP_ID` et `APP_KEY` (Adzuna) et `AUTORISATION_KEY` (TheirStack) ont servi à des tests ponctuels ; aucune fonction ne les utilise plus. Conditions de chaque source et résultats des tests : `docs/FRANCE-TRAVAIL.md`.

## Offres France Travail (API « Offres d'emploi »)

**État : accès refusé par France Travail à ce stade** (voir `docs/FRANCE-TRAVAIL.md`) ; le formulaire de l'onglet Offres est masqué (`OFFRES_API_ACTIVE`) et le contenu d'une offre issue de l'API n'est jamais envoyé à l'IA. `functions/api/offres.js` interroge l'API France Travail. Les identifiants ne sont jamais dans le code : ils se définissent dans
Cloudflare → Workers & Pages → projet → Settings → Variables and Secrets (type « Secret » pour les deux premiers), puis redéployer :

| Variable | Rôle |
|---|---|
| `FT_CLIENT_ID` | identifiant client de l'application créée sur francetravail.io |
| `FT_CLIENT_SECRET` | clé secrète de cette application |
| `FT_SCOPE` | facultatif ; défaut `api_offresdemploiv2 o2dsoffre` (à aligner sur les scopes affichés pour l'application) |

Tant que `FT_CLIENT_ID` et `FT_CLIENT_SECRET` sont absents, l'onglet « Offres » indique que la recherche n'est pas activée.

### Diagnostic des accès France Travail (temporaire)

`functions/api/ft-diagnostic.js` est **désactivé** tant que la variable `FT_DIAG` n'est pas `1`. Activé, `/api/ft-diagnostic?probe=1` indique,
pour une liste de scopes connus, lesquels sont accordés à l'application (aucun identifiant ni secret n'est renvoyé). Retirer `FT_DIAG` après usage.
Si `FT_SCOPE` est absent, la fonction `/api/offres` essaie `api_offresdemploiv2 o2dsoffre`, puis la même chose avec `application_<FT_CLIENT_ID>`.
