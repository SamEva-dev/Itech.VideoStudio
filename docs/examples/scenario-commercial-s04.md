# Présentation d'une application de démonstration

Prérequis : environnement de test, données fictives, profil de connexion local configuré séparément. Ne modifier aucune donnée métier. Le menu réel doit proposer les libellés cités dans ce modèle.

## Scénario : Présenter la page de connexion
Given : Le titre « Bienvenue » est visible
When : Observer le bouton « Continuer »
Then : Le libellé « Continuer » est visible
Narration FR : Bienvenue dans votre espace de travail. Cette page permet d'accéder à votre application.
Narration FR : Suivez les étapes de connexion proposées à l'écran.
Narration EN : Welcome to your workspace. Follow the sign-in steps on screen.
Transition : fade

## Scénario : Ouvrir l'espace de travail
Given : Le titre « Bienvenue » est visible
When : Réaliser l'authentification avec le profil local protégé. Si un choix d'espace apparaît, choisir un espace de démonstration autorisé.
Then : Le titre « Accueil » est visible
Narration FR : Une fois connecté, retrouvez votre espace de travail. Si plusieurs espaces sont disponibles, sélectionnez celui qui correspond à votre activité.
Transition : cut

## Scénario : Consulter les rapports
Objectif : Présenter le menu de consultation en lecture seule
Instructions : Cliquer sur le menu « Rapports »
Résultat attendu : Le titre « Rapports » est visible
Narration FR : Accédez aux rapports pour consulter les informations disponibles.
Repères : ouverture du menu, titre de la page
Transition : cut
