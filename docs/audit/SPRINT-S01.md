# S01 — Consolidation du socle et réutilisation de l'Engine
20 décembre 2026 — baseline privée de développement, après HF14. Aucun moteur parallèle.

## Architecture cible (conserver les contrats)
UI Angular → API .NET (workspace, droits, projets, plans, révisions, productions, médias) → agent worker Node (jobs et capacités) → briques core/browser/audio/video → transfert contrôlé → Studio et rendu privé. CLI historique reste un outil de recette. Les données client résident dans leurs profils/scénarios autorisés ; les secrets restent hors des scripts narratifs, médias, prompts et journaux. Ne pas déplacer la logique d'un client dans le moteur. Aucune modification AuthGate, Common ou Emailing.

## Matrice de réutilisation
Les chemins sont relatifs à la racine Engine sauf indication. « Présent » signifie code et tests identifiés, pas validation E2E Windows de chaque capacité.

| Domaine | Brique présente et appel | Tests identifiés | Écart / destination |
|---|---|---|---|
| Exploration UI | src/browser/explore.mjs, execute.mjs et leurs politiques ; src/core/navigation.mjs consommé par agent/functional-capture.mjs | core-navigation, functional-automation, functional-visual | S02 : carte UI réellement observée et cibles dynamiques, réutiliser les politiques |
| Contextes et navigation | src/agent/application-connection.mjs, functional-contexts.mjs, core/navigation.mjs | functional-contexts, application-connection, core-navigation | S02 : origine app/API/identité, diagnostic des requêtes, revalidation ciblée |
| Authentification | core/authentication.mjs, authentication-adapters.mjs, auth-capture.mjs, email-verification.mjs, client-profiles.mjs ; CLI production et agent functional-takeover | core-authentication, core-auth-capture, core-email-verification, core-registration-claim, functional-takeover | S03 : automate login/register et choix conditionnel ; confirmer résultat, pas de secrets exposés |
| Actions contrôlées | agent/functional-automation.mjs, functional-demo-input.mjs, functional-visual.mjs, core/functional-focus.mjs | functional-automation, functional-demo-input, functional-visual | S02/S03 : réexaminer cible sans inventer ; distinction clic lecture/écriture |
| Planification et Markdown | UI features/scenarios, API FunctionalPlanningController, tests functional-plan ; plan par scène déjà disponible | functional-plan, tests UI | S04 : contrat multi-scénarios/multi-narrations, re-import et plan global |
| Worker et production | agent/worker.ts, jobs.ts, production.ts, production-heartbeat.ts, capture-approval.mjs, capture-pause.mjs, functional-resilience.mjs ; API ProductionController, AgentJobsController | agent-jobs, agent-production, functional-resilience, functional-consent | S05 : réduire confirmations ordinaires, checkpoints, diagnostics et reprise |
| Capture générique | core/segment-capture.mjs (captureSegment/encodeSegment), interactive-tour, verify-tour ; importés par agent/functional-capture.mjs | core-segment-capture, core-interactive-review, functional-capture, core-verify-tour | S06 : capture professionnelle dynamique, protection avant acquisition |
| Pipeline historique | src/core/legacy-render.mjs importe audio/scenes.mjs, video/cut.mjs, montage.mjs, finalize.mjs, polish.mjs et branding/intro,outro,chapters.mjs. video/capture.mjs, pointer.mjs, replay.mjs et timeline.mjs constituent aussi l'héritage | tests historiques video/audio/core, référence MP4 | S06/S07 : adapter les effets génériques, pas appeler le bridge figé dans le worker |
| Narration | core/scene-narration.mjs (draftNarration/synthesizeNarration), editorial.mjs, capture-narration.mjs ; agent/functional-narration.mjs | core-scene-narration, functional-narration, functional-enrichment | S07 : textes donnés/observés, transitions et repères |
| Voix | audio/voices.mjs, kokoro.mjs et workers Python ; agent/functional-narration.mjs et voice-preview.mjs ; API VoicesController | audio-voices, audio-narration, capture-voice, agent-voice-preview | S07 : voix/durée réelle, synchro, dictionnaire et révision |
| Rendu générique | core/scene-render.mjs (planScene, sceneCues, renderScenes), brand-render.mjs, render-package.mjs ; agent/render-production.mjs importe renderScenes et validateManifest | core-scene-render, core-brand-render, direct-studio-render | S06/S08 : effets historiques compatibles dans le rendu générique ; non-régression des exports |
| Studio | UI features/studio/persistent-studio-page, studio-drafts, synchronized-scene-preview, synchronized-timeline-preview, direct-render-core ; API StudioController, ExportReviewController | tests UI studio, direct-studio-render | S08 : multi-scènes, fusion réversible et aperçu global |
| Privacy | core/privacy.mjs, navigation.mjs, segment-capture.mjs et agent/functional-contexts.mjs | core-privacy, functional-contexts | Transversal : masques, données dynamiques, tests négatifs ; ne pas assimiler filtres réseau à pare-feu |

**Ne pas réutiliser tel quel le bridge VID-013 dans le moteur générique** : legacy-render.mjs exige explicitement l'ID VID-013 et des entrées dry-run, avec profils de marque et voix historiques par défaut. Il reste intact comme référence. Le chemin agent générique importe déjà les composants segment-capture et scene-render, ce n'est pas un moteur à reconstruire.

