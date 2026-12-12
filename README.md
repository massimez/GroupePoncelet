# Groupe Poncelet — Noter des cibles d'acquisition

Application full-stack TypeScript de notation pondérée des PME candidates au rachat, avec isolation stricte par entité (`Horus` / `Strong`), traçabilité complète des calculs (snapshots immuables reproductibles) et enrichissement résilient depuis un registre d'entreprises externe.

---

## Démarrage rapide

### Avec Docker Compose (recommandé)

Pour la démonstration locale, définissez `SEED_DEMO_DATA=true` dans `.env` et renseignez `BETTER_AUTH_SECRET` avec une valeur générée par `openssl rand -hex 32`. Conservez cette valeur entre les redémarrages.

```bash
docker compose up --build
```

Par défaut, Compose prépare le schéma et les critères sans créer de comptes ni de cibles de démonstration. Pour un déploiement réel, utilisez une base dédiée qui ne contient pas les comptes de démonstration et configurez `BETTER_AUTH_URL`, `NEXT_PUBLIC_APP_URL` et `CORS_ORIGINS` pour votre domaine.

> Sur les environnements rootless Podman : `podman-compose up --build` fonctionne à l'identique.

Cette commande démarre automatiquement :
1. **PostgreSQL 16** (`postgres`)
2. **Migrations Drizzle et données initiales** (`migrate` — critères par défaut, plus comptes et cibles fictifs si la démonstration est activée)
3. **Service fictif de registre d'entreprises** (`registry`)
4. **API REST NestJS + Swagger + Better Auth** (`api`)
5. **Frontend Next.js** (`web`)

### Accès aux services

| Service | URL |
| --- | --- |
| Application Web (Next.js) | http://localhost:3000 |
| API REST (NestJS) | http://localhost:3001/api |
| Documentation OpenAPI / Swagger | http://localhost:3000/api/docs |
| Registre d'entreprises fictif | http://localhost:3002/registre/111111111 |

Les imports CSV acceptent jusqu’à 1 000 cibles par requête. Le tableau affiche 25 cibles par page et permet de rechercher une entreprise par nom et de trier les résultats. L’API du tableau est `GET /api/targets/page` et accepte les paramètres `page`, `limit` (100 maximum), `search`, `sortBy` et `order`.

Les routes d’import et de recalcul global acceptent `includeTargets=false` pour renvoyer uniquement le nombre de cibles traitées.

### Comptes de démonstration

Avec le mode démonstration activé, deux utilisateurs pré-créés sont disponibles (et accessibles en un clic depuis la page de connexion) :

| Entité | E-mail | Mot de passe | Cibles visibles |
| --- | --- | --- | --- |
| **Horus** | `horus@poncelet.demo` | `Poncelet2026!` | Alpha Logiciels, Gamma Data, Delta Info |
| **Strong** | `strong@poncelet.demo` | `Poncelet2026!` | Beta Conseil, Epsilon Web |

### Développement local (sans Docker pour les apps)

