# BACK-011H1 — Vérification locale avant import

Appliquer après BACK-011FG. Aucun changement API, Angular, AuthGate ni migration. Node >=22.16, FFprobe installé sur PATH. FFmpeg est requis pour le test d'encodage.

1. Exporter un scénario assisté enregistré, dans un environnement de test isolé.
2. `npm run capture:tour -- --scenario "C:\\chemin\\scenario.json"` ; confirmer les revues locales.
3. `npm run capture:verify -- "C:\\chemin\\report.json"` (rapport racine du parcours, pas rapport de segment).
4. Si le code de sortie est 0, utiliser le rapport original et les MP4 correspondants dans l'import Studio BACK-011FG. Le résultat JSON de la vérification n'est pas un rapport d'import.
5. En cas d'échec, ne pas importer le lot avant résolution. Le vérificateur ne modifie aucun fichier.

Contrôles : rapport de scénario version 1 (workspace, projet, scénario, révision), 1 à 20 segments uniques, chemin relatif borné et sans lien symbolique, taille maximale 50 Mio, SHA-256, flux vidéo unique H.264 1920x1080 à 30 FPS, durée et nombre d'images cohérents. La commande ne publie rien et ne constitue pas une attestation de provenance. Elle suppose un répertoire local de confiance, non modifié pendant la vérification ; aucune signature ni garantie contre les modifications concurrentes. Le contrôle FFprobe vérifie les métadonnées, pas le décodage de chaque image. La revue humaine et les contrôles côté import demeurent nécessaires.

Tests : `npm test`. Le test de média réel est ignoré si FFmpeg/FFprobe sont absents ; le test de lien symbolique est ignoré sous Windows. Le lot ne débloque pas l'orchestrateur après Preflight, n'automatise ni le transfert ni l'association des scènes, ne résout pas BUG-CORE-001 et ne fournit pas encore la reprise par segment. Aucune recette Chromium réelle effectuée.

## Points à reporter au cahier de recette final
- Parcours complet : scénario, capture, revue, vérification, import, association, sauvegarde et prévisualisation.
- Cas négatifs : rapport incorrect, fichier altéré, fichier non vidéo, fichier manquant, révision obsolète, permissions et isolation, annulation et interruption.
- Recette finale sur applications de test PedaPilot, LocaGuest, MobiOne, VPS Control Center ; vérifier également narration FR/EN, montage et export final, une fois ces moteurs intégrés.
