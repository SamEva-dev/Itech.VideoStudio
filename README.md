# Itech.VideoStudio — VIDEO-001
Socle local indépendant. Aucun appel vers Pedagora, aucune capture, aucun secret requis.

## Windows (PowerShell)
Installer Node.js 22.16+ (Node 22 LTS recommandé), Ollama et FFmpeg (incluant ffprobe). Redémarrer le terminal après installation.

```powershell
node --version
ollama pull qwen3:8b
winget install Gyan.FFmpeg
npm test
npm run config:check
npm run doctor
```
Si Ollama n'est pas démarré, lancer son application Windows ou `ollama serve` si aucun serveur n'est déjà actif. Aucun npm install nécessaire dans ce lot. Le runtime TypeScript utilise le type stripping Node (avertissement expérimental possible). Les tests n'exigent pas Ollama.

Le diagnostic retourne 0 si tous les prérequis contrôlés sont disponibles, 1 sinon. Playwright et Kokoro sont reportés aux sprints correspondants. La validation staging est un garde-fou de configuration, pas une isolation réseau; une allowlist stricte des origines et redirections sera nécessaire avant toute navigation réelle. Le cahier QA demeure dans le projet source, ne pas copier ses identifiants dans ce dépôt. Les dossiers sources, scenarios, branding et output sont réservés aux lots suivants.

## Validation
- npm test : 6 tests de validation de configuration.
- npm run config:check : valide le profil Pedagora.
- npm run doctor : contrôle Node, ffmpeg, ffprobe, API Ollama locale et modèle configuré.

## VIDEO-002 — Ollama (0.2.0)
Appliquer le ZIP à la racine du projet VIDEO-001. Aucun npm install nécessaire.

```powershell
npm test
npm run config:check
npm run ai:models
npm run ai:generate
# Autre modèle ou brief :
npm run ai:generate -- config/pedagora.json sources/briefs/VID-013.json qwen3:8b
```
Le résultat est un brouillon JSON dans `output/pedagora/drafts/`, sans écraser un fichier existant. Le brief VID-013 est une proposition manuelle simplifiée, pas une extraction exhaustive du cahier QA. Ne fournir que des briefs sans secrets ni données personnelles. Le moteur conserve les actions et résultats attendus du brief et demande seulement les titres et narrations bilingues à Ollama. Le contenu généré doit être relu; aucun résultat métier n'est vérifié à ce stade. Le délai HTTP maximal est de 180 secondes par requête; une réponse invalide ou incomplète échoue sans créer de brouillon. Les tests simulent le client IA; une exécution réelle sur Windows reste nécessaire. Aucun accès à Pedagora ou génération audio/vidéo dans ce lot.

## Baseline CORE-008B (développement)

Les sections historiques ci-dessus ne sont pas un guide d'installation complet du moteur actuel. Voir [installation et hygiène Git](docs/setup/CORE-008B.md), [inventaire des composants tiers](docs/setup/THIRD-PARTY.md) et [audit CORE-008A](docs/audit/CORE-008A.md). Avant commit, vérifier l'index avec `node scripts/check-repository.mjs`. Ne pas publier de données QA ou vidéos; aucune version stable n'est approuvée.