Prérequis : [Bun](https://bun.sh) (`1.4+`) et une base PostgreSQL accessible via `DATABASE_URL` (copier `.env.example` vers `.env`).

```bash
bun install
bun run db:migrate
SEED_DEMO_DATA=true bun run db:seed
NEXT_PUBLIC_DEMO_MODE=true bun run dev
```


### Créer un compte hors démonstration

L’inscription publique est désactivée. Après les migrations, un opérateur ayant accès à la base peut créer un compte pour Horus ou Strong. Le mot de passe, de 12 à 128 caractères, est transmis par l’entrée standard.

```bash
read -rs poncelet_password
printf '%s\n' "$poncelet_password" | docker compose exec -T api \
  bun run --cwd /app/packages/db db:create-user analyste@example.test "Analyste Horus" Horus
unset poncelet_password
```

Ajoutez `--manage-scoring` après l’entité pour un responsable de la notation. En développement local, remplacez la commande Compose par `bun run --cwd packages/db db:create-user`.

L’API expose `/api/health` pour l’état du processus et `/api/health/ready` pour la disponibilité de PostgreSQL. Le proxy web borne la taille et la durée de lecture d’une requête.

---

## Tests & vérifications qualité

```bash
# Tests unitaires du moteur de notation + parseur CSV (sans dépendance DB)
bun run --cwd packages/domain test

# Tests E2E backend (Auth Better Auth, isolation 403 inter-entités, panne registre, rejeu historique)
# Créer au préalable une base PostgreSQL dédiée dont le nom se termine par _test.
# Cette suite réinitialise les cibles, calculs et critères de la base de test.
TEST_DATABASE_URL=postgresql://postgres:postgres@localhost:5432/poncelet_test bun run --cwd apps/api test

# Vérification TypeScript stricte sur tout le monorepo
bun run check-types

# Linting & formatage (Biome)
bun run check

# Build production complet
bun run build
```

---

## Architecture & choix techniques

### Structure du monorepo (Turborepo + Bun)

```text
.
├── apps/
│   ├── api/        # NestJS 11 REST API, Swagger (/api/docs), Better Auth & AuthGuard serveur
│   ├── web/        # Next.js 16 (App Router), Tailwind CSS v4, proxy same-origin /api/[...path]
│   └── registry/   # Micro-service HTTP isolé (GET /registre/:siren) avec simulation de panne
├── packages/
│   ├── domain/     # Moteur de notation pur & déterministe, rejeu, parseur CSV, tests unitaires
│   ├── db/         # Schéma PostgreSQL Drizzle ORM, migrations SQL versionnées, seed idempotent
│   └── ui/         # Composants UI réutilisables (Radix UI / shadcn + Tailwind v4)
├── docker/         # Dockerfiles multi-stages (api, web, registry)
└── docker-compose.yml
```

### Décisions clés

1. **Moteur de notation pur (`packages/domain`)** : toute la logique métier (évaluation des règles, renormalisation des poids, distinction `unknown` vs `unavailable`, gestion du cas limite « tous les critères inconnus » sans `NaN`, rejeu d'un snapshot) est isolée dans des fonctions TypeScript pures sans dépendance NestJS ni PostgreSQL.
2. **Snapshots immuables pour la reproductibilité (`score_calculations`)** : chaque calcul persiste les valeurs exactes et leur provenance (`inputs_snapshot`), les règles et poids utilisés (`rules_snapshot`), le détail par critère (`criteria_results`), le score, la complétude et le drapeau `has_unavailable_criteria`. L'endpoint `GET /api/calculations/:id/replay` (et le bouton *Rejouer* dans l'interface) prouve qu'un ancien calcul donne exactement le même résultat même après modification des poids en base.
3. **Sécurité & isolation par entité côté serveur** :
   - Authentification gérée par **Better Auth** (stockage PostgreSQL, cookies HttpOnly pour Next.js via le proxy same-origin `/api/[...path]` + plugin `bearer()` pour Swagger et les tests automatisés).
   - Un `AuthGuard` global NestJS vérifie la session serveur et injecte l'entité de l'utilisateur (`Horus` ou `Strong`) sans jamais faire confiance au client.
   - Chaque entité peut importer et noter le même SIREN avec ses propres données et son propre historique. Un nouvel import du même SIREN dans la même entité met à jour sa cible existante.
   - L'accès direct à une cible ou à un calcul d'une autre entité renvoie `403 Forbidden`. Un import doit indiquer l'entité du compte connecté.
4. **Résilience face aux pannes du registre externe (`apps/registry`)** :
   - Déployé en service autonome sur son propre port (`3002`), supportant la panne déterministe (`?fail=true` ou en-tête `x-simulate-failure: true`, activable depuis l'interface) et aléatoire (`FAILURE_RATE`).
   - L'API applique un timeout strict (`2,5 s`), **ne complète que les champs vides** (`effectif`, `resultat_net`) sans jamais écraser les valeurs CSV existantes, et en cas de panne ne renvoie jamais d'erreur 500 : les critères registre manquants passent en état `Indisponible` (distinct d'`Inconnu`), et la note indique explicitement que l'incomplétude provient de la source externe.
5. **Paramétrage par entité** : le serveur utilise les poids et seuils de l’entité du compte connecté. Seul un responsable de la notation de cette entité peut les modifier. Chaque modification enregistre l’auteur et les valeurs avant/après dans `scoring_policy_changes`. La migration initialise les deux entités avec les réglages existants. Les calculs historiques continuent à se rejouer à partir de leurs propres snapshots.

---

## Ce que je ferais avec plus de temps

- **Tests E2E navigateur (Playwright)** couvrant le parcours complet connexion → import CSV → simulation panne registre → édition de poids → rejeu historique.
- **Comparateur visuel de snapshots** : afficher un diff clair entre deux versions d'un calcul (poids modifiés, champ enrichi, impact exact en points sur la note).
- **Filtres supplémentaires** par statut de complétude, plage de score et code NAF, ainsi qu’un export CSV/Excel des cibles notées.
- **Administration des comptes** pour gérer les accès et consulter le journal des changements de règles depuis l’interface.
- **Observabilité production** : logs JSON structurés avec `requestId`, métriques Prometheus/OpenTelemetry sur la latence et le taux d'erreur du registre externe.

---

## Questions bonus

### 1. Comment enrichiriez-vous 50 000 cibles sans bloquer l'API ni dépasser les limites de la source ?

Pour passer à 50 000 cibles sans saturer l'API ni se faire bloquer par le registre externe, je découplerais complètement la demande d'enrichissement de son exécution :

1. **Traitement asynchrone via une file de jobs** :
   - L'endpoint `POST /api/targets/enrich-batch` enregistre un lot (`enrichment_batches`) en base, pousse les tâches dans une file persistante (ex. **BullMQ / Redis** ou **PgBoss** sur PostgreSQL) et répond immédiatement `202 Accepted` avec un `batchId`.
   - Des **workers dédiés** (indépendants du processus HTTP NestJS) consomment la file en arrière-plan.
2. **Filtrage amont & déduplication** :
   - Ne mettre en file que les cibles ayant au moins un champ enrichissable vide (`effectif IS NULL OR resultat_net IS NULL`).
   - Dédupliquer par `siren` (et cacher temporairement les réponses positives par SIREN sur un TTL court) afin d'éviter des appels redondants si le même SIREN est soumis plusieurs fois.
3. **Rate limiting & plafond de concurrence** :
   - Appliquer un **Token Bucket / Leaky Bucket distribué** (ex. limiteur natif BullMQ ou Redis) calibré strictement sous le quota de la source externe (ex. 20 requêtes/seconde max), combiné à une concurrence bornée par worker (ex. 5 à 10 requêtes en vol simultanées).
   - Respecter systématiquement les en-têtes `429 Too Many Requests` et `Retry-After` renvoyés par la source en mettant dynamiquement la file en pause.
4. **Résilience : Circuit Breaker, Retry avec Backoff + Jitter et DLQ** :
   - Placer un **Circuit Breaker** devant le client HTTP du registre : si le taux d'échec dépasse un seuil (ex. > 50 % sur 30 secondes), le circuit s'ouvre pour éviter d'inonder une source en panne, puis sonde périodiquement en état *half-open*.
   - Sur erreurs transitoires (5xx, timeouts), réessayer avec **exponential backoff + jitter** (ex. 1 s, 4 s, 16 s, max 3–5 tentatives).
   - Après épuisement des tentatives, basculer le job en **Dead-Letter Queue (DLQ)** pour analyse/reprise ultérieure, et marquer proprement les champs manquants en `indisponible`.
5. **Idempotence & suivi d'avancement** :
   - Chaque job est idempotent (règle métier « ne jamais écraser un champ déjà renseigné » + mise à jour conditionnelle SQL `WHERE headcount IS NULL`).
   - Les écritures en base et les recalculs de snapshots sont regroupés par micro-lots (ex. 100 à 200 cibles) pour préserver PostgreSQL.
   - L'utilisateur suit la progression (`processed`, `enriched`, `unavailable`, `failed`) via un endpoint de statut ou un flux **SSE** sans bloquer l'interface.

---

### 2. Une IA classe l'activité d'une cible à partir de son site web. Comment intégrer cette note sans qu'elle fausse le score avant validation par un humain ?

L'objectif est de **garantir l'intégrité du score officiel** tout en rendant la suggestion IA utile et vérifiable par l'analyste :

1. **Modèle de données en staging (séparation stricte officiel vs proposition)** :
   - Ne jamais écrire la prédiction IA directement dans le champ métier officiel (`naf_code` ou `activity_score`).
   - Stocker la sortie IA dans une table dédiée `ai_activity_proposals` avec un cycle de vie explicite : `pending_review` → `approved` | `rejected` (ou `superseded` si une nouvelle analyse arrive).
   - Enregistrer toutes les preuves nécessaires à la revue humaine : valeur/classe suggérée, **score de confiance** (`0..1`), **extraits justificatifs** tirés du site web (`evidence_snippet`), URL analysée, identifiant du modèle et version du prompt, et horodatage.
2. **Exclusion garantie dans le moteur de notation** :
   - Le moteur pur `computeScore` ne lit **que** les valeurs validées/officielles. Toute proposition au statut `pending_review` ou `rejected` est strictement ignorée du calcul officiel : une hallucination ou une erreur de scraping ne peut donc jamais faire monter ou baisser une cible dans le classement.
3. **UX transparente avec score simulé optionnel** :
   - Dans le tableau et le volet détail, afficher un indicateur discret (« Suggestion IA à valider ») sans altérer le tri ni la note officielle.
   - Dans le volet détail, présenter la proposition IA avec sa confiance, l'extrait du site web source et éventuellement un **score projeté / simulé** clairement distinct du score officiel (ex. *« Score officiel : 63 % — Score projeté si validation : 82 % »*), accompagné des actions **Valider** (avec possibilité d'ajuster la valeur) et **Rejeter** (avec motif optionnel pour améliorer le prompt).
4. **Promotion contrôlée & piste d'audit complète** :
   - Lorsqu'un humain clique sur **Valider**, une transaction :
     1. Passe la proposition à `approved` en enregistrant `reviewed_by_user_id` et `reviewed_at` ;
     2. Copie la valeur dans le champ métier officiel avec une origine explicite (`'ai_validated'` ou `'human_validated_ai'`) et la date de validation (en respectant la règle de non-écrasement si une donnée officielle plus fiable existe déjà, sauf confirmation explicite) ;
     3. Déclenche un nouveau calcul et enregistre un **nouveau snapshot immuable** dans `score_calculations` (`trigger_source: 'ai_validation'`), conservant ainsi l'historique exact avant et après validation humaine.