## Référence audiovisuelle effectivement inspectée
FFprobe sur le MP4 VID-013-FR fourni : 51,600 s, 1920×1080, 30 i/s (1548 images), H.264 + AAC + mov_text (sous-titres 51,175 s), 4 753 720 octets. Pas une preuve de répétabilité, de qualité perceptuelle ou de provenance des modèles. À S06/S07 revoir le résultat visuellement et écouter, comparer fluidité et synchro. Ne pas livrer de média de référence client dans un delta de code.

## Registre d'écarts historiques et prototype
Le backlog canonique de dix sprints conserve les IDs anciens. Les documents CORE-008A, CORE-008D, CORE-008B/C et INTEGRATION-BACKLOG sont des constats datés, pas des listes fiables d'implémentations absentes aujourd'hui.

| Historique | État S01 | Reprise |
|---|---|---|
| BUG-CORE-001 | Non reproduit sur site réel ; contrôle d'invalidation conservé | S03 |
| AUD-001 / AUD-002 | Partiel : politiques et masques présents, isolation indépendante / confidentialité dynamique non prouvées | S02/S03/S06 |
| AUD-003 / AUD-004 / AUD-010 | Partiel : statuts et reprise locale historiques, pas de preuve transactionnelle inter-agents | S03/S05/S07 |
| AUD-005 / AUD-006 | Composants génériques présents ; automatisation réelle et effets pro à recetter | S02/S06 |
| AUD-007 / REPO-010-FIX | Node lock présent et cohérence vérifiée ; deux locks Python absents, format et couverture renforcés S01 | Recette locale S01, gate S10 |
| AUD-008 | Contrôle d'index réconcilié avec les fichiers nécessaires ; historique réel non accessible | Revue locale avant push / S10 |
| AUD-009 / AUD-011 | Doctor et CI présents ; smoke complet, licences tierces/redistribution et installateur à vérifier | S09/S10 |
| APP-UX, IA, ASSIST, AUTH-REC | Écrans/plans/test connexion présents, incidents réels documentés dans le backlog | S02–S05 |
| CAP, VIDEO, montage, voix | Pipeline CLI + worker générique présents, branchement et qualité à consolider | S06–S08 |
| BACK, AGENT, UX/Design, SaaS | Contrôleurs et pages persistantes présents : ne pas recréer. Fixtures/stores historiques encore présents ; audit route par route nécessaire | S08–S10 |

API : contrôleurs Applications, Projects, FunctionalPlanning, ManualRecorder, Production, Studio, ExportReview, Voices, Creative, Agents, AgentJobs, Models, Integrations, Workspaces, Collaboration, Billing, CommercialPlans, Session, System ; DbContext et migrations présents. L'ancien inventaire frontend « non implémentés » ne peut pas être appliqué tel quel. UI : APIs projets/applications, billing-store HTTP, persistent-studio-page et StudioDrafts existent ; coexistence de LibraryStore, ScenarioStore, ProductionStore, AdminStore, InfraStore et fixtures dashboard-demo/studio. La seule présence d'une fixture ne prouve pas qu'une route active l'utilise. Examiner les routes réellement actives et les contrats serveur au sprint prévu, ne pas supprimer des dépendances sur simple recherche de noms. Pas de modification API/UI S01.

## Contrôles renforcés (S01)
- Le préflight strict détecte maintenant les sources exécutables omises du manifeste (mjs/ts/py/ps1/cmd), y compris le test de rendu Studio présent mais omis. Les autres assets déclarés restent vérifiés par SHA-256. En mode développement ordinaire, les fichiers ajoutés n'empêchent pas les tests.
- Vérification package-lock : nom/version et dépendances directes, dev et optionnelles cohérentes.
- Locks Python : syntaxe épinglée, noms normalisés uniques, présence des dépendances déclarées et compatibilité des pins exacts. Codes stables sans valeurs de lignes. La présence d'un lock n'est pas une preuve de résolution transitive, des wheels, extras et versions de modèles.
- Garde Git : exceptions exactes pour LICENSE, manifeste, deux lanceurs CMD et image de protection générique inspectée. L'image est validée par hash comme le logo de démonstration ; aucune exception globale pour les images. Les exclusions de secrets restent actives.

## Résultats de recette
- Préflight strict : 225 fichiers.
- Engine : suite complète après corrections preflight/release, 624 tests, 620 réussis, 4 ignorés, 0 échec, ~124 s ; ensuite modification du garde Git et recette ciblée finale des trois fichiers de tests (voir README). Les quatre ignorés ne sont pas validés. 
- Baseline avant modifications : 615/619 Engine ; UI 440/448 réussis, 8 ignorés, aucun échec. Pas de modification UI.
- FFmpeg/FFprobe disponibles, rendu local testé par la suite Engine. Pas de .NET SDK, pas de node_modules ni venv TTS ou Ollama réels utilisables pour recette E2E ; tests Angular de logique uniquement, pas de build Angular. Aucun test staging, Windows, installation vierge, SSO réel, test de connexion ou création de compte.
- Aucun dépôt Git utilisateur ni historique à inspecter : tests garde Git sur dépôts temporaires uniquement. Aucun push.
- Décision : GO développement S02, S01 livré pour recette locale ; NO-GO release stable, les écarts et locks restent ouverts.
