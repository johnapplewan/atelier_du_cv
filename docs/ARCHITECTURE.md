# Atelier Candidature : fonctionnement, fonctions et architecture

Document de passation pour retravailler le design (front, UX, UI) hors de la conversation de développement.
État du code : branche `claude/new-session-6jo73r`, fichier principal `app/index.html` (≈ 7 300 lignes).
Ce document, `docs/ROADMAP.md`, `docs/OFFRES-ET-TARIFS.md`, `docs/PAGES-SAAS.md`, `docs/MARKETING.md` et `docs/FRANCE-TRAVAIL.md` sont **tenus à jour à chaque modification** de pages, de fonctions, de données, de modèle économique ou de textes (voir `CLAUDE.md`) : toute information ajoutée, modifiée ou retirée dans le code l'est aussi ici.

---

## 1. Ce qu'est l'application

Un outil d'aide à la candidature, **100 % côté navigateur** : l'utilisateur constitue une **base personnelle** (expériences, formations, certifications, compétences, projets), crée des **profils de recherche** (IT, communication, immobilier…), puis, pour chaque annonce, candidature spontanée ou offre de service freelance, l'application compose automatiquement un **CV sur mesure**, une **lettre** et le **suivi**.

Principes de conception à conserver :

1. **Local-first et confidentialité** : rien de personnel ne quitte le navigateur (`localStorage`). Pas de compte, pas de cookie, pas d'outil de mesure, aucune ressource tierce chargée (polices et bibliothèques PDF auto-hébergées).
2. **L'application fait le tri elle-même** : dès que la base, le profil ou l'annonce change, le CV et les indicateurs se recalculent. L'utilisateur ajuste ensuite (cases à cocher, texte), il n'a pas à tout reconstruire.
3. **Rien n'est inventé** : tout contenu produit vient de la base de l'utilisateur ; ce qui manque est listé à côté du CV (sous le score ATS et dans la carte « Composition »), jamais comblé et jamais écrit dans le document.
4. **Multi-personnes sur un même ordinateur** : chaque personne a sa base, sa « voix », ses profils, ses candidatures.
5. **IA facultative et à la charge de la personne** : via son compte Claude (envoi direct sur claude.ai), sa **propre clé d'API facultative** (appel direct du navigateur vers api.anthropic.com), ou le copier-coller. Aucune clé de l'éditeur dans l'application, aucun appel d'IA à ses frais.

---

## 2. Architecture technique

