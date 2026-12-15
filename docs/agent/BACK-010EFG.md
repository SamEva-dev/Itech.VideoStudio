# BACK-010E/F/G — sélection et supervision (lot incrémental)

Appliquer après BACK-010BCD. Aucun changement de schéma EF, AuthGate, Common, Emailing, ni du moteur Node. Les migrations précédentes restent requises.

## Comportement
- `POST /api/v1/workspaces/{id}/production` accepte `agentId: null` ou un GUID explicite. Le serveur vérifie dans le workspace : heartbeat <= 2 minutes, non révoqué, outils déclarés (ollama, ffmpeg, ffprobe, playwright:package, kokoro-js:package), au moins un modèle Ollama, affectations exactes. Tous les modèles affectés doivent se trouver sur le même agent dans ce pipeline mono-agent. Sans candidat, HTTP 409, sans fallback payant.
- Ordre : charge active croissante, RAM déclarée décroissante, heartbeat le plus récent, ID stable. Aucune hypothèse de compatibilité GPU/modèle ni test d'inférence. Un agent n'annonçant pas l'activation du worker de production peut encore être sélectionné : activer IVS_PRODUCTION_ENABLED=1.
- Revocation : annule les productions queued/running dans la même transaction. Les productions blocked (checkpoint terminé) ne sont pas supprimées. Les résultats d'anciennes réservations restent rejetés. Pas de migration automatique vers un autre PC, ni interruption forcée des sondes.
- La lecture de la file réconcilie les réservations expirées (et agents révoqués) sous verrou de workspace; l'opération est idempotente. Il n'y a pas de service de réconciliation permanent. Un agent hors ligne peut conserver une production en attente jusqu'à son retour ou annulation manuelle. Au claim, les capacités et les affectations courantes sont revalidées.
- File, historique et dashboard se rafraîchissent par polling de 10 s sans appels simultanés sur une page, avec timeout et rejet des réponses obsolètes. Les chiffres de production se limitent aux 100 dernières entrées. Les anciens graphiques, métriques vidéo et alertes fictives ne sont plus affichés. L'export est un JSON de données réelles; les fixtures inutilisées restent pour les tests historiques. Pas de SignalR.
- Le pipeline reste limité au Preflight, puis blocked/analysis à 10 %. Aucun résultat vidéo fictif.

## Recette Windows / PostgreSQL
1. Recompiler API et UI, appliquer les migrations précédentes si nécessaire; aucune nouvelle migration.
2. Démarrer deux agents avec IVS_PRODUCTION_ENABLED=1; vérifier leurs outils et modèles.
3. Créer une production avec sélection automatique; vérifier l'agent choisi et la progression. Répéter avec un agent explicitement sélectionné. Vérifier 409 pour agent incompatible, révoqué ou hors ligne, et 404 pour identifiant extérieur au workspace.
4. Affecter un modèle absent sur un agent, vérifier qu'il n'est pas proposé. Affecter les modèles à des agents distincts : aucun candidat dans le pipeline mono-agent.
5. Interrompre un agent après réservation, consulter la file après expiration de 2 minutes; vérifier retour en attente, puis échec après 3 tentatives. Révoquer un agent, vérifier annulation immédiate des productions queued/running.
6. Changer de workspace pendant une requête; vérifier absence de données de l'ancien workspace. Vérifier rafraîchissement, export JSON, et SSO.

Tests exécutés en environnement Linux : suites Node et tests statiques/unitaires UI. Tests .NET ajoutés mais non exécutés (SDK absent). Build Angular complet et recette live non réalisés.
