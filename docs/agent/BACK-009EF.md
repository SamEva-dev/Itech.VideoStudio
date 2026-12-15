# BACK-009E/F — Diagnostic distant et historique des tâches

Patch incrémental à appliquer après CONSOL-001A/D et BACK-009A/BCD. Aucun changement dans AuthGate, Common, Emailing, ni dans les anciennes migrations.

## Migration (Package Manager Console)

Après compilation, générer la migration depuis les entités/configurations (ne pas éditer les anciennes migrations) :

```powershell
Add-Migration AgentDiagnosticJobs -Project Itech.VideoStudio.Infrastructure -StartupProject Itech.VideoStudio.Api -Context VideoStudioDbContext
Update-Database -Project Itech.VideoStudio.Infrastructure -StartupProject Itech.VideoStudio.Api -Context VideoStudioDbContext
```

Vérifier avant Update-Database que la migration ajoute `JobsJson` JSONB avec défaut `[]` à `videostudio.production_agents`. Si les migrations CONSOL-001C/D n'ont pas été générées, leurs colonnes peuvent également être présentes : examiner le diff avant application. Sauvegarder la base locale avant toute migration.

## Recette locale

1. Redémarrer l'API et compiler le frontend (`npm test`, `npm run build`).
2. Démarrer l'agent Windows existant avec `scripts/agent/Start-Agent.ps1` (ou `npm run agent:run` avec les variables sécurisées de BACK-009A). Ne pas lancer deux instances portant la même identité.
3. Dans Agents, sélectionner « Lancer un diagnostic ». Actualiser les tâches après le prochain cycle du heartbeat (~30 s hors temps des sondes/réseau). Vérifier l'état et les résultats des sondes. Ollama indisponible = nombre de modèles absent ; zéro = inventaire accessible mais vide. Playwright/Kokoro : présence des packages uniquement. Un diagnostic terminé ne signifie pas que tous les composants sont disponibles.
4. Arrêter l'agent, créer une tâche et vérifier l'état en attente ; redémarrer. Annuler une tâche en attente puis vérifier qu'elle ne s'exécute pas. Tester un compte sans agents.manage, un autre workspace et une clé révoquée.
5. Tester une interruption après réservation : expiration en 2 minutes, nouvelle réservation (au maximum 3 tentatives), ancienne réservation non acceptée. Révocation annule les tâches non terminales.

## Contrat

Interface utilisateur (OIDC + agents.manage) : GET/POST `/api/v1/workspaces/{workspaceId}/agents/{agentId}/jobs`, POST `.../{jobId}/cancel`, DELETE `.../{jobId}` (terminal uniquement). POST création sans paramètres métier. Maximum 100 tâches conservées par agent ; supprimer manuellement des tâches terminales pour libérer de la place.

Agent : POST `/api/v1/agent-jobs/{workspaceId}/{agentId}/claim`, POST `.../{jobId}/complete` avec `leaseId`, `success`, `diagnostic` (rapport borné de booléens et nombre de modèles ou null). X-Agent-Key obligatoire, vérification de la clé hachée et de la révocation sous verrou transactionnel workspace. Aucun shell ou chemin arbitraire, aucun secret envoyé avec la tâche. Pas de redirections HTTP. Une seule réservation active par agent, au maximum 2 minutes, jeton de réservation distinct à chaque tentative. Les résultats d'une réservation expirée ou annulée sont refusés (409). Les utilisateurs ne reçoivent pas le jeton de réservation. Les limites globales de requêtes existantes s'appliquent.

## Limites

Stockage JSONB par agent, volontairement borné, adapté au diagnostic initial seulement ; BACK-010 devra introduire une vraie file de production avec baux renouvelables, idempotence, checkpoints et stratégie de conservation. Le diagnostic peut être exécuté plusieurs fois si la réponse est perdue ; pas de garantie exactly-once. L'annulation invalide le résultat mais n'interrompt pas une sonde déjà démarrée. L'historique conserve le dernier état, les dates, les tentatives et un rapport, pas un journal append-only de tous les événements. Actualisation manuelle, pas de SignalR ni flux de logs. L'expiration est évaluée à la lecture/réservation et persistée à la prochaine mutation réussie. Aucun test de rendu vidéo ou d'inférence. Les tâches vidéo, secrets d'exécution et transferts de fichiers restent à développer. Tests Node et frontend exécutés ; SDK .NET, Angular compilé et recette Windows/PostgreSQL non disponibles dans l'environnement de livraison.
