# BACK-011F/G — Import manuel des captures vérifiées

Après BACK-011CDE. Réutilise MediaController, PrivateMediaStorage, StudioHandler et PrivateMediaPreview. Pas de migration.

1. Exporter un scénario assisté, effectuer la capture locale et revoir les images comme auparavant.
2. Ouvrir le projet correspondant dans Studio, sélectionner ou créer une scène.
3. Importer report.json, choisir un segment, puis sélectionner son fichier MP4 local (50 Mio maximum). Confirmer la revue et l’autorisation.
4. Vérifier et transférer, puis associer à la scène. Enregistrer le Studio (révision optimiste existante). Prévisualiser le média privé.

Le navigateur vérifie la SHA-256 du MP4 par rapport au rapport, puis l’API compare l’empreinte calculée à la valeur optionnelle `expectedSha256` avant de rendre le média Ready. En cas de divergence HTTP 422, le fichier est supprimé si possible et la réservation Pending reste supprimable après 15 minutes. Les uploads ordinaires restent compatibles. Le rapport est un document local non signé et ne prouve ni provenance ni autorisation; la révision du scénario n’est pas revérifiée par le serveur. L’import ne publie rien. Le segment est lié par MediaId après enregistrement du Studio; les métadonnées du rapport ne sont pas persistées, la durée de la scène reste indépendante. Si l’utilisateur quitte la scène après transfert, le média reste dans la bibliothèque privée et peut être associé manuellement ou supprimé. La prévisualisation existante est limitée à 50 Mio.

Limites : import manuel, pas de transfert agent, reprise réseau, import par lot, contrôle d’intégrité à chaque lecture ou orchestration distante. Les tests de navigateur et PostgreSQL restent à effectuer.
