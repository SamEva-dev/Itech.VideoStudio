# BACK-012NO1 — Import groupé de narration vérifiée (intégration partielle N/O)

Base : Itech.VideoStudio.zip et correctifs incrémentaux jusqu'à BACK-012M1. Les itérations suivantes sans ZIP ne sont pas incluses. Aucun changement de l'API .NET, d'AuthGate, des migrations ni des dépendances.

## Vérification locale

Dans le moteur, après installation des prérequis déjà documentés (Node >= 22.16, FFmpeg/FFprobe, Ollama et Kokoro pour la génération) :

```powershell
npm run narration:package -- "C:\capture\report.json" "C:\capture\facts.json" qwen3:8b config/voices/pedagora.json tutorial
npm run narration:verify -- "C:\chemin\paquet-genere"
```

Sélectionner le dossier exact indiqué par la première commande, contenant `inventory.json`, `manifest.json`, `timing.json`, les sous-dossiers `fr`, `en`, les copies MP4 et les SRT. La vérification compare les empreintes des fichiers inventoriés et des copies vidéo, contrôle les WAV avec FFprobe et recalcule les durées et les SRT. Elle ne constitue pas une attestation signée de provenance ; la revue humaine reste indispensable. Les données doivent rester dans l'environnement de test autorisé.

## Import dans le Studio

1. Ouvrir le projet correspondant avec les scènes déjà construites à partir des captures.
2. Vérifier les narrations et écouter les WAV localement. Dans le Studio, sélectionner « Importer un dossier de narration FR/EN » et choisir le dossier du paquet entier (sélecteur de dossier Chromium).
3. L'interface contrôle l'inventaire, les empreintes WAV/SRT et métadonnées, le workspace/projet/scénario et la révision, puis compare les empreintes des vidéos aux médias privés associés aux scènes. Elle ne transmet aucun MP4, SRT ni fichier de métadonnées à l'API.
4. Confirmer le remplacement des textes et voix. Les WAV sont transférés séquentiellement via l'API de médias existante, qui vérifie également SHA-256. Un média audio Ready de même empreinte/taille est réutilisé s'il est trouvé dans la bibliothèque. Les 429 sont retentés au plus deux fois, en respectant le délai Retry-After borné à 120 s. L'API limite par défaut à cinq uploads/minute ; un lot de nombreuses scènes peut être lent.
5. En fin de lot, la révision du scénario est revérifiée. Les textes et les identifiants audio sont ajoutés au brouillon local en une opération Undo. Cliquer sur Enregistrer pour persister le montage via le contrôle de révision Studio existant. Les autres propriétés des scènes, sous-titres déjà édités, ordre et durées restent inchangés.
6. Si un transfert échoue, aucune modification du brouillon n'est effectuée. Les médias déjà créés restent dans la bibliothèque privée ; la réimportation recherche les médias identiques. En cas de conflit de révision Studio, ne pas écraser le montage distant : recharger puis recommencer après vérification.

## Limites / QA-FINAL-001

- Import initié par l'utilisateur, pas par l'agent ni l'orchestrateur. La production reste bloquée à 60 % ; pas de checkpoint serveur de narration.
- SRT vérifiés localement et dans le navigateur (intégrité seulement), non stockés dans le SaaS. Pas de modification automatique des durées ni de lecture audiovisuelle synchronisée.
- Déduplication applicative par recherche dans la bibliothèque ; pas d'idempotence transactionnelle serveur, des imports concurrents ou réponses perdues peuvent créer des doublons. Un upload interrompu peut laisser une réservation Pending selon le comportement existant.
- Le navigateur vérifie les empreintes du paquet mais ne lance pas FFprobe ; exécuter la commande locale. Les empreintes ne prouvent pas la fidélité des voix aux textes. La comparaison des vidéos utilise les métadonnées d'empreinte enregistrées par le serveur, pas une nouvelle lecture des octets stockés.
- Vérifier les droits, les pistes verrouillées, les scénarios obsolètes, les mauvais workspaces, les empreintes incorrectes, la perte réseau, les conflits de révision Studio et les limites de quotas. Tester également sur un véritable navigateur avec API, PostgreSQL, Ollama et Kokoro. Aucun déploiement VPS.

## Tests

`npm test` dans le moteur et l'UI. Les tests de la nouvelle logique d'import utilisent des fichiers de test, pas l'API réelle. Un test local du vérificateur utilise FFmpeg pour générer un WAV PCM et FFprobe pour le contrôler. La compilation Angular nécessite les dépendances et la version Node compatibles du poste de développement.
