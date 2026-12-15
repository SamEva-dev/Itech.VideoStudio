# BACK-012ABC — Narration bilingue des captures vérifiées

Correctif incrémental après BACK-011H4. Aucun changement API, Angular, AuthGate ou migration. Réutilise OllamaClient, verifyTour et draftNarration. Exécution locale supervisée, sans appel cloud ni synthèse vocale.

## Procédure
1. Produire un report.json avec capture:tour ou l'agent supervisé. Conserver les MP4 à leur emplacement relatif.
2. `npm run capture:verify -- "C:\capture\report.json"`.
3. Créer facts.json à partir de l'exemple fourni : recopier source (workspaceId, projectId, scenarioId, revision), puis chaque stepId et sha256 exacts du rapport. Écrire des faits observés, sans secrets, dans les deux langues. Un seul objet par segment, 350 caractères maximum par langue. Ne pas inventer d'action ou résultat.
4. `ollama list` puis choisir un modèle local installé, dont la licence exacte est compatible avec l'usage prévu.
5. `npm run narration:capture -- "C:\capture\report.json" "C:\capture\facts.json" qwen3:8b "C:\capture\narration.json"`. Utiliser un fichier de sortie inexistant. Vérifier les faits affichés, saisir OUI uniquement après contrôle de confidentialité.
6. Relire le brouillon FR/EN et vérifier le sens, les faits, le style et les données personnelles. Le brouillon reste non approuvé pour publication. Aucun audio créé.

La commande vérifie réellement les MP4 par FFprobe et SHA-256 avant les appels IA. Seuls les faits bilingues validés sont transmis au modèle, pas les images, identifiants, URL ou fichiers (sauf si l'opérateur les a inclus dans les faits). Le modèle doit être présent dans /api/tags ; aucun téléchargement ni fallback payant automatique. La présence locale ne garantit pas la licence ou la qualité du modèle. La sortie conserve les références de capture et respecte leur ordre. La durée vidéo est conservée à titre informatif ; la synchronisation audio n'est pas implémentée. L'API n'est pas consultée pour vérifier la révision actuelle, et le rapport n'est pas signé. L'approbation locale ne prouve pas automatiquement l'exactitude des faits ou des textes générés. Les tests utilisent un client IA simulé ; aucun serveur Ollama réel disponible dans l'environnement de développement. La génération depuis Angular, l'affectation automatique des modèles du workspace et l'enregistrement du brouillon dans Studio restent ouverts. QA-FINAL-001 : tester avec les applications de démonstration, contrôler bilinguisme et absence d'invention, modèle indisponible, révision/hash incorrect, refus de revue et conservation du montage existant.
