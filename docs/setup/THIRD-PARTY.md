# Inventaire des composants tiers — revue commerciale à compléter

Inventaire issu des imports, scripts et configurations du moteur. Les licences indiquées comme usuelles sont des pistes à vérifier sur la version réellement installée, pas une validation juridique ni une autorisation de redistribution. Ne pas inclure les binaires, modèles, polices ou assets tiers dans le dépôt moteur.

| Composant | Usage | Vérification requise |
|---|---|---|
| Node.js / npm | Exécution et gestion des paquets | MIT pour Node.js, licences des composants embarqués et notices de la distribution |
| Playwright / Chromium | Navigation et capture | Apache-2.0 pour Playwright; notices et licences Chromium et dépendances |
| Python | TTS et import OOXML | PSF et notices de distribution |
| Kokoro 0.9.4 | TTS Python | Licence du paquet et des dépendances, modèle hexgrad/Kokoro-82M et voix séparément |
| misaki, numpy, soundfile, torch et dépendances | TTS | Inventaire exact issu du lock, licences natives (libsndfile notamment), notices |
| eSpeak NG | Phonémisation | GPL et modalités de distribution de la version utilisée |
| Ollama | Inférence locale | Licence du logiciel et du modèle séparément |
| Qwen3:8b | Narration | Vérifier modèle exact, quantification, provenance, licence et notices |
| FFmpeg / FFprobe | Encodage et analyse | Configuration réelle `ffmpeg -version` et `ffmpeg -L`, LGPL/GPL/nonfree selon build, codecs et brevets selon distribution et territoires |
| Arial / DejaVu | Habillage | Police système non redistribuée; droits d'usage et intégration dans les médias à vérifier |
| Logo synthétique et Brand Kits | Habillage | Provenance, droits des marques et autorisation des clients |
| ZIP Lovable | Futur frontend | Audit distinct des licences, composants et assets au FRONT-MIG-001 |

Aucune licence du code Itech n'est imposée par ce lot. Le propriétaire doit choisir la licence et les conditions commerciales. Avant livraison d'un agent installable : SBOM pour versions réelles, notices, droits de redistribution, stratégie de distribution des modèles et bibliothèques, validation juridique si nécessaire. Un outil installé par le client et un outil redistribué avec l'agent n'ont pas nécessairement les mêmes obligations.
