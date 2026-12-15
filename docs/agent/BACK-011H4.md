# BACK-011H4 — Construction du brouillon Studio

Après H3, sélectionner la production à 50 % et cliquer sur Construire le brouillon Studio. Le serveur requiert studio.edit, vérifie la révision du scénario et les médias privés, crée les scènes dans l’ordre du scénario puis enregistre la première version sous le verrou transactionnel du workspace. Le bouton Ouvrir le Studio ouvre le projet correspondant.

Seul un brouillon jamais modifié (révision 0, aucune scène, aucun clip, aucune version ni revue) est accepté. HTTP 409 sinon. Aucun écrasement ni fusion implicite. Une répétition de la demande après réussite ne recrée pas de version. Les médias restent disponibles pour une association manuelle.

Durée fixe 3 secondes par scène selon le profil scenario-tour actuel (pas de durée FFprobe persistée dans H3). Titres numériques neutres, aucun texte de narration ou sous-titre fictif. La production passe à narration/blocked, 60 %, checkpoint studio_assembled. Pas de publication. Pas de migration.

QA-FINAL-001 : tester ordre, lecture, persistance, version, conflit avec montage existant, révision scénario modifiée, média absent, répétition, permission et isolation inter-workspaces. Compilation .NET et Angular et recette réelle à effectuer sur le poste cible.
