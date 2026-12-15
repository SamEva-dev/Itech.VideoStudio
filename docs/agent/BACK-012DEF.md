# BACK-012D/E/F — Voix et plan de synchronisation bilingue
Correctif incrémental après BACK-012ABC. Aucun changement API, Angular, AuthGate, migration ou dépendance. Utilise synthesizeNarration, batchBackend Kokoro Python, inspectWav, planScene, sceneCues et formatSrt existants.

## Procédure locale
Conserver le rapport original de capture et ses MP4. Produire narration.json avec narration:capture (BACK-012ABC), puis relire et corriger les textes FR/EN sans changer les identifiants, chemins, empreintes et révision. Préparer l'environnement Python Kokoro existant (.venv-tts, requirements-tts.txt ; voir les consignes TTS du projet), FFmpeg et FFprobe sur PATH. Exemple de profil config/voices/pedagora.json (ff_siwis FR, af_heart EN ; am_michael également accepté en EN ; vitesse 0.8 à 1.2).

```
npm test
npm run narration:voice -- "C:\capture\report.json" "C:\capture\narration.json" config/voices/pedagora.json
```
Confirmer OUI dans le terminal uniquement après revue des textes et des médias, sans données personnelles ou secrets. Aucun appel Ollama dans cette commande. La synthèse utilise le backend Python existant ; les modèles et voix doivent être disponibles conformément à leurs licences. Le backend peut télécharger ses ressources lors du premier usage ; aucun fournisseur IA payant imposé.

## Sortie
Dans output/core/capture-voices/<uuid> : copies MP4 vérifiées, fr/<stepId>.wav et en/<stepId>.wav (PCM 16 bits, mono, 24 kHz), manifest.json compatible avec le moteur scene-render existant, timing.json avec source, profil, durées et plans par langue, fr.srt et en.srt. Les durées sont mesurées via FFprobe. Chaque scène est planifiée à 30 FPS avec durée max(vidéo, audio + 0,4 s), arrondie au nombre supérieur d'images. Le moteur de rendu existant peut prolonger la dernière image ; cette commande ne rend pas la vidéo. Les pistes FR et EN peuvent avoir des durées différentes. Sous-titres répartis sur la durée de la voix selon la longueur du texte (42 caractères/ligne maximum, deux lignes par bloc) ; pas d'alignement phonétique. Pas de publication automatique. La sortie finale n'est créée qu'après réussite ; le dossier temporaire est nettoyé en cas d'erreur gérée, pas nécessairement après arrêt brutal du processus.

## Contrôles et limites
Revalidation du rapport par verifyTour avant synthèse ; correspondance stricte des étapes, chemins, révision et SHA-256 ; vérification des copies vidéo après synthèse. Pas de signature ni de vérification de la révision auprès de l'API. Les six nouveaux tests utilisent des adaptateurs simulés ; Kokoro réel non exécuté dans cet environnement. Les tests existants de FFmpeg restent inclus. Aucune intégration SaaS/agent ou Studio dans ce lot. Le plan de synchronisation est local ; la lecture et le rendu effectifs restent à tester. QA-FINAL-001 : voix réelles FR/EN, prononciation, durée, contrôle des sous-titres, rendu avec prolongation, refus d'approbation, panne TTS, intégrité des fichiers et vérification des licences.