| Élément | Rôle |
|---|---|
| `app/sync.js` | Synchronisation chiffrée entre appareils (bêta) : `AtelierSyncCore` (cryptographie WebCrypto, client de l'API) puis interface. Chargé par `app/index.html` après le script principal ; réutilise ses fonctions globales. |
| `app/manifest.webmanifest`, `app/sw.js`, `app/icons/` | Application installable (PWA) : manifeste, service worker (cache des fichiers statiques, jamais `/api/`), icônes 192 et 512 px (dont une « maskable »). |
| `app/index.html` | **Toute l'application** : HTML des écrans, CSS (`<style>`), JavaScript (`<script>`, sans framework ni build). Routée sous `/app/` ; ses ressources sont référencées en relatif (`../vendor/`, `../prompts.js`, `../legal/`, `../assets/`), les fonctions serveur en absolu (`/api/...`). |
| `vendor/` | `fonts.css` + `fonts/*.woff2` (Newsreader, Public Sans, IBM Plex Mono, Space Grotesk, Bebas Neue ; latin et latin-ext), `html2canvas.min.js`, `jspdf.umd.min.js` (génération PDF), `qrcode.js` (génération du QR d'ajout d'appareil ; qrcode-generator 1.4.4 de Kazuhiko Arase, licence MIT, mention en tête du fichier), `jsQR.js` (lecture du QR par la caméra quand `BarcodeDetector` n'existe pas ; jsQR 1.4.0, licence Apache 2.0, texte dans `LICENSE-jsQR.txt` ; chargé à la demande). |
| `index.html` (racine) | **Landing page** publique (quatre audiences, fonctionnalités, confidentialité, section « Gratuit », FAQ). Routée sous `/`. |
| `tarifs/index.html` | **Page « Gratuit pour le moment »** (adresse historique `/tarifs/`) : ce qui est inclus, comment l'IA est prise en charge, FAQ. Aucun prix. |
| `saas/*.html` | **Maquettes SaaS non routées** (13 pages : connexion, inscription, vérification de l'e-mail, mot de passe, bienvenue, reprise des données, compte, données, aide…). `noindex`. Voir `docs/PAGES-SAAS.md`. |
| `site/site.css`, `site/site.js` | Feuille de style et script **communs** à la landing, aux tarifs et aux maquettes SaaS (menu, onglets « Pour qui »). |
| `assets/landing/` | Captures d'écran de l'application (données fictives) utilisées par la landing, en WebP. |
| `assets/og/` | Miniature de partage (réseaux sociaux, WhatsApp, messageries) : `atelier-candidature.jpg` (1200 × 630, environ 100 Ko, accroche de la landing en grand), référencée par `og:image` et `twitter:image` de `index.html`, `tarifs/index.html` et `app/index.html` ; `modele.html` en est la source (à ouvrir depuis la racine du site et à capturer en 1200 × 630 pour la régénérer ; garder la même accroche que le `h1` de la landing). |
| `assets/plaquette/` | Banque d'images de la plaquette (JPEG, servis tels quels) ; `README.md` du dossier : nommage, formats, règles. Liste des fichiers proposés dans l'application : `PQ_PHOTOS` (`index.html`). |
| `functions/api/*.js` | Cloudflare Pages Functions (côté serveur, voir §7). |
| `functions/api/sync/[[path]].js`, `functions/api/sync/schema.sql` | Relais de synchronisation chiffrée (D1 seule), désactivé tant que `SYNC_ENABLED` n'est pas à `1`. |
| `prompts.js` | Méthodes d'écriture données à l'assistant IA (lettre RAPOS, règles d'humanisation, reformulation du CV). Chargé avant le script principal. Référence lisible : `docs/METHODE-LETTRE-RAPOS.md`. |
| `legal/` | Pages légales statiques : mentions légales, confidentialité, CGU, accessibilité (`config.js` = identité de l'éditeur à compléter, `legal.css` = style propre). |
| `_headers` | En-têtes de sécurité Cloudflare Pages (CSP restrictive, HSTS, X-Frame-Options…). |
| `robots.txt`, `sitemap.xml` | Référencement. |
| Hébergement | Cloudflare Pages (déploiement automatique à chaque fusion sur `main`). |

**Contraintes qui pèsent sur un redesign**

- **CSP** (`_headers`) : `default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self'; connect-src 'self' https://api.anthropic.com`. La seule destination externe autorisée est l'API d'Anthropic, utilisée **uniquement** si la personne saisit sa propre clé d'API. Aucune ressource externe (CDN, polices distantes, analytics) ne doit être ajoutée. Le JavaScript est inline : si on le sort dans des fichiers, garder `'self'`.
- **Pas de framework ni de build** aujourd'hui. Un redesign peut introduire un build, mais l'ensemble doit rester servable en statique sur Cloudflare Pages.
- **Une version publiée comme artefact claude.ai** existe (même `app/index.html` + `vendor/`) ; elle ne peut pas appeler `/api/*` (la lecture d'annonce par lien, la recherche d'entreprises et d'offres n'y fonctionnent pas, un message l'indique).
- Le HTML est **en grande partie généré en JavaScript** (`innerHTML` dans les fonctions `render…`). Les classes CSS et les `id` listés en §8 et §9 sont donc un **contrat** entre le style et le code.

### Flux de données

```
Navigateur (localStorage)  ←→  app/index.html (état + moteurs de composition)
        │                              │
        │                              ├─ /api/annonce     → page d'une offre (lecture par lien)
        │                              ├─ /api/lieu        → API Adresse (communes)
        │                              ├─ /api/sync/*      → relais de synchronisation chiffrée de bout en bout (D1, bêta ; ne voit que du texte chiffré)
        │                              ├─ /api/entreprises → API Recherche d'entreprises (data.gouv.fr)
        │                              ├─ /api/alternance  → API La bonne alternance (offres d'alternance, clé côté serveur)
        │                              ├─ /api/jobspipe    → API JobsPipe (offres tous contrats, phase de test, clé PIPE_KEY côté serveur)
        │                              └─ /api/offres      → API Offres d'emploi de France Travail (accès refusé à ce stade, voir `docs/FRANCE-TRAVAIL.md`)
        └─ Assistant IA (facultatif) : copier-coller vers claude.ai, envoi direct dans la version claude.ai, ou clé d'API personnelle vers api.anthropic.com
```

Les fonctions serveur ne reçoivent que des critères de recherche ou une URL. Elles ne stockent rien.

---

## 3. Écrans (onglets du rail)

Le rail latéral (`#rail`, boutons `.rail-item[data-tab]`) ouvre un panneau `section.panel#panel-<onglet>`. `switchTab(tab)` gère l'affichage ; `statusFor(tab)` + `refreshStatusDots()` alimentent la pastille d'état (`.status-dot[data-state]` : vide / partiel / prêt).

| N° | Onglet (`data-tab`) | Rôle | Éléments principaux |
|---|---|---|---|
| 01 | **Ma base** (`base`) | Constituer et fusionner la base de la personne | Import de CV (nom du CV + texte, case « remplacer »), listes modifiables expériences / formations / rubriques / compétences / certifications, **catégories de compétences modifiables** (menu de catégorie sur chaque pastille, renommer les catégories proposées, ajouter et supprimer les siennes), liste des CV importés, **carte de la base** (SVG radial + détail par branche, mise en évidence par profil) |
| 02 | **Mes profils** (`profils`) | Créer des profils de recherche et leur CV type | **Création d'un profil sur mesure** (nom de référence, titre sur le CV, mots-clés ; aucune condition), profils proposés d'après la base (niveau : déjà exercé / base suffisante / accessible sans expérience / pas assez d'éléments), « Viser un autre métier », éditeur par profil (titre visé, lieu, rayon, contrats, mots-clés, accroche, ton, à compléter, import de texte, **CV type** avec aperçu, ajustements, PDF) |
| 03 | **Recherche** (`recherche`) | Entreprises à démarcher (candidatures spontanées) | Profil, lieu (recherche de commune), rayon, taille, résultats avec le menu **« CV à envoyer »** (profil de la recherche par défaut, modifiable par entreprise) et « Candidature spontanée », lien page recrutement, fiche, écarter |
| 04 | **Offres** (`offres`) | Offres d'alternance (La bonne alternance) ou tous contrats (JobsPipe, test) via le sélecteur `#off-source` | Profil, lieu (recherche de commune), rayon, mots-clés (gardent les résultats qui en contiennent au moins un, filtre local), liste d'**offres** (menu **« CV à envoyer »** : le profil le plus proche de l'offre est proposé, modifiable ; correspondance avec la base, « Candidater avec cette offre » qui reprend le poste de l'offre comme titre du CV, « Voir sur La bonne alternance », écarter) et d'**entreprises qui recrutent souvent** (« Candidature spontanée »), mention de la source. `OFFRES_API_ACTIVE` masque le formulaire si la source est coupée. Une annonce issue de l'API n'est jamais envoyée à l'IA (`offreVientDeLAPI`). L'API France Travail reste refusée (voir `docs/FRANCE-TRAVAIL.md`) |
| 05 | **Annonce** (`annonce`) | Saisir ou récupérer l'annonce | Champ lien + « Récupérer l'annonce », poste, entreprise, texte, mots-clés détectés, encadré d'analyse (qui publie : direct / cabinet / intérim / ESN, entreprise finale, lieu, contrat, rémunération, profil utilisé) |
| 06 | **CV** (`cv`) | CV de la candidature en cours | Identité (nom, contacts, photo, langue FR/EN, accroche), **carte « À qui s'adresse ce CV ? »** (profil utilisé, poste ou secteur visé, entreprise visée, « Adapter tout le CV à cette cible »), titre propre à la candidature, **composition** (cases par élément, manques listés), **score ATS** avec écart gradué et séparation « dans ta base, pas sur ce CV » / « absents de ta base », suggestions, optimisation, plan d'action, **aperçu éditable avec coupures de pages et pastille de longueur** (1 à 2 pages vert, 3 jaune, 4 orange, plus rouge), PDF et PDF anonymisé |
| 07 | **Lettre** (`lettre`) | Lettre de motivation / spontanée / offre de service | Destinataire, langue, ton, affinage (boutons rapides + remarques + « Réécrire avec Claude »), voix de la personne, texte modifiable, aperçu éditable, PDF |
| 08 | **Annexe** (`annexe`) | Contenus complémentaires par catégorie de métier | Grille de catégories, suggestions, éléments, aperçu, PDF |
| 09 | **E-mail** (`email`) | Message d'envoi à coller dans la messagerie | Cinq types d'envoi (réponse à une offre, candidature spontanée, offre de service freelance, relance, remerciement), pièces jointes (CV + lettre, CV + plaquette, CV + lettre d'offre de service, CV seul, aucune) avec noms de fichiers, trois objets (60 caractères au plus), message modifiable (120 mots visés), avertissements (longueur, champs entre crochets), copie, lien « messagerie », amélioration par l'IA, **signature** (complète ou courte : intitulé, SIRET, site, rendez-vous, zone) et **bonnes pratiques** |
| 10 | **Candidatures** (`candidatures`) | Suivi | Une ligne par candidature (créée automatiquement), statut, notes, versions enregistrées, « Revenir à cette version » |
| 11 | **Freelance** (`freelance`) | Projets, propositions, offre de service et démarchage des intermédiaires | **Projets et propositions** (un projet par client ou par cible, avec cible, destinataires professionnels / particuliers / les deux et persona en texte libre ; plusieurs propositions par projet, chacune partant d'un profil/CV ou libre, avec créer, dupliquer, renommer, supprimer), **offres suggérées à cocher** (d'après les profils, le CV et le positionnement ; ajout manuel toujours possible), prestations, disponibilité, modalités, **tarif facultatif à 17 formules** (taux journalier ou horaire, à partir de, fourchette, forfait, abonnement, mission d'essai, sur devis, devis gratuit et sans engagement, premier échange offert, diagnostic offert, « X » gratuit, sans engagement, sur demande, au résultat, texte libre, aucun) avec rendu en direct, références (cases parmi les expériences), import de texte, types de structures (ESN, conseil, intérim, recrutement, portage, formation, agences, entreprises du secteur), recherche, « Lettre d'offre de service » |
| 12 | **Plaquette** (`plaquette`) | Plaquettes commerciales A4 d'une page, plusieurs par personne, avec suivi des retours | **Mes plaquettes** de la proposition active (créer, dupliquer, renommer, supprimer) ; **« Pour qui est cette plaquette ? »** (destinataires, cible et persona, repris du projet et modifiables pour un test A/B ; ils changent accroches et baselines) ; **offres de la plaquette** à cocher + suggestions ; **accroches et baselines** (3 + 3, registre vouvoiement ou tutoiement, affinage IA) ; dix modèles (Nuit, Terre, Affiche, Cartes, Étapes, Chiffres, Programme, Citation, Avant/après, Studio) et couleur d'accent ; contenu (titre, présentation, étapes, encadrés, chiffres, témoignage, avant/après, tarif, appel à l'action) ; **bandeau du bas** au choix (présentation avec photo, trois retours clients, références et garanties, questions fréquentes, aucun) ; images (téléversement ou banque `assets/plaquette/`) ; aperçu et PDF pleine page ; **envois et retours** par plaquette, **comparatif et lecture automatique** de ce qui fonctionne |
| 13 | **Entretien** (`entretien`) | Préparer et s'entraîner | **Fiche de préparation** (présentation en 60 secondes modifiable, questions à poser selon le type d'envoi et d'émetteur, points de vigilance tirés des mots de l'annonce confirmés ou absents de la base, liste à cocher, bouton vers le remerciement, copie Markdown) ; questions générées d'après l'annonce, réponses, corrigé heuristique |
| 14 | **Règles** (`regles`) | Ce que l'atelier met en avant selon la cible, principes de communication, apprentissage | **1. Ce qui passe devant** : cinq curseurs de 0 à 5 (mots de la cible, même contexte que la cible, preuves chiffrées, récence, corrections passées), mode strict, nombre d'éléments par catégorie (expériences, réalisations, compétences, formations, références freelance) ; **2. Principes de communication** : six principes de base (une idée par phrase, pas de mots flous, un fait plutôt qu'une qualité, commencer par ce qu'on a fait, des chiffres pour se projeter, parler à la cible), chacun activable, modifiable, supprimable, avec cinq types de contrôle (mots à éviter, débuts de phrase, longueur de phrase, part de chiffres, rappel libre) et ajout de principes personnels ; **3. Ce que l'atelier a appris** (corrections notées, « Oublier », « Tout oublier ») ; **4. Contrôler** le CV, la lettre et la plaquette en cours |

**Barre haute** : marque, bouton icône de thème (soleil, lune ou demi-cercle pour automatique ; un clic passe au suivant), « Assistant IA : <mode> », **« Guide »** (guide pas à pas, voir ci-dessous), « Tout effacer », « CV + Lettre (PDF) », « Télécharger le dossier complet (PDF) ».
**Barre Personne** : choisir, ajouter, renommer, supprimer une personne.
**Barre Candidature** : choisir, nommer, nouvelle, dupliquer, supprimer, **« Sauvegarde · autre appareil »** (boîte `#sync-dialog`, voir ci-dessous).
**Synchronisation (bêta, section 3 de la même boîte)** : activer (nom de l'appareil, code de récupération de 32 caractères affiché une fois et réaffichable), ajouter un appareil (**QR** valable 10 minutes : il contient le lien `/app/#rejoindre=<secret>.<empreinte>` ; scanné avec l'appareil photo du téléphone, il ouvre l'atelier prêt à rejoindre, ou avec « Scanner le QR » dans l'atelier (caméra, rien n'est envoyé) ; le nouvel appareil est **authentifié par le QR** (preuve HMAC du secret), l'appareil connecté n'a qu'à toucher « Autoriser cet appareil ». Sans caméra : **code à 8 chiffres** et **code de vérification à 6 chiffres** à comparer sur les deux écrans), rejoindre avec le code ou le QR, retrouver son espace avec le code de récupération, envoyer, **mettre à jour** (bandeau « Version plus récente » dans l'accueil, vérification à l'ouverture, au retour sur l'appli et chaque minute ; fusion sans doublon), appareils nommés et renommables, **révocation** (nouvelle clé d'espace), quitter l'espace, supprimer l'espace. Les clés sont dans IndexedDB (`atelier-sync` : `device`, `spaceKey`, `recSecret`) ; tout est effacé par « Tout effacer ».
**Sauvegarde et autre appareil** : export de la personne active ou de toutes les personnes (fichier `.atelier`, JSON version 5), mot de passe facultatif (chiffrement dans le navigateur), « Envoyer à mon téléphone » (feuille de partage du système via `navigator.share` ; le fichier est **préparé à l'avance** par `syncPrepare` pour que le partage soit appelé directement dans le geste de la personne, sans attente, car les navigateurs refusent un partage différé ; si le partage est refusé ou absent, le fichier est téléchargé et le nom de l'erreur est affiché), « Copier le texte » ; import par fichier ou texte collé, mot de passe demandé si le fichier est chiffré, **aperçu avant import** et choix par personne : ajouter, fusionner ou remplacer (la même personne est reconnue par son identifiant). Une copie n'est pas une synchronisation. Rappel dans le bandeau d'accueil après 14 jours sans sauvegarde.
**Pied de page** : liens vers la présentation, la page « Gratuit » (`/tarifs/`) et les pages légales.
**Guide pas à pas** (`#onb-dialog`, bouton « Guide » de la barre haute et carte « Nouveau ici ? » du bandeau d'accueil quand la base est vide) : 8 étapes en langage simple (ce que fait l'atelier avec le vocabulaire base, profil, candidature, score ; point de départ en trois choix ; **questionnaire « je n'ai pas de CV »** qui ajoute à la base une formation, une expérience, des compétences et des langues, sans rien inventer ; profil ; annonce ; vérification du CV avec score, écart, longueur et cible ; lettre, envoi et suivi ; utiliser son téléphone ou un autre ordinateur). Chaque étape propose un bouton qui ouvre l'onglet concerné. Il ne s'ouvre jamais tout seul.
**Bandeau d'accueil** (`#home-strip`, en haut du contenu) : « Premiers pas » (importer un CV, créer un profil, préparer une candidature ; masquable, mémorisé par personne) et alerte « N relances à faire » (« Voir », « Plus tard »). À l'ouverture, une base vide ouvre directement « Ma base ».

### Parcours principaux

1. **Première utilisation** : bouton « Guide » (ou carte « Nouveau ici ? ») → Ma base → importer un ou plusieurs CV → Mes profils → créer un profil → Annonce (coller un lien ou un texte) → CV → Lettre → PDF.
2. **Candidature spontanée** : Recherche → choisir un profil et un lieu → résultats → choisir le « CV à envoyer » de l'entreprise → « Candidature spontanée » → CV + lettre générés → suivi créé avec relance à 10 jours.
3. **Offre d'alternance** : Offres → choisir un lieu → résultats (offres et entreprises qui recrutent souvent) → « Candidater avec cette offre » ou « Candidature spontanée » → CV et lettre sur mesure. (L'API France Travail est refusée à ce stade : voir `docs/FRANCE-TRAVAIL.md`.)
4. **Freelance** : Freelance → choisir ou créer le projet (client ou cible) puis la proposition → décrire l'offre → choisir les types de structures → résultats → « Lettre d'offre de service ».
5. **Offre de service complète (freelance)** : Freelance (cocher des offres suggérées ou saisir les siennes) → Plaquette (choisir les offres, appliquer une accroche et une baseline, modèle, bandeau, images) → PDF → E-mail (type « Offre de service », CV + plaquette) → noter l'envoi dans Plaquette, puis lire ce qui fonctionne et dupliquer la meilleure plaquette pour tester une variante.
6. **Entretien obtenu** : Entretien → fiche de préparation (présentation, questions à poser, vigilance) → après l'entretien, E-mail type « Remerciement ».
7. **Enrichir la base** : n'importe quand, Ma base ou l'encart « Compléter avec un texte » d'un profil / de l'onglet Freelance → la base fusionne et tout se recalcule.

---

## 4. Modèle de données

Clé de stockage : `localStorage["atelier-candidature-v2"]` (nom historique, contenu en version 4). Autres clés : `atelier-candidature-theme` (`light`/`dark`, absent = auto), `atelier-candidature-ia-pref` (`{skip}` et, si la personne le choisit, la clé d'API facultative), `atelier-candidature-meta` (`{lastBackupAt, sync:{space, device, name, epoch, rev, lastHash, lastSentAt, ignoredRev}}` : date de la dernière sauvegarde et réglages de la synchronisation ; hors sauvegarde, effacée par « Tout effacer »), `atelier-candidature-onb` (`"1"` : le guide a déjà été ouvert ; hors sauvegarde, effacée par « Tout effacer »).

```
Stockage = { version: 4, currentPersonId, people: [ Personne ] }
Fichier de sauvegarde (version 5) = { app, version: 5, exportedAt, people: [ { id, nom, modifiedAt, data } ] }, ou enveloppe chiffrée { app, version: 5, enc: true, kdf: "PBKDF2-SHA256-250000", salt, iv, data } (AES-GCM, base 64) ; l'ancien format version 4 (une personne, sans identifiant) reste accepté. La clé d'API personnelle n'y figure jamais.

Personne = { id, nom, modifiedAt (date de la dernière modification réelle des données, sert à la fusion), _h (empreinte des données), data: {
  profil:        { nom, titre, email, tel, ville, lien, langues, atouts[], photo (data URL),
                   voix:{ description, formuleFinale, eviter },
                   freelanceProjets:[ { id, nom, cible, persona (texte libre), dest ('pro'|'particulier'|'mixte'),
                      propositions:[ { id, nom, profilId ('' = proposition libre, sans CV), services[{id,titre,description,sid?}], offre, expIds[], dispo, mode, zone,
                                       tarifType (voir FL_TARIFS), tjm (montant ou texte), showTjm,
                                       plaquettes:[ { id, nom, envois:[{id,date,dest,type,canal,note,statut}],
                                                      data:{ modele, accent, kicker, titre, accroche, etapes[], encadres[], chiffres[],
                                                             temoignage{}, avantApres{}, delai, tarif, dest, cible, persona (vides = repris du projet), cta, images[] (URL ou data URL),
                                                             band, portrait, presentation{role,texte,mode,photo}, presChiffres[], avis[],
                                                             refs{clients,garanties}, faq[], offreIds[], angle, tu } } ],
                                       plaquetteId } ] } ],
                   skillCats:[{key,label}], skillCatLabels:{clé:nom} (catégories de compétences : celles de la personne et les noms modifiés des catégories proposées),
                   regles:{ poids{pertinence,contexte,chiffres,recence,appris}, limites{exp,bulletsTop,bulletsAutres,skills,forms,refs}, strict,
                            principes[{id,titre,texte,type ('libre'|'mots'|'debuts'|'longueur'|'chiffre'),param,actif}],
                            corrections[{id,ts,cle ('exp:'|'form:'|'skill:'|'cert:'|'sec:'|'ref:' + id),label,action ('pin'|'hide'),profilId,termes[]}] },
                   freelanceActive:{ projetId, propId },     // projet et proposition ouverts
                   (ancien format : `freelance`, migré au premier appel de `flState()` en « Mon projet » / « Proposition 1 »)
                   emailCfg:{ type, pj, dest, ent, poste, hook, fort, jours, sigOn, format, sig{titre,siret,site,rdv,zone} },
                   ecartes{siren:true}, offresEcartees{id:true} },
  library:       { experiences[{id,poste,entreprise,dates,details,src[]}],   // details = une réalisation par ligne
                   formations[{id,diplome,etablissement,dates,details,src[]}],
                   competences[{id,label,cat? (clé d'une catégorie ; absente = classement automatique),src[]}],
                   certifications[{id,label,organisme,annee,src[]}],
                   sections[{id,titre,texte,src[]}],                         // texte structuré : "## sous-titre", "- puce"
                   sources[{id,label,date}],                                 // CV importés
                   lettresArchive[], annexeItems[] },
  profils:       [ { id, domaine, nom, titreVise, titresAlt[], secteur, lieu, rayon, contrats[], ton,
                     motsCles[], accroche, niveau, modes{spontanee,offres,debutant}, cvPrefs{pins{},hides{}} } ],
  candidatures:  [ { id, poste, entreprise, lien, date, statut, notes, type (offre|spontanee|service), versions[], lastSync } ],
  dossiers:      [ Dossier ], currentId } }

Dossier (une candidature en cours) = { id, titre, titreAuto, candidatureId,
  annonce:  { poste, entreprise, url, texte, keywords[{term,count,kind}], meta{lieu,contrat,salaire,date,secteur},
              emetteur{type,manual,raisons[]}, clientFinal, spontanee, service, cible, source },
  cv:       { lang, titre, resume, resumeOrig?, profilId, profilManuel, pins{}, hides{}, expOverrides{id:texte},
              compo (calculé), selectedExp[], excludedExp[], selectedForm[] },
  lettre:   { lang, ton, destinataire, disponibilite, options{court,concret}, remarques[], motivations[],
              competencesChoisies[], corps (paragraphes modifiés ou null), corpsPrev, seed },
  annexeDossier: { categorie, selectedItemIds[] },
  entretien: { questions[], reponses{}, seed, corrigeVisible, pitch, checks{texte:bool} } }
```

**Alias d'exécution** : `state.profil`, `state.library`, `state.profils`, `state.candidatures`, `state.dossiers` pointent vers la personne active ; `state.annonce`, `state.cv`, `state.lettre`, `state.annexeDossier`, `state.entretien` vers la candidature active. Changer de personne ou de candidature = réassigner ces alias puis relancer les rendus (`syncPersonUI()`, `syncDossierUI()`).

**Attention** : `flState()` renvoie la **proposition freelance active** (objet vivant de `profil.freelanceProjets`), `flProjet()` le projet actif ; changer de projet ou de proposition = `flSwitchProjet(projetId, propId)`. Les prestations, tarifs et plaquettes sont donc propres à chaque proposition. De même `emCfg()`. `pqState()`, elle, renvoie toujours le même objet `data` de la plaquette active.

`persist()` écrit tout. Elle est appelée après chaque modification.

---

## 5. Moteurs (règles métier)

| Moteur | Fonctions clés | Règle en une phrase |
|---|---|---|
| Extraction de mots-clés | `extractKeywords` | Lexique de compétences (`SKILL_DICTIONARY`) + mots fréquents du texte de l'annonce. |
| Import / nettoyage de CV | `normalizeImportLines`, `parseImportedCv`, `parseEntries` | Retire le Markdown, reconnaît les rubriques par leur titre (profil, expériences, formations, compétences, certifications, langues, services…) et découpe en entrées (poste, entreprise, dates, puces). |
| Fusion dans la base | `mergeImportIntoBase`, `findSameExperience`, `mergeLines` | Une même expérience (entreprise + poste ou année) est enrichie, pas dupliquée ; les puces proches (≥ 60 % de mots communs) ne sont pas ajoutées deux fois. |
| Composition du CV | `composeCv`, `compoDecision` | Pour chaque catégorie, score de pertinence (annonce ×2 + mots-clés du profil), sélection automatique pilotée par `profil.regles` (onglet Règles) : **avec une cible (annonce, poste visé ou profil), seuls les éléments concernés apparaissent** ; ordre = pertinence (mots de la cible) × poids + contexte de la cible (secteur) × poids + preuves chiffrées + récence + corrections apprises ; limites modifiables (par défaut 5 expériences, 5 puces pour les 2 premières puis 3, 16 compétences, 4 formations) ; les éléments non concernés ne sont gardés que pour ne pas laisser le CV vide (2 expériences, 4 compétences, 2 formations), ou en mode non strict ; sans cible : 5 expériences, 14 compétences, 4 formations, certifications et rubriques utiles, puis priorité aux choix de la personne : `cv.hides/pins` (cette candidature) > `profil.cvPrefs` > automatique. |
| Manques | `computeGaps`, `gapStar` | Dates, réalisations, chiffres, accroche, certifications, langues, contacts, mots-clés visés absents. |
| Score ATS | `atsAnalysis`, `atsOptimize`, `atsApplyMissing`, `atsApplyNote`, `atsUndoPush`, `atsUndo`, `atsRefreshAll`, `atsPlanMarkdown` | % de mots-clés de l'annonce présents dans le CV composé, **écart gradué** (faible ≥ 85 %, modéré ≥ 70 %, important ≥ 40 %, très important), **potentiel** (part atteignable avec ce que la base contient déjà), mots manquants classés par priorité (compétences, puis fréquence) et séparés en « dans ta base » et « absents de ta base » (bouton « Je le maîtrise : l'ajouter ») ; actions « faisables » (remettre une expérience, ajouter une compétence présente ailleurs dans la base, adapter l'accroche) vs « à toi » ; plan d'action Markdown ; message « trop éloigné » sous 40 %. **Appliquer en un clic** : chaque suggestion que l'atelier peut faire seul (remettre une expérience ou une compétence de la base, accroche, titre du CV aligné sur l'annonce, CV en anglais si l'annonce l'est) a son bouton `data-ats-apply` ; « Tout optimiser (N) » les applique toutes. Chaque application est précédée d'un instantané (`ATS_UNDO`, 30 au plus, en mémoire) et le bouton `#btn-ats-undo` annule le dernier changement ou le lot. Les mots absents de la base ne sont jamais ajoutés sans que la personne l'affirme (« Je le maîtrise »). |
| Synchronisation chiffrée | `AtelierSyncCore` (`newDeviceKeys`, `signedHeaders`, `encryptRev`, `decryptRev`, `wrapFor`, `unwrapFrom`, `packKeys`, `deriveRecovery`, `formatRecoveryCode`, `sas`, `pairSecret`, `secretHash`, `fingerprint`, `pairProof`, `pairLink`, `parsePairLink`, `pow`, `makeApi`) ; interface : `enable`, `push`, `check`, `pull`, `mergeIncoming`, `addDevice`, `approve`, `join`, `joinWithSecret`, `startScan`, `stopScan`, `drawQr`, `fromLink`, `recover`, `revoke`, `leave`, `destroy`, `renderCloud`, `syncStripHtml`, `syncWipeLocal` | Chiffrement de bout en bout : clé d'espace AES-GCM 256 connue des seuls appareils ; chaque révision est chiffrée (IV aléatoire, données associées `espace|époque|révision`) ; chaque appareil a une paire ECDSA (signature des requêtes) et une paire ECDH (réception de la clé, enveloppée par ECDH + HKDF) ; code de vérification à 6 chiffres dérivé des deux clés publiques et du code d'appairage (contre un intermédiaire) ; **appairage par QR** : secret de 128 bits dans la partie `#` du lien (jamais envoyée au serveur, qui n'en voit que l'empreinte), preuve HMAC-SHA256 du nouvel appareil sur ses clés publiques (le serveur ne peut pas insérer son propre appareil) et empreinte de la clé de l'appareil connecté dans le QR (le nouvel appareil détecte une clé échangée) ; révocation = nouvelle époque, nouvelle clé enveloppée pour chaque appareil restant, révision rechiffrée, anciennes révisions supprimées ; code de récupération de 160 bits qui dérive l'identifiant d'espace, la clé et la preuve ; renvoi après une mise à jour seulement si des changements locaux n'avaient pas été envoyés (pas de va-et-vient). Contenu synchronisé : toutes les personnes de l'appareil, jamais la clé d'API personnelle. Limites : la suppression d'une personne n'est pas propagée ; l'appareil révoqué garde ce qu'il avait déjà reçu ; pas d'alerte quand l'appli est fermée. |
| Règles et apprentissage | `reglesState`, `reglesDef`, `ruleCtx`, `ruleCtxScore`, `ruleTargetTerms`, `recBucket`, `learnEffect`, `learnedTag`, `logCorrection`, `logCorrectionCtx`, `ruleItemLabel`, `renderRegles`, `bindRegles`, `reglesChanged` | Chaque coche ou décoche dans la composition du CV est notée (élément, geste, profil, mots de la cible, ; le geste inverse dans les 10 minutes annule le précédent ; 300 corrections au plus). Pour une cible proche (même profil, ou au moins deux mots de la cible en commun), `learnEffect` compte les ajouts moins les retraits : le score d'ordre bouge de ±3 × poids, et à partir de 2 corrections dans le même sens (`LEARN_MIN`) l'élément est gardé ou retiré tout seul, même au-delà de la limite. L'étiquette « appris » apparaît dans la composition ; l'onglet Règles permet d'oublier. Modifier une règle recompose le CV. |
| Principes de communication | `principesDef`, `principesUnits`, `principesCheck`, `principesIA`, `findingsHtml`, `renderPrincipesCv` | Vérifie l'accroche et les réalisations du CV, les paragraphes de la lettre et le titre, l'accroche et le délai de la plaquette selon les principes actifs ; résultat dans la carte « Principes de communication » de l'onglet CV et dans « Contrôler » de l'onglet Règles. `principesIA` ajoute les principes actifs (titre, conseil, mots à éviter) à chaque message envoyé à l'IA (`iaAsk`). |
| Références freelance | `flRefsRanking`, `flTargetTerms` | Classe les expériences selon la cible et le persona du projet, les prestations de la proposition, les preuves chiffrées, la récence et les corrections passées (clé `ref:`, contexte = la proposition) ; marque « suggérée pour cette cible », bouton « Appliquer la sélection suggérée », sert aux deux références citées quand rien n'est coché. |
| Orientation du CV | `cvAdapter`, `cleanPosteTitle`, `cibleKeywords`, `renderCvOrientation` | « Adapter tout le CV à cette cible » : reprend le poste visé (nettoyé de « H/F ») comme titre, applique le profil (titre, accroche), retire si coché les cases manuelles, recalcule les mots-clés (ceux de l'annonce ou, sans texte, les mots de l'intitulé) et recompose depuis la base. Le titre (`cv.titre`) est propre à chaque candidature, `profil.titre` n'est que le titre par défaut. |
| Longueur du CV | `cvPageLayout`, `renderCvLength`, `CV_LEN`, `cutAllowed` | Simule l'export avec la même géométrie que lui (`pageGeo`, A4, marges 16 mm × 14 mm, texte resserré de 14 % au plus pour tenir en 2 pages, coupures aux fins de blocs autorisées par `cutAllowed`) : nombre de pages, repères rouges dans l'aperçu, mention « Texte resserré à N % » si besoin, pastille verte (1 à 2 pages), jaune (3), orange (4), rouge (5 et plus). Les repères ne sont jamais exportés. |
| Profils | `profilEvidence`, `profilSuggestions`, `createProfil`, `profilTodo`, `bestProfilForAnnonce` | 13 domaines avec mots-clés et codes NAF ; niveaux « exercé » (≥ 3 mots dans les expériences), « base suffisante » (≥ 3 au total), « accessible sans expérience » (domaines débutants), sinon « pas assez d'éléments ». |
| Émetteur d'annonce | `analyseEmetteur` | Direct / cabinet / intérim / ESN d'après le nom de l'entreprise et des formules du texte ; modifiable. |
| Lettres | `generateLettre` → `generateLettreParagraphs` (offre), `LETTRE_SPONTANEE`, `generateOffreServiceParagraphs` | Ouverture selon le ton et le type d'émetteur, expériences proches, réalisations, mots-clés maîtrisés, voix de la personne, clôture. Aucun fait inventé. |
| Anonymisation | `anonymizedCvElement`, `scrubForAI` | Retire nom, contacts, photo, liens ; options pour masquer employeurs et établissements. |
| Export PDF | `buildPdfFromSections`, `PAGE`, `pageGeo`, `fitPdfClone`, `makePdfClone`, `pdfBreaks`, `pdfZones`, `cutAllowed`, `addCanvasAsPages`, `pickPageCut`, `canvasBandBlank` | Recompose le document hors écran à la largeur du texte de l'aperçu (`pageGeo().cw`, 673 px), resserre pour tenir en 2 pages (CV) / 1 page (lettre) en élargissant la composition par pas de 8 px, 14 % au plus : **les marges ne bougent jamais** (`PAGE` : 16 mm à gauche et à droite, 14 mm en haut et en bas, source unique de l'aperçu et de l'export). **Coupures de page** : jamais au milieu d'une ligne, jamais dans une expérience ou un paragraphe de moins de 6 lignes, jamais à moins de 2 lignes du début ou de la fin d'un bloc (veuves et orphelines), jamais entre un titre de rubrique et les 2 lignes qui le suivent (`pdfZones` et `cutAllowed`). Les fins de bloc mesurées dans le DOM sont vérifiées sur l'image réellement rendue (bande de pixels blanche) ; à défaut, coupure au blanc autorisé le plus proche, puis en dernier recours à tout blanc. Marge de sécurité de 1,5 % de la hauteur utile. |
| Assistant IA | `iaAsk`, `iaByok`, `iaByokActive`, `iaReformulerCV`, `btn-affiner-ia` | Message sans nom ni coordonnées ni noms d'employeurs ; trois modes dans cet ordre : direct (version claude.ai), **clé d'API personnelle** (facultative : `POST https://api.anthropic.com/v1/messages` depuis le navigateur, en-têtes `x-api-key`, `anthropic-version`, `anthropic-dangerous-direct-browser-access`, modèle au choix Haiku 5.5 ou Sonnet 5.5, aperçu avant envoi), ou copier-coller ; la clé est stockée dans `localStorage["atelier-candidature-ia-pref"]` (`byok:{on,key,model}`), hors sauvegarde, supprimée par « Tout effacer » ; une annonce issue de l'API France Travail n'est jamais envoyée, quel que soit le mode ; règles de `prompts.js` envoyées à chaque demande ; réponse `{paragraphs, remarques}`. |
| Projets et propositions | `flRoot`, `flProjet`, `flState`, `flPropDef`, `flSwitchProjet`, `flNewPropositionIn`, `renderFlProjets`, `flTitre`, `FL_TARIFS`, `flTarifTexte`, `pqDest`, `pqCible`, `pqPersona`, `renderPqCible` | Une personne a des projets ; un projet a des propositions ; la proposition active est ce que lisent la lettre d'offre de service, l'e-mail et les plaquettes. Le titre professionnel vient du profil de la proposition (`flTitre`). Les suggestions d'offres pèsent +6 pour le domaine du profil de la proposition. Le tarif est rendu par `flTarifTexte` (vide si non affiché). Accroches : pour des particuliers, formulations de proximité et devis clair avant de commencer ; l'IA reçoit destinataires, cible et persona. |
| Offres suggérées | `FL_OFFRES`, `flSuggestions`, `flAddSuggestion`, `flRemoveSuggestion`, `renderFlSuggest` | Catalogue de 13 domaines (2 à 4 offres chacun : intitulé, description, accroche bénéfice, accroche problème, baseline). Les trois domaines les mieux classés d'après `profilEvidence` (profils existants +3) alimentent la liste ; cocher ajoute une prestation, décocher la retire. |
| Plaquette | `PQ_MODELES`, `PQ_RENDER`, `pqData`, `pqHtml`, `pqBand`, `pqFit`, `renderPlaquette` | Un gabarit HTML/CSS par modèle (794 × 1123 px), rempli depuis la base et la plaquette active ; détails ci-dessous. |
| Accroches | `pqComputePropos`, `pqTu`, `pqPropAI` | Trois accroches (bénéfice, problème puis solution, interlocuteur unique) et jusqu'à cinq baselines, tirées des offres retenues ; aucun chiffre inventé ; tutoiement par conversion d'une liste fermée de formulations ; affinage IA possible. |
| Retours et statistiques | `pqStats`, `pqInsights`, `renderPqSuivi` | Réponses, rendez-vous, missions par plaquette ; comparaisons par structure, canal et offre (seuil de 3 envois) ; « prochain test » proposé. |
| E-mail | `emBuild`, `emSignature`, `emKeywords`, `emAI` | Gabarits par type d'envoi en vouvoiement, mots de l'annonce confirmés par la base, une seule demande, signature adaptée au freelance. |
| Fiche d'entretien | `entPitch`, `entFiche`, `renderEntretienFiche` | Présentation en 60 secondes, questions à poser selon le contexte (offre, intermédiaire, freelance), vigilance par mots-clés confirmés ou absents de la base. |
| Contrôle de style | `styleReport`, `renderStyleCheck` | Port JavaScript de l'analyseur d'humanisation : formules typiques, contrastes, tirets, rythme, débuts répétés, triades, paragraphes uniformes ; score estimé /100, longueur 150 à 250 mots, noms d'employeurs cités ; bouton « Corriger ces points avec Claude ». |

### Plaquette : fonctionnement détaillé

- **Modèles** : `.pq-t1` à `.pq-t10`, tous en 794 × 1123 px. Le HTML est produit par `PQ_RENDER[tN](D)` ; `pqHtml(key, D)` pose `--accent`, `--on` (texte lisible sur l'accent) et la classe `pq-hasband` quand un bandeau est actif. Les ajustements par modèle avec bandeau sont dans les règles `.pq-hasband.pq-tN`.
- **Bandeau du bas** : `pqBand(D)`, appelé par `pqFoot(D)`. Quatre contenus : présentation (photo facultative, texte et/ou chiffres), trois retours clients, références et garanties, trois questions. Position absolue au-dessus du pied (sauf modèle 3, où il est dans le bloc bas).
- **Anti-chevauchement** : `pqFit(root)` enveloppe le contenu du haut dans `.pq-main` et le réduit (jamais sous 55 %) pour qu'il reste au-dessus du bandeau. À appeler après chaque insertion d'une plaquette dans le DOM (aperçu, vignettes, clone d'export).
- **Photo du bandeau** : `q.portrait` (plaquette), sinon `profil.photo` (CV), sinon portrait d'exemple `PQ_PORTRAIT_PH` (`assets/plaquette/p-a.jpg`), affiché **à l'écran seulement** (classe `pq-ph-photo`, attribut `data-pq-placeholder`). À l'export, ces éléments sont retirés : pas de cadre vide, texte aligné à gauche. Ne jamais exporter ce portrait.
- **Export** : clone hors écran, retrait de `.pq-ph`, `.pq-gap`, `.pq-ph-photo`, `[data-pq-placeholder]`, `pqFit`, capture `html2canvas` (échelle 2), image pleine page dans un PDF A4.
- **Banque d'images** : fichiers dans `assets/plaquette/`, déclarés dans `PQ_PHOTOS` (`id`, `nom`, `modeles[]`, `imgs[]`). Cliquer une photo remplace `images` (1 à 3 emplacements). Voir le `README.md` du dossier pour le nommage et les formats (3:4, 4:5, 16:10, 16:9, 1:1).
- **Plusieurs plaquettes** : `pqPlaquettes()` (reprend l'ancienne plaquette unique `freelance.plaquette`), `pqCurrent()`, `pqNormData()`. Chaque plaquette a ses offres (`offreIds`, vide = toutes), son accroche, son registre et ses envois.
- **Blocs vides** : omis du PDF ; à l'écran, étoile rouge (`.pq-gap`) ou texte pâle (`.pq-ph`).

### E-mail et fiche d'entretien

- Réglages dans `profil.emailCfg` (par personne). Le type d'envoi est automatique d'après l'annonce (`service` = offre de service, `spontanee`, sinon offre) et peut être forcé. `emFiles()` donne les noms de fichiers cohérents avec les exports PDF.
- L'objet est tronqué à 60 caractères ; le corps est un texte brut modifiable ; la phrase « stop » est ajoutée aux démarchages freelance (bonne pratique de prospection B2B).
- La fiche d'entretien stocke `entretien.pitch` (présentation modifiée) et `entretien.checks` (cases cochées). Le bouton « Rédiger le remerciement » règle `emailCfg.type = "merci"` et ouvre l'onglet E-mail.

---

## 6. Fonctions serveur (`functions/api/`)

| Route | Paramètres | Renvoie | Données transmises |
|---|---|---|---|
| `/api/annonce` | `url` | Titre, entreprise, lieu, contrat, salaire, description (JSON-LD `JobPosting`, sinon texte de la page) ; refuse les adresses internes ; échec clair si le site bloque | L'URL |
| `/api/sync/*` | `ping` (GET, sans erreur HTTP : `enabled`), `space` (création, preuve de travail 14 bits), `pair/start` (`codeHash` et `secretHash`), `pair/join` (`codeHash` ou `secretHash`, `proof`), `pair/poll`, `pair/:id`, `pair/approve`, `pair/deny`, `head`, `key`, `rev` (PUT avec `If-Match`, 8 Mo au plus, une écriture par 5 s, 5 révisions conservées) et `rev/:n` ou `rev/head` (GET), `device/:id` (PUT renommer), `device/self` (DELETE quitter), `revoke` (nouvelle époque et nouvelle clé), `recover`, `space` (DELETE) | Octets chiffrés par les appareils, clés publiques, noms d'appareils chiffrés ; requêtes signées (ECDSA P-256) ; le serveur ne voit ni contenu, ni clé d'espace. Liaison `SYNC_DB` (D1), variable `SYNC_ENABLED = 1` ; les révisions chiffrées sont découpées en morceaux de 1 Mo (table `chunks`, variable facultative `SYNC_CHUNK_BYTES`), écrites dans le même lot que la ligne `revisions`. |
| `/api/lieu` | `q` | Communes (libellé, code postal, code INSEE, département, latitude, longitude) | Le nom saisi (API Adresse) |
| `/api/entreprises` | `naf`, `lat`/`lon`/`radius` ou `dep`, `taille`, `page` | 20 entreprises actives (nom, activité, effectif, ville, fiche) | Secteur, zone, taille (API Recherche d'entreprises) |
| `/api/jobspipe` | `q` (mots-clés séparés par des virgules, 5 au plus), `ville` (facultatif), `jours` (1 à 90, défaut 30) | Offres tous contrats normalisées, 7 au plus (les plus récentes, pour limiter les crédits) (`results[]` mêmes champs que `/api/alternance`, `source: "jobspipe"`, `salaire`) et `creditsRestants` ; cache 15 min ; coupé si `PIPE_KEY` absente ou `JOBSPIPE_OFF = 1` | Mots-clés et commune (API JobsPipe, variable `PIPE_KEY`) ; phase de test : une clé unique, plan gratuit de 1 000 crédits |
| `/api/alternance` | `lat`, `lon`, `radius` (5 à 100 km, défaut 30) | Offres d'alternance et entreprises à fort potentiel d'embauche normalisées (`results[]` : `id`, `intitule`, `entreprise`, `lieu`, `contrat`, `duree`, `debut`, `date`, `description`, `url`, `source`, `rome` ; `recruiters[]` : `nom`, `ville`, `cp`, `nafCode`, `nafLabel`, `siret`, `url`) ; cache 10 min | Coordonnées de la commune et rayon (API La bonne alternance, variable `BONNE_ALTERNANCE_KEY`) |
| `/api/offres` | `q`, `commune`, `distance`, `contrat`, `experience`, `depuis`, `page` | 20 offres normalisées | Critères de recherche (API France Travail ; variables `FT_CLIENT_ID`, `FT_CLIENT_SECRET`, `FT_SCOPE` facultatif) |
| `/api/ft-diagnostic` | `probe`, `scope`, `path` | Diagnostic des accès France Travail ; **inactif** tant que la variable `FT_DIAG` n'existe pas (à supprimer du dépôt si inutile) | — |

---

## 7. Design actuel

### Identité

Sobre, éditorial, papier et encre, accent bleu nuit, laiton comme second accent. L'utilisateur a jugé le rendu **« austère, pas assez grand public »** et prépare une référence visuelle : tout est à rouvrir.

### Jetons (variables CSS, `:root`)

Couleurs (clair → sombre) : `--bg`, `--surface`, `--surface-2`, `--border`, `--border-strong`, `--ink-900/600/400`, `--accent` `#2E4C82` (sombre `#8CA9DE`), `--accent-ink`, `--accent-soft`, `--on-accent`, `--brass`, `--brass-soft`, `--success`, `--caution`, `--danger` (+ variantes `-soft`), `--shadow`, `--radius: 10px`.
Polices : `--font-display` Newsreader (titres), `--font-body` Public Sans (texte), `--font-mono` IBM Plex Mono (étiquettes, puces, chiffres). Les plaquettes ajoutent Space Grotesk (500, 700) et Bebas Neue, auto-hébergées comme les autres.
Thème : clair / sombre / auto, bouton icône `#btn-theme` qui fait défiler les trois (`prefers-color-scheme`, attribut `data-theme` sur `<html>`, préférence mémorisée).

### Composants CSS existants

`.app` (grille : barre haute, barre personne, barre candidature, rail + contenu), `.topbar`, `.dossier-bar` (barres Personne / Candidature), `.rail` / `.rail-item` / `.status-dot`, `.workspace`, `.panel` / `.panel-head`, `.split` / `.controls-col` / `.preview-frame` / `.preview-toolbar` (colonne de réglages + aperçu), `.card`, `.exp-block` / `.exp-block-head` (bloc d'édition d'un élément), `.field` / `.row2`, `.btn` (`-primary`, `-ghost`, `-sm`), `.icon-btn`, `.chip` / `.chips` (étiquettes ; `.suggest` = pointillé), `.segmented` (bascule), `.tier-pill` (`success`/`caution`/`danger`), `.gauge-wrap` / `.gauge-num` (score ATS), `.ats-list`, `.eyebrow`, `.hint`, `.empty-note`, `.toolbar-row`, `.download-status`, `.cat-card` / `.category-grid` (annexe), `.ref-panel`, `.app-footer`, documents : `.paper` + `.cv-doc` / `.lettre-doc` / `.annexe-doc` (voir contrainte PDF ci-dessous).


### Navigation mobile (≤ 860 px)

- **Barre du bas** (`#bottom-nav`) : 4 groupes, Préparer (Ma base, Mes profils), Chercher (Recherche, Offres, Freelance, Plaquette), Candidater (Annonce, CV, Lettre, Annexe, E-mail), Suivi (Candidatures, Entretien). Pastille sur Suivi quand une relance est due.
- **Bande d'onglets du haut** (`#rail`, collante) : n'affiche que les onglets du groupe actif (`body[data-group]`, attribut `data-group` sur chaque `.rail-item`). Le dernier onglet visité de chaque groupe est mémorisé (`lastTabByGroup`).
- **Bouton Menu** (`#btn-menu`) : déplie les réglages d'interface, les barres Personne et Candidature, les exports (`body.menu-open`). Le titre de la candidature en cours s'affiche sous la marque (`#mobile-title`).
- **Réglages / Aperçu** : sur les écrans à deux colonnes (`.panel-doc` : Ma base, CV, Lettre, Annexe, E-mail, Plaquette), une bascule `.mobile-switch` montre une colonne à la fois (`data-view`).
- Champs à 16 px (évite le zoom iOS), cibles tactiles d'au moins 44 px, `viewport-fit=cover` et marge de sécurité en bas (`env(safe-area-inset-bottom)`).

### Responsive et accessibilité (état)

Points de rupture : 960 px, 860 px (navigation mobile, voir ci-dessus), 520 px. `prefers-reduced-motion` respecté. Contrastes vérifiés AA (clair et sombre). Boutons-icônes avec nom accessible, pastilles d'état avec alternative, lien d'évitement sur les pages légales. Non fait : audit RGAA complet, PDF non balisés, éditeurs `contenteditable` non testés avec tous les lecteurs d'écran.

### Contrainte forte : les documents (CV, lettre) et le PDF

- Les aperçus `.cv-doc` / `.lettre-doc` / `.annexe-doc` sont **la source du PDF** : le PDF est une image de ce rendu, recomposée à la largeur du texte de l'aperçu par `makePdfClone`. L'aperçu est une **feuille A4 à l'échelle** (`.paper.sheet`, 794 px, marges 16 mm × 14 mm, réduite par `transform: scale` dans `.sheet-fit` par `fitSheets` ; sous 560 px de colonne il redevient fluide) : mêmes marges et mêmes retours à la ligne que l'export. Retours à la ligne : `text-wrap: pretty` (pas de mot isolé), `balance` sur titres et intitulés, `hyphens: auto` selon `lang` (`fr`/`en` posé par `renderCVPreview` et `renderLettrePreview`), `orphans`/`widows` à 2, dates insécables (`nowrap`), coordonnées en flex sans séparateur. Le CV reste lisible à ≈ 9–10 pt une fois imprimé.
- Un redesign de l'**interface** peut être libre ; un redesign des **documents** doit rester sobre, monochrome (couleurs sûres à l'impression), texte réel (pas d'images de texte), structure ATS (titres de rubriques standard, compétences en texte, pas de colonnes ni de tableaux).
- À l'écran seulement : `.gap-star`, `.gap-note`, `[contenteditable]` (survol/focus). Ils sont retirés au moment du PDF.

---

## 8. Contrat entre le HTML et le JavaScript : identifiants

Les `id` ci-dessous sont lus par le script. **Ne pas les renommer sans adapter le code.** Les attributs `data-*` générés dynamiquement (`data-tab`, `data-pin`, `data-edit="type:id:champ"`, `data-create-profil`, `data-branch`, `data-fl-*`, `data-off-*`, etc.) sont aussi des points d'accroche.

**Barre haute, sélecteurs personne/candidature, dialogues, rail, pied de page**

`#sync-cloud`, `#sy-qr`, `#sy-video`, `#sy-qrname`, `[data-sy="scan"]`, `[data-sy="scanstop"]`, `[data-sy="joinqr"]`, `[data-sy]`, `[data-sy-name]`, `[data-sy-revoke]`, `[data-sy-pull]`, `[data-sy-ignore]`, `#sy-name`, `#sy-code`, `#sy-jname`, `#sy-rec`, `#btn-sync`, `#sync-dialog`, `[name="sync-scope"]`, `#sync-pass`, `#sync-share`, `#sync-download`, `#sync-copy`, `#sync-status`, `#sync-file`, `#sync-paste`, `#sync-import-pass`, `#sync-read`, `#sync-preview`, `[data-sync-act]`, `#sync-apply`, `#sync-close`, `[data-home-sync]`, `[data-onb-sync]`, `#panel-regles`, `#rg-poids`, `[data-rg-poids]`, `#rg-strict`, `#rg-limites`, `[data-rg-lim]`, `#rg-reset-poids`, `#rg-principes`, `[data-rg-pa]`, `[data-rg-pf]`, `[data-rg-del]`, `#rg-add`, `#rg-reset-principes`, `#rg-appris`, `[data-rg-forget]`, `#rg-forget-all`, `#rg-check`, `#rg-check-out`, `#card-principes`, `#cv-principes`, `#btn-fl-refs-auto`, `#btn-onb`, `#onb-dialog`, `#onb-progress`, `#onb-title`, `#onb-body`, `#onb-prev`, `#onb-next`, `#onb-close`, `#onb-add`, `#onb-add-status`, `#onb-form-dip`, `#onb-form-etab`, `#onb-exp-poste`, `#onb-exp-lieu`, `#onb-exp-det`, `#onb-comp`, `#onb-lang`, `[data-onb-go]`, `[data-onb-step]`, `[data-home-guide]`, `#ia-dialog`, `#ia-mode-line`, `#ia-byok-on`, `#ia-key`, `#ia-model`, `#ia-key-test`, `#ia-key-clear`, `#ia-key-status`, `#ia-skip`, `#ia-save`, `#ia-paste`, `#ia-paste-what`, `#ia-paste-prompt`, `#ia-paste-copy`, `#ia-paste-copied`, `#ia-paste-answer`, `#ia-paste-error`, `#ia-paste-cancel`, `#ia-paste-ok`, `#ia-confirm`, `#ia-confirm-what`, `#ia-confirm-text`, `#ia-confirm-no`, `#ia-confirm-yes`, `#app`, `#mobile-title`, `#btn-menu`, `#app-menu`, `#btn-theme`, `#theme-icon`, `#theme-label`, `#btn-ia-settings`, `#ia-state`, `#btn-reset`, `#btn-export-cv-lettre`, `#btn-export-all`, `#person-bar`, `#person-select`, `#btn-new-person`, `#btn-rename-person`, `#btn-del-person`, `#dossier-bar`, `#dossier-select`, `#dossier-title`, `#btn-new-dossier`, `#btn-dup-dossier`, `#btn-del-dossier`, `#btn-backup`, `#btn-restore`, `#restore-file`, `#export-cv-lettre-status`, `#export-all-status`, `#bottom-nav`, `#bn-dot-suivi`, `#rail`, `#dot-base`, `#dot-profils`, `#dot-recherche`, `#dot-offres`, `#dot-annonce`, `#dot-cv`, `#dot-lettre`, `#dot-annexe`, `#dot-email`, `#dot-candidatures`, `#dot-freelance`, `#dot-plaquette`, `#dot-entretien`, `#home-strip`

**panel-base**

`#panel-base`, `#skill-cats-box`, `#skill-cats-editor`, `[data-skcat]`, `[data-skcat-del]`, `#skill-cat-new`, `#btn-skill-cat-add`, `select.skill-cat`, `#cv-import-label`, `#cv-import-text`, `#btn-import-cv`, `#cv-import-replace`, `#cv-import-status`, `#btn-add-exp`, `#exp-list`, `#btn-add-formation`, `#formation-list`, `#btn-add-section`, `#section-list`, `#cv-skill-input`, `#btn-add-skill`, `#cv-skill-chips`, `#cv-skill-suggest`, `#btn-add-cert`, `#cert-list`, `#sources-list`, `#base-map-card`, `#map-profil`, `#base-map`, `#base-map-detail`

**panel-profils**

`#pf-ref`, `#pf-titre`, `#pf-mots`, `#btn-pf-create`, `#pf-status`, `#panel-profils`, `#profils-suggestions`, `#viser-metier`, `#btn-viser-metier`, `#viser-result`, `#profils-list`

**panel-recherche**

`#panel-recherche`, `#rech-profil`, `#rech-taille`, `#rech-lieu`, `#btn-rech-lieu`, `#rech-lieu-list`, `#rech-rayon`, `#btn-rech-go`, `#rech-status`, `#rech-results`, `#rech-more`

**panel-offres**

`#panel-offres`, `#off-unavailable`, `#btn-off-to-annonce`, `#btn-off-to-recherche`, `#off-form-card`, `#off-profil`, `#off-q`, `#off-exp-note`, `#off-lieu`, `#btn-off-lieu`, `#off-lieu-list`, `#off-dist`, `#btn-off-go`, `#off-status`, `#off-results`, `#off-recruiters`, `#off-more`, `#off-attrib`

**panel-annonce**

`#panel-annonce`, `#an-poste`, `#an-entreprise`, `#an-url`, `#btn-fetch-annonce`, `#fetch-status`, `#an-texte`, `#an-keywords`, `#an-emetteur`, `#an-emetteur-why`, `#an-profil-field`, `#an-profil`, `#an-client-field`, `#an-client`, `#an-lieu`, `#an-contrat`, `#an-salaire`

**panel-cv**

`#panel-cv`, `[data-cvprof]` (menu « CV à envoyer » de chaque carte de Recherche et d'Offres), `#card-cible`, `#cv-orientation`, `#cv-cible-poste`, `#cv-cible-ent`, `#cv-titre-annonce`, `#cv-reset-pins`, `#btn-cv-adapter`, `#cv-adapt-status`, `#cv-length`, `[data-ats-own]`, `#cv-nom`, `#cv-titre`, `#cv-email`, `#cv-tel`, `#cv-ville`, `#cv-lien`, `#cv-resume`, `#btn-resume-auto`, `#resume-auto-status`, `#cv-langues`, `#prof-atouts-input`, `#btn-add-atout`, `#prof-atouts-chips`, `#prof-photo-thumb-wrap`, `#prof-photo-input`, `#lang-segmented`, `#card-compo`, `#compo-intro`, `#btn-compo-regen`, `#btn-compo-reset`, `#btn-ia-cv`, `#btn-ia-cv-undo`, `#ia-cv-status`, `#compo-gaps`, `#compo-lists`, `#ats-score`, `#ats-tier`, `#ats-missing`, `#ats-panel`, `#btn-ats-optimize`, `#btn-ats-plan`, `#btn-ats-plan-copy`, `#ats-result`, `#ats-suggestions`, `#btn-print-cv`, `#btn-print-cv-anon`, `#anon-mask-employers`, `#anon-mask-schools`, `#cv-preview`, `#cv-download-status`

**panel-lettre**

`#panel-lettre`, `#l-destinataire`, `#lettre-lang-segmented`, `#tone-segmented`, `#card-affiner`, `#affiner-chips`, `#affiner-input`, `#btn-affiner-add`, `#affiner-remarques`, `#btn-affiner-ia`, `#btn-affiner-go`, `#btn-affiner-undo`, `#affiner-status`, `#style-check`, `#card-voix`, `#voix-description`, `#voix-eviter`, `#voix-formule`, `#lettre-texte`, `#question-bank`, `#motiv-list`, `#btn-add-motiv`, `#l-skill-suggest`, `#l-skill-chosen`, `#l-disponibilite`, `#btn-add-archive`, `#archive-list`, `#btn-analyser-patterns`, `#patterns-result`, `#lettre-reference`, `#reference-list`, `#btn-reroll`, `#lettre-edit-note`, `#btn-print-lettre`, `#lettre-preview`, `#lettre-download-status`

**panel-annexe**

`#panel-annexe`, `#cat-grid`, `#annexe-suggest`, `#btn-add-annexe-item`, `#annexe-items-list`, `#btn-print-annexe`, `#annexe-preview`, `#annexe-download-status`

**panel-email**

`#panel-email`, `#em-type`, `#em-pj`, `#em-dest`, `#em-ent`, `#em-poste`, `#em-jours`, `#em-hook`, `#em-fort`, `#em-sigon`, `#sg-titre`, `#sg-siret`, `#sg-site`, `#sg-rdv`, `#sg-zone`, `#sg-format`, `#sg-out`, `#btn-sg-copy`, `#sg-hint`, `#btn-em-copyall`, `#em-out`, `#em-tips`

**panel-candidatures**

`#panel-candidatures`, `#btn-save-current-candidature`, `#btn-add-candidature`, `#candidatures-summary`, `#relances-due`, `#candidatures-list`

**panel-freelance**

`#panel-freelance`, `#fl-projets-card`, `#fl-projet-sel`, `#fl-projet-nom`, `#fl-projet-cible`, `#fl-projet-dest`, `#fl-projet-persona`, `#btn-fl-projet-add`, `#btn-fl-projet-del`, `#fl-prop-sel`, `#fl-prop-nom`, `#fl-prop-profil`, `#btn-fl-prop-add`, `#btn-fl-prop-dup`, `#btn-fl-prop-del`, `#fl-tarif-type`, `#fl-tarif-preview`, `#pq-dest`, `#pq-cible`, `#pq-persona`, `#pq-pour-hint`, `#fl-suggest`, `#fl-services`, `#btn-fl-add`, `#fl-offre`, `#btn-fl-offre-gen`, `#fl-dispo`, `#fl-mode`, `#fl-zone`, `#fl-tjm`, `#fl-showtjm`, `#fl-refs`, `#fl-import`, `#btn-fl-import`, `#fl-import-status`, `#fl-profil`, `#fl-taille`, `#fl-cibles`, `#fl-lieu`, `#btn-fl-lieu`, `#fl-lieu-list`, `#fl-rayon`, `#btn-fl-go`, `#fl-status`, `#fl-results`, `#fl-more`

**panel-plaquette**

`#panel-plaquette`, `#pq-controls`, `#pq-select`, `#pq-nom`, `#btn-pq-new`, `#btn-pq-dup`, `#btn-pq-del`, `#pq-offres`, `#pq-accroches`, `#pq-grid`, `#pq-accent`, `#pq-accent-reset`, `#btn-pq-fill`, `#pq-form`, `#btn-pq-pdf`, `#pq-stage`, `#pq-status`, `#pq-suivi`

**panel-entretien**

`#panel-entretien`, `#entretien-fiche`, `#btn-generer-questions`, `#btn-voir-corrige`, `#entretien-questions`, `#entretien-corrige`

Les identifiants des éléments générés en JavaScript (listes d'expériences, de formations, de compétences, de résultats…) sont construits à l'exécution (`data-*`) ; voir les fonctions `render…` correspondantes.

---

## 9. Points d'attention UX connus (pour votre refonte)

1. **Densité** : les onglets de réglages (Ma base, CV, Lettre) sont de longues colonnes de cartes. Une navigation interne (sections repliables, étapes) aiderait.
2. **Treize onglets** dans le rail : regrouper (Préparer : base et profils ; Chercher : recherche, offres, freelance, plaquette ; Candidater : annonce, CV, lettre, annexe, e-mail ; Suivre : candidatures, entretien) est une piste évidente.
3. **Parcours de démarrage** : aucun assistant « première fois ». Un écran d'accueil guidant import → profil → première candidature manque.
4. **Aperçu et réglages** : sur mobile, l'aperçu se retrouve sous une longue colonne ; prévoir un basculement réglages / aperçu.
5. **Barres Personne et Candidature** : très présentes alors que beaucoup d'utilisateurs n'ont qu'une personne ; elles pourraient se replier.
6. **Composition du CV** : liste de cases dense ; l'idée (cocher / décocher, voir ce qui est automatique) est bonne mais à rendre plus visuelle (par exemple glisser, pastilles « auto / choisi »).
7. **Carte de la base** : première version (SVG radial + liste) ; à rendre plus lisible et plus interactive.
8. **Astérisques de manque** : rouges, discrets ; prévoir un vrai état « à compléter » cliquable qui amène à l'élément concerné.
9. **Messages d'état** : beaucoup de `<p class="hint">` en texte brut ; un système de notifications (succès, avertissement, erreur) harmoniserait.
10. **Dialogues** : `<dialog>` natifs sans style commun (assistant IA, copier-coller, confirmation).
11. **Libellés** : tutoiement partout, vocabulaire « base », « profil », « candidature (dossier) » à clarifier pour un public grand public.

---

## 10. Lancer et tester en local

L'application est statique : n'importe quel serveur de fichiers suffit pour tout sauf `/api/*`.

```bash
python3 -m http.server 8080      # landing : http://localhost:8080/ · application : http://localhost:8080/app/
```

Pour les routes `/api/*`, utiliser `npx wrangler pages dev .` (Cloudflare) ou déployer sur Cloudflare Pages. Les variables `FT_*` ne sont nécessaires que pour `/api/offres`.

Tests : scripts Playwright ad hoc utilisés pendant le développement (non versionnés) ; le comportement testé couvre : import et fusion de CV, composition, ATS, anonymisation, PDF (≤ 2 pages), lettres (offre, spontanée, offre de service), recherche d'entreprises, offres (simulées), pages légales, absence de requête vers un domaine externe, absence d'erreur console.

---

## 11. Index des fonctions JavaScript

Numéros de ligne omis (ils changent) : chercher le nom dans `app/index.html`. Regroupées par module, dans l'ordre du fichier.

**SOCLE PARTAGÉ**

`esc`, `stripAccents`, `norm`, `icon`, `uid`, `djb2`, `mulberry32`, `pick`, `shuffle`, `escapeRegex`, `termRegex`, `countTerm`, `debounce`, `scoreAgainstKeywords`, `orderedList`, `fileSafe`, `extractKeywords`, `defaultState`, `makeDossier`, `normDossier`, `normPersonData`, `currentPerson`, `loadPerson`, `currentDossier`, `activateDossier`, `dossierAutoTitle`, `syncCandidatureTracking`, `syncCurrentDossier`, `persist`, `statusFor`, `refreshStatusDots`, `switchTab`, `saveFileEverywhere`, `addCanvasAsPages`, `pdfLibsReady`, `makePdfClone`, `pdfBreaks`, `fitPdfClone`, `buildPdfFromSections`, `wireExportButton`

**THÈME (clair / sombre / auto)**

`getThemeChoice`, `applyTheme`

**MODULE ANNONCE**

`renderKeywordChips`, `guessAnnonceMeta`, `reanalyzeAnnonce`

**MODULE CV (bibliothèque + auto-composition)**

`refreshCVStatus`, `skillCats`, `skillCat`, `renderSkillCatsEditor`, `atsTier`, `variantsOf`, `hasTerm`, `ownMaterialText`, `annonceLooksEnglish`, `atsAnalysis`, `computeATS`, `renderATS`, `atsOptimize`, `atsApplyMissing`, `atsApplyNote`, `atsUndoPush`, `atsUndo`, `atsRefreshAll`, `atsPlanMarkdown`, `renderExpList`, `renderFormList`, `addSkillRaw`, `addSkill`, `yearOfToken`, `isPlausibleYear`, `detectDateInLine`, `stripImportBullet`, `splitTitleLine`, `isLikelySkillLine`, `isFormationBlock`, `cleanTitleLine`, `parseImportedCvLegacy`, `importSectionKey`, `stripInlineMarkdown`, `normalizeImportLines`, `isHeadingLine`, `splitListItems`, `toStructuredText`, `parseEntries`, `parseImportedCv`, `doImportCv`, `renderSkillChips`, `renderSkillSuggestions`, `addAtout`, `renderAtoutsChips`, `renderPhotoThumb`, `structuredToHtml`, `htmlToStructured`, `renderSectionsList`, `initPreviewEditing`, `renderCVPreview`, `cvHtml`, `anonymizedCvElement`, `initCVModule`

**MODULE LETTRE**

`renderQuestionBank`, `addMotivFromQuestion`, `renderMotivList`, `toggleLettreCompetence`, `renderLettreSkillSuggestions`, `renderArchiveList`, `renderReferencePanel`, `analyserPatterns`, `expDetails`, `lowerFirst`, `trimEnd`, `displayTerm`, `humanList`, `cleanLetterText`, `datesFr`, `pickProjects`, `generateLettre`, `generateLettreParagraphs`, `renderLettrePreview`

**MODULE ANNEXE (bibliothèque de contenus)**

`renderAnnexeCategoryGrid`, `currentAnnexeCategory`, `renderAnnexeSuggestions`, `renderAnnexeItemsList`, `renderAnnexePreview`

**MODULE CANDIDATURES (suivi local des annonces postulées)**

`candidatureStatutMeta`, `todayISO`, `renderCandidaturesSummary`, `renderCandidaturesList`, `versionsBlockHtml`, `saveVersion`, `restoreVersion`

**MODULE ENTRETIEN (entraînement local, corrigé heuristique)**

`genererQuestionsEntretien`, `renderEntretienQuestions`, `renderEntretienCorrige`

**RÉCUPÉRATION D'UNE ANNONCE PAR SON LIEN + ANALYSE DE L'ÉMETTEUR**

`analyseEmetteur`, `renderAnalyseCard`, `runEmetteurAnalysis`, `fetchAnnonce`

**MES PROFILS DE RECHERCHE**

`profilBaseSources`, `profilEvidence`, `profilSuggestions`, `profilAccroche`, `profilTodo`, `createProfil`, `profilNiveauPill`, `renderProfils`, `renderProfilsList`, `newDossierWithProfil`, `currentProfil`, `profilKeywords`, `applyProfilToDossier`, `bestProfilForAnnonce`, `renderProfilSelect`, `autoProfilForAnnonce`

**RECHERCHE D'ENTREPRISES (candidatures spontanées)**

`titleCaseName`, `rechProfilOptions`, `rechCurrentProfil`, `rechLoadProfil`, `rechLieuSearch`, `rechOffline`, `rechFetch`, `rechRun`, `renderRechResults`, `startSpontanee`

**FREELANCE : offre de service et démarchage des intermédiaires**

`renderFreelance`, `flProfil`, `flRecommended`, `renderFlCibles`, `flFetch`, `flLieuSearch`, `flRun`, `flCibleDe`, `renderFlResults`, `startOffreService`, `generateOffreServiceParagraphs`

**OFFRES D'EMPLOI (France Travail)**

`offreVientDeLAPI`, `renderOffAvailability`, `renderOffRecruiters`, `offProfilOptions`, `offCurrentProfil`, `offLoadProfil`, `offLieuSearch`, `offRun`, `offRunJobspipe`, `OFF_SOURCES`, `offMatch`, `renderOffResults`, `startFromOffre`

**MA BASE : fusion de CV, catégories, certifications, carte**

`skillCat`, `bulletWords`, `similarText`, `mergeLines`, `startYear`, `addSource`, `findSameExperience`, `mergeImportIntoBase`, `renderCertList`, `renderSources`, `onBaseChanged`, `leafDomains`, `baseTree`, `renderBaseMap`

**COMPOSITION DU CV : ce que la base fournit, trié et organisé selon le profil et l'annonce**

`dateRank`, `compoKeywords`, `compoDecision`, `composeCv`, `recomposerCV`, `cvAdapter`, `cleanPosteTitle`, `cibleKeywords`, `renderCvOrientation`, `cvProfilSelectHtml`, `bestProfilForText`, `cvPageLayout`, `renderCvLength`, `compoText`, `cvFullText`, `computeGaps`, `gapStar`, `renderComposition`, `profilCvElement`, `renderProfilCvBox`

**OFFRES COMMERCIALES SUGGÉRÉES (catalogue `FL_OFFRES`)**

`flOfferBySid`, `flSuggestions`, `flAddSuggestion`, `flRemoveSuggestion`, `renderFlSuggest`

**PLAQUETTE FREELANCE : modèles, bandeau, plusieurs plaquettes, accroches, envois et statistiques**

`pqPlaquettes`, `pqCurrent`, `pqNormData`, `pqState`, `pqSelectedServices`, `pqData`, `pqEsc`, `pqHead`, `pqKick`, `pqIntro`, `pqBand`, `pqFoot`, `pqImg`, `pqServices`, `pqSteps`, `pqArrow`, `pqStar`, `pqHtml`, `pqFit`, `pqGet`, `pqSet`, `pqListEditor`, `renderPlaquette`, `renderPlaquettePreview`, `fitPlaquette`, `refreshPqThumbs`, `renderPqList`, `renderPqOffres`, `pqTu`, `pqSplitTitle`, `pqComputePropos`, `renderPqAccroches`, `pqPropAI`, `pqStats`, `pqPct`, `pqOfferTitles`, `pqInsights`, `renderPqSuivi`

**E-MAIL D'ENVOI : objet, message, signature**

`emCfg`, `emList`, `emLow`, `emTitre`, `emKeywords`, `emType`, `emPj`, `emFiles`, `emSignature`, `emBuild`, `emWords`, `emMailto`, `emCopy`, `renderEmailOut`, `renderEmailTips`, `renderSigOut`, `renderEmail`, `emAI`

**FICHE DE PRÉPARATION À L'ENTRETIEN**

`entBaseHas`, `entPitch`, `entFiche`, `renderEntretienFiche`

**CANDIDATURES MULTIPLES : barre, bascule, sauvegarde locale**

`metaGet`, `metaSet`, `b64enc`, `b64dec`, `syncKey`, `syncEncrypt`, `syncDecrypt`, `syncExportText`, `syncPayload`, `syncParse`, `syncRead`, `syncRenderPreview`, `syncApply`, `syncCounts`, `unionById`, `mergePersonData`, `renderDossierBar`, `syncDossierUI`, `switchDossier`, `personLabel`, `renderPersonBar`, `syncPersonUI`, `switchPerson`

**CONTRÔLE DE STYLE DE LA LETTRE (heuristique locale)**

`styleWords`, `styleSentences`, `coefVar`, `styleCount`, `styleReport`, `renderStyleCheck`

**ASSISTANT IA (facultatif) + AFFINAGE DE LA LETTRE + VOIX**

`iaPrefs`, `iaPrefSave`, `iaByokActive`, `iaByok`, `iaOn`, `refreshIaState`, `scrubForAI`, `extractJson`, `iaAsk`, `iaConfirm`, `relevantExperiences`, `annonceForAI`, `iaReformulerCV`, `refreshAffinerUI`, `addRemarque`, `lettreCurrentParagraphs`, `renderVoixCard`

**Accueil et guide** : `renderHomeStrip`, `ONB_STEPS`, `onbRender`, `onbOpen`, `onbAddFromForm`.

**Synchronisation chiffrée (`app/sync.js`)** : voir le tableau des moteurs ; fonctions de `AtelierSyncCore` listées ci-dessus, interface dans la seconde partie du fichier.

---

## 12. Dette technique à connaître

- Fichier unique de ≈ 7 300 lignes : le découper (CSS, modules JS) facilitera le travail de design sans toucher à la logique.
- HTML généré par concaténation de chaînes dans les fonctions `render…` : à migrer vers des gabarits (ou un composant) si un framework est introduit.
- Quelques noms historiques (`atelier-candidature-v2`, `annexe`, `dossier`) ; la migration d'anciennes données est gérée par `normPersonData`.
- Les listes de mots (domaines, catégories de compétences, détection d'émetteur) sont en dur dans le script ; elles gagneraient à être externalisées en JSON.
- Les listes d'offres commerciales (`FL_OFFRES`), les formulations converties au tutoiement (`pqTu`) et la banque d'images (`PQ_PHOTOS`) sont en dur dans le script ; à externaliser en JSON (et en dossier d'assets indexé) pour qu'un non-développeur puisse les enrichir.
- Les modèles de plaquette dépendent de dimensions en pixels (794 × 1123) et de plusieurs règles `.pq-hasband` par modèle : toute refonte doit conserver la capture pleine page A4 et le garde-fou `pqFit`.
- Les pages publiques et les maquettes SaaS sont écrites à la main : la barre de navigation et le pied de page sont dupliqués dans chaque fichier de `index.html` (racine), `tarifs/` et `saas/`. Une refonte devra les factoriser (composants ou gabarit).
- L'onboarding complet à concevoir avant le SaaS est décrit dans `docs/ROADMAP.md`.

---

## 13. Site public et pages SaaS (hors application)

La **landing est à la racine** (`/`, fichier `index.html`) et l'**application sous `/app/`** (fichier `app/index.html`). Les pages ci-dessous sont **indépendantes de l'application** : elles ne lisent ni n'écrivent aucune donnée, utilisent `vendor/fonts.css` et `site/site.css`, et respectent la même CSP (aucune ressource externe).

### Pages routées

| Page | Fichier | URL | Rôle |
|---|---|---|---|
| Landing | `index.html` | `/` | Présenter l'atelier à quatre audiences (étudiants, recherche d'emploi, salariés en transition, freelances) et amener vers l'application |
| Gratuit | `tarifs/index.html` | `/tarifs/` | Dit que tout est gratuit pour le moment, liste ce qui est inclus, explique que l'IA passe par le compte de la personne ; aucun prix |

**Sections de la landing** (ordre) : en-tête collant, héros (titre, sous-titre, deux boutons, capture, mention « Gratuit pour le moment »), bandeau de quatre preuves vérifiables, problème (« Candidater, c'est réécrire »), trois étapes, **Pour qui** (quatre volets en onglets : Étudiants, Recherche d'emploi, Salariés en transition, Freelances ; tous visibles sans JavaScript), fonctionnalités (six cartes), confidentialité (section sombre), section « Gratuit », FAQ (8 questions, `<details>`), appel final, pied de page. Données structurées JSON-LD `SoftwareApplication`.

**Sections de la page « Gratuit »** : en-tête et bandeau « Aucun tarif n'est affiché ni prévu à cette date », « Tout est ouvert » (deux cartes : pour tout le monde, pour les freelances en plus), « Et l'IA ? » (trois cartes : facultatif, ton compte pas le nôtre, tu vois ce qui part), FAQ (6 questions), appel final. JSON-LD `Product` avec une offre à 0 €.

**Contrat HTML / JavaScript** (`site/site.js`) : `.nav` + `.menu-btn` (menu mobile), `[data-tabs]` avec `[role=tab]` / `.pane` (onglets, flèches du clavier, repli sans JavaScript via `.noscript-panes`). Les ancres `#fonctions`, `#pour-qui`, `#faq`, `#etudiants`, `#emploi`, `#transition`, `#freelance` sont utilisées par la navigation et les liens entre pages.

**Design** : jetons dans `site/site.css` (`--bg`, `--brand` `#2E4C82`, `--brass`, polices Newsreader, Public Sans, IBM Plex Mono), composants `.nav`, `.btn`, `.card`, `.callout`, `.faq`, `.shot`, `.ticks`, `.proofbar`. Les captures sont dans `assets/landing/` et utilisent des données fictives (mention affichée sous chaque capture).

**Référencement** : `sitemap.xml` liste la landing et les tarifs ; `robots.txt` interdit `/saas/` et `/api/` ; `_headers` ajoute `X-Robots-Tag: noindex` sur `/saas/*`.

**Organisation des URL** : `/` landing, `/tarifs/` tarifs, `/app/` application, `/legal/...` pages légales, `/saas/` maquettes non routées, `/api/...` fonctions serveur. Les données enregistrées gardent la même origine, donc la même clé `localStorage` ; les chemins d'images `assets/...` d'anciennes plaquettes sont réécrits en `../assets/...` par `pqNormData`. Les pages légales renvoient vers `../app/` (« Retour à l'application »). Pour un test local, servir le dépôt et ouvrir `/` (landing) puis `/app/`.

### Maquettes SaaS non routées

Toutes portent `noindex`, un bandeau « Maquette non routée » et un bloc « Notes pour la refonte » (états à prévoir, points à trancher). Index navigable : `saas/index.html`. Détail complet : `docs/PAGES-SAAS.md`.

| Page | Fichier | URL prévue | Accès |
|---|---|---|---|
| Connexion | `saas/connexion.html` | `/connexion` | Public |
| Inscription | `saas/inscription.html` | `/inscription` | Public |
| Vérification de l'e-mail | `saas/verification-email.html` | `/inscription/verification-email` | Public (compte créé) |
| Mot de passe oublié | `saas/mot-de-passe-oublie.html` | `/mot-de-passe-oublie` | Public |
| Nouveau mot de passe | `saas/nouveau-mot-de-passe.html` | `/mot-de-passe/nouveau` | Public avec jeton |
| Bienvenue (onboarding) | `saas/bienvenue.html` | `/bienvenue` | Connecté, premier passage |
| Reprise des données locales | `saas/migration-donnees.html` | `/migration` | Connecté |
| Mon compte | `saas/compte.html` | `/compte` | Connecté |
| Mes données | `saas/donnees.html` | `/compte/donnees` | Connecté |
| Aide et contact | `saas/aide.html` | `/aide` | Public |
| Liste d'attente | `saas/liste-attente.html` | `/liste-attente` | Public |
| Page introuvable | `saas/erreur-404.html` | `/404` | Public |
| Maintenance | `saas/maintenance.html` | `/maintenance` | Public |

Le modèle économique (gratuit pour le moment) et le coût de l'IA sont dans `docs/OFFRES-ET-TARIFS.md`.
