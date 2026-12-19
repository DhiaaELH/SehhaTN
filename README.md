# SehhaTN

![Angular](https://img.shields.io/badge/Angular-22-DD0031?logo=angular&logoColor=white)
![Node.js](https://img.shields.io/badge/Node.js-Express-339933?logo=nodedotjs&logoColor=white)
![PostgreSQL](https://img.shields.io/badge/PostgreSQL-Neon-4169E1?logo=postgresql&logoColor=white)
![Hosting](https://img.shields.io/badge/Hosting-GitHub%20Pages%20%2B%20Render-0B325E)
[![Tests](https://github.com/DhiaaELH/SehhaTN/actions/workflows/tests.yml/badge.svg)](https://github.com/DhiaaELH/SehhaTN/actions/workflows/tests.yml)

Annuaire médical tunisien avec prise de rendez-vous en ligne. Les patients trouvent un médecin par spécialité, région ou zone du corps, puis réservent un créneau. Les médecins publient leur fiche et gèrent leurs horaires.

## Site en ligne

Voici le lien du site : **https://dhiaaelh.github.io/SehhaTN/**

Il est fonctionnel. Vous pouvez dès maintenant vous connecter en tant que **médecin** ou **patient** et prendre un rendez-vous. Le serveur (Render) et la base de données (Neon) sont déjà en ligne.

> Le serveur est sur l'offre gratuite de Render : la première requête après une période d'inactivité peut prendre jusqu'à une minute.

## Aperçu

Cliquez sur une image pour l'agrandir.

<table>
  <tr>
    <td align="center"><a href="docs/acceuil.PNG"><img src="docs/acceuil.PNG" width="260" alt="Page d'accueil"></a><br><sub>Accueil</sub></td>
    <td align="center"><a href="docs/body-map.PNG"><img src="docs/body-map.PNG" width="260" alt="Carte du corps interactive"></a><br><sub>Carte du corps</sub></td>
    <td align="center"><a href="docs/profil-medecin.PNG"><img src="docs/profil-medecin.PNG" width="260" alt="Profil médecin et réservation"></a><br><sub>Profil médecin</sub></td>
  </tr>
  <tr>
    <td align="center"><a href="docs/medecin-login.PNG"><img src="docs/medecin-login.PNG" width="260" alt="Connexion médecin"></a><br><sub>Espace médecin</sub></td>
    <td align="center"><a href="docs/patient-login.PNG"><img src="docs/patient-login.PNG" width="260" alt="Connexion patient"></a><br><sub>Espace patient</sub></td>
  </tr>
</table>

## Choix du framework

**Angular 22** pour le frontend : application fluide sans rechargement, composants réutilisables, formulaires et navigation intégrés, TypeScript. Le backend est en **Node.js + Express** avec **PostgreSQL**.

## Fonctionnalités

### Visiteur
- **Accueil** : carte du corps interactive, recherche par spécialité / gouvernorat / nom, accès rapides (orientation, assistant, pharmacie de nuit, urgences), toutes les spécialités et les praticiens les mieux notés
- **Annuaire** : 21 spécialités, filtres (spécialité, gouvernorat, CNAM, téléconsultation), tri par note, tarif, expérience ou **proximité (« Près de moi »)**. Il réunit les médecins inscrits, des **cabinets réels issus d'OpenStreetMap** (badge « OpenStreetMap », joignables par téléphone) et des profils de démonstration (badge « Démo »)
- **Profil médecin** : photo, tarif, langues, CNAM, actes et formation, **carte de localisation du cabinet**, itinéraire, créneaux libres et **avis vérifiés** (note moyenne, répartition, réponse du praticien)
- **Orientation guidée** (`/orientation`) : quelques questions pour savoir s'il faut appeler le SAMU, aller aux urgences, consulter aujourd'hui, prendre rendez-vous ou demander conseil au pharmacien — et quel spécialiste consulter
- **Assistant santé** (`/assistant`) : l'utilisateur décrit ses symptômes avec ses mots (français, arabe ou derja) ; l'assistant pose les questions utiles puis donne des conseils ou oriente vers un médecin
- **Lieux de soins** (`/lieux-de-sante`) : **près de 1 300 lieux réels** (OpenStreetMap) — pharmacies, **pharmacies de nuit**, urgences et hôpitaux, cliniques, laboratoires, radiologie et centres de santé — **autour de moi** (géolocalisation) ou d'une ville, sur carte et triés par distance
- **Guide santé** (`/guide`) : 32 fiches (symptômes, gestes utiles, quand consulter, prévention)
- **Aide & contact** (`/aide`) : FAQ, numéros d'urgence, formulaire de contact
- **Confidentialité** (`/confidentialite`) : politique complète (loi organique n° 2004-63, INPDP)
- **Actualités santé** (flux RSS de l'OMS) et site **bilingue** français / arabe

### Patient
- Compte, réservation, suivi et annulation des rendez-vous, avec **e-mails** de confirmation, de **rappel la veille** et d'annulation
- **Messagerie** avec les médecins chez qui il a un rendez-vous (messages non lus signalés dans l'en-tête, accusés de lecture)
- **Carte santé** : groupe sanguin, allergies, antécédents, traitements, vaccins, contacts d'urgence, CNAM
  - partage facultatif avec les médecins chez qui le patient a un rendez-vous
  - **fiche d'urgence** par lien secret et QR code (données minimales, révocable)
  - historique de qui a consulté la carte
- **Ordonnances et résultats** : ordonnances rédigées par ses médecins (imprimables), résultats d'analyses et d'imagerie (PDF, JPEG, PNG)
- **Avis** sur un praticien consulté via SehhaTN
- **Télécharger mes données** et **supprimer mon compte**

### Médecin
- Fiche professionnelle (position calculée à partir de l'adresse), horaires, rendez-vous
- Consultation de la carte santé des patients qui l'ont partagée, réponse aux avis
- Messagerie avec ses patients
- **Ordonnances** rédigées en ligne (imprimables) et comptes rendus joints au dossier du patient
- **Relecture médicale** du contenu de l'orientation, s'il est désigné relecteur par un administrateur

### Administrateur (`/admin`)
- Vue d'ensemble (inscriptions, rendez-vous, messages, avancement de la relecture médicale)
- **Vérification des médecins** (badge « Profil vérifié », e-mail au médecin) et désignation des **médecins relecteurs**
- **Modération des avis** et traitement des **messages de contact**

### Relecture médicale (`/relecture`)
Chaque symptôme, signe d'alerte et fiche du guide est validé (ou signalé à corriger, avec commentaire) par un médecin relecteur. Un dossier complet s'imprime pour une relecture sur papier. Quand tout est validé, l'orientation et l'assistant affichent « Relu par … » ; avant cela, ils indiquent l'avancement de la relecture.

### Méthode d'orientation
Le même moteur (`backend/lib/triage.js`) sert l'orientation guidée et l'assistant. Il suit une échelle de 6 niveaux de soins : soins à domicile → pharmacien → consultation sous quelques jours → consulter aujourd'hui → urgences → SAMU 190.
1. **Signes d'alerte d'abord** : un seul signe vital (douleur thoracique oppressante, signes d'AVC, détresse respiratoire, idées suicidaires…) mène directement au 190 ou aux urgences.
2. **Niveau de départ** : celui du symptôme le plus sérieux (base de connaissances : 50 symptômes, 30 signes d'alerte, 32 affections).
3. **Modulateurs** : intensité, durée, nourrisson, personne âgée, grossesse. Sans signe d'alerte, on ne dépasse jamais « consulter aujourd'hui ».
4. **Spécialité** : celle du symptôme principal, ajustée (enfant → pédiatre, grossesse → gynécologue, plusieurs systèmes → généraliste), avec des praticiens proposés.
5. **Pistes** : affections partageant le plus de symptômes, présentées comme des sujets à évoquer avec un médecin, jamais comme un diagnostic.

L'orientation guidée est entièrement déterministe et couverte par des tests. L'assistant peut s'appuyer sur un modèle d'IA (Gemini en production, configurable via `AI_API_KEY`) pour converser avec l'utilisateur ; les signes d'alerte, le niveau de soins et la spécialité restent toujours calculés par les règles. Sans clé d'IA, l'assistant fonctionne avec le moteur de règles seul.

### Sécurité
- **Aucune double réservation** possible, garantie par la base de données
- **Mots de passe chiffrés**, sessions par jeton, accès limité selon le rôle
- En-têtes de sécurité (helmet), **CORS en liste blanche**, **limitation de débit** (connexion, contact, assistant, messagerie), validation stricte de toutes les entrées
- **Messagerie cloisonnée** : un patient ne peut écrire qu'à un médecin avec qui il a un rendez-vous, et inversement
- **Documents médicaux** vérifiés d'après leur contenu (PDF, JPEG, PNG, 5 Mo maximum), visibles des seuls médecins qui suivent le patient et seulement s'il partage sa carte
- **Journal des requêtes** (méthode, chemin, statut, durée — jamais le contenu ni les jetons), visible dans les logs Render
- **Vie privée** : les patients ne voient jamais l'identité des autres ; les avis affichent un nom abrégé ; chaque accès à une carte santé est journalisé

### Données réelles (OpenStreetMap)
Les lieux de soins et les cabinets « OpenStreetMap » sont des données ouvertes © contributeurs OpenStreetMap (licence ODbL). Les serveurs Overpass publics étant souvent saturés, ces données ne sont pas interrogées à chaque visite : un instantané (`backend/db/seed-data/osm-tunisia.json`, ~1 500 fiches) est **importé dans la base** par `npm run db:import-osm` (inclus dans `db:seed`). `npm run db:import-osm -- --refresh` télécharge une version à jour. Un cabinet importé n'a ni compte ni agenda : il n'est pas réservable en ligne, mais son téléphone, son adresse et sa position sont affichés.

La position de l'utilisateur n'est demandée que sur action de sa part et n'est pas enregistrée.

## Architecture

| Élément | Service |
|---|---|
| Frontend | GitHub Pages (déploiement automatique) |
| Backend (API) | Render |
| Base de données | Neon (PostgreSQL) |

```
SehhaTN/
├── frontend/   site Angular
├── backend/    API Express, routes, schéma SQL
├── docs/       images du README
└── .github/    déploiement automatique
```

## Démarrage

### Prérequis
- Node.js 22 ou plus
- Une base PostgreSQL (locale ou Neon)

### Installation

```bash
git clone https://github.com/DhiaaELH/SehhaTN.git
cd SehhaTN
npm install               # installe frontend et backend depuis la racine
copy backend/.env.example backend/.env   # Windows PowerShell
```

Renseigner dans `backend/.env` :

```env
DATABASE_URL=postgresql://utilisateur:motdepasse@hote:5432/sehhatn
JWT_SECRET=une-longue-phrase-aleatoire
# Facultatif : flux RSS de l'accueil, séparés par des virgules
# NEWS_FEEDS=https://exemple.org/flux.xml
```

Créer les tables, remplir la base et lancer l’API (dans un premier terminal, après avoir configuré `backend/.env`) :

```bash
npm run db:seed          # schéma + spécialités + base de connaissances + données de démonstration
npm run start:backend
```

`npm run db:seed` est idempotent (on peut le relancer). Variantes, depuis `backend/` :

| Commande | Effet |
|---|---|
| `npm run db:seed:prod` | schéma + référentiels + données réelles OpenStreetMap, **sans** données de démonstration |
| `npm run db:import-osm` | importe (ou met à jour) les lieux de soins et cabinets réels ; `-- --refresh` télécharge d'abord une version à jour |
| `npm run db:remove-demo` | supprime toutes les données de démonstration |
| `npm run admin:grant -- email@exemple.tn` | donne le rôle administrateur à un compte (`--revoke` pour le retirer) |
| `npm test` | tous les tests : moteur d'orientation, import OSM, API, messagerie, administration, documents, rappels (base de données requise) |

**Données de démonstration** : 99 praticiens fictifs (21 spécialités, 24 gouvernorats) avec photos et environ 600 avis. Les lieux de soins, eux, sont réels (voir ci-dessus). Elles sont marquées `is_demo` et signalées « Démo » sur le site. Sur un site utilisé par de vrais patients, définir `HIDE_DEMO_DATA=true` (ou lancer `db:remove-demo`). Pour créer les comptes de démonstration `patient@demo.sehhatn.tn` et `medecin@demo.sehhatn.tn`, définir `SEED_DEMO_PASSWORD` avant le seed.

Dans un second terminal, toujours à la racine, lancer le site Angular :

```bash
npm start
```

### Utilisation

1. Ouvrir http://localhost:4200 (le site utilise alors l'API locale sur le port 3000).
2. Créer un compte **médecin**, compléter la fiche et définir les horaires.
3. Créer un compte **patient**, ouvrir le profil du médecin et réserver un créneau.

Le badge « profil vérifié » s'active depuis l'espace administrateur (`/admin`).

### E-mails et rappels
Les e-mails passent par l'API de [Brevo](https://www.brevo.com) (gratuit, 300 e-mails par jour) : définir `BREVO_API_KEY` et `MAIL_FROM` (adresse d'expédition validée dans Brevo). Sans ces variables, les e-mails sont seulement journalisés (« e-mail simulé »). Les rappels de la veille sont déclenchés toutes les heures par GitHub Actions (`.github/workflows/reminders.yml`) : définir le même `CRON_SECRET` sur Render et dans les secrets du dépôt GitHub.

### Tests automatiques
À chaque push, GitHub Actions (`.github/workflows/tests.yml`) lance tous les tests du backend sur une base PostgreSQL neuve et compile le frontend.

## Feuille de route

- Rappels par SMS, réinitialisation du mot de passe par e-mail
- « Revendiquer ma fiche » : un praticien OpenStreetMap crée son compte et rend sa fiche réservable
- Pharmacies de garde à jour (calendrier officiel des gardes)
- Téléconsultation vidéo, application installable (PWA) avec fiche d'urgence hors ligne

## Contribuer

1. Forker le dépôt
2. Créer une branche : `git checkout -b ma-fonctionnalite`
3. Commiter et pousser vos changements
4. Ouvrir une Pull Request

## Licence

À définir.
