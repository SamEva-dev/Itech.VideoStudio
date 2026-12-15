# BACK-011A — Capture locale multi-pages

Préparation de BACK-011A/B/C/D/E. Le worker SaaS reste inchangé et bloqué après Preflight ; aucun résultat fictif ni transfert distant. Ce lot ne résout pas BUG-CORE-001.

## Recette Windows

Depuis le moteur Node.js, `npm ci`, `npx playwright install chromium`, vérifier `ffmpeg -version` et `ffprobe -version`, puis `npm test`. Copier `config/public-tour.example.json` vers un fichier local et adapter les origines et chemins à une application de test isolée avec données fictives. Les URL ne doivent pas contenir de query ni fragment. Lancer `npm run capture:tour -- config/public-tour.local.json` dans un terminal interactif.

Confirmer chaque navigation et capture, inspecter toutes les images masquées dans la fenêtre locale de revue, confirmer leur conservation puis l'encodage. Les segments sont des captures échantillonnées (1 à 10 fps), encodées en MP4 1080p/30 fps silencieux avec le moteur existant, non des enregistrements natifs fluides à 30 fps. Les fichiers sont dans `output/core/public-tours/<uuid>/`, avec rapport, timestamps locaux par segment et SHA-256 du MP4. Une revue finale reste obligatoire. Aucune publication ou import Studio automatique.

Le profil est local et de confiance. Seules les navigations explicites sont proposées, aucun clic, formulaire, secret ou script distant. Une navigation GET peut néanmoins avoir des effets côté application : utiliser uniquement un environnement isolé. Le masquage ne garantit pas la confidentialité du texte hors champs ; revue humaine indispensable. Le filtrage des origines Playwright n'est pas un pare-feu, notamment en cas de redirection ; isoler le réseau si nécessaire. Sur erreur/refus, le dossier de cette tentative est supprimé ; une interruption brutale peut laisser des fichiers locaux. Aucun changement de schéma, de dépendance, d'AuthGate ou d'API.

Les quatre nouveaux tests utilisent des adaptateurs simulés pour vérifier validation, ordre, empreinte et nettoyage. La capture Chromium réelle et l'encodage réel de ce nouveau parcours restent à valider sur le poste client.
