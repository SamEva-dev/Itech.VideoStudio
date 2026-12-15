# HOTFIX-CORE-007G — Diagnostic avant inscription

Appliquer sur CORE-007F. Aucun changement de dépendances. Les anciens jobs bloqués restent bloqués.

Le navigateur ouvre le formulaire, puis attend une confirmation de capture dans le terminal. Ne rien saisir avant cette confirmation. Revenir au terminal, lire la demande et taper OUI uniquement si la page ne contient aucune donnée sensible. Ensuite approuver la création et effectuer l'inscription fictive uniquement dans un environnement isolé de Panda. Confirmer l'assistance après l'action, pas avant.

En cas de retour d'échec du workflow de capture, `output/core/jobs/<JOB-ID>/capture-diagnostic.json` contient un code et une sous-étape bornés, ainsi que l'indicateur conservateur `accountMayExist`. Le fichier est également affiché par la CLI lorsque disponible. Aucune URL, aucun sélecteur, aucun message d'exception brut n'est écrit dans ce diagnostic. Une divergence de route avant la capture est signalée par CAPTURE_ROUTE_MISMATCH. Une validation négative ou un changement de route pendant la validation peut être signalé par CAPTURE_NOT_APPROVED. CAPTURE_SCREENSHOT_FAILED désigne un échec pendant la capture Playwright. CAPTURE_INVALIDATED signale une invalidation constatée par le contrôle interne. Le diagnostic peut être indisponible en cas de crash, erreur de stockage, ou exception avant le retour du workflow. Le blocage existant demeure.

Après confirmation indépendante qu'aucun compte n'a été créé lors du premier essai, et seulement si l'environnement est réellement isolé, créer un nouveau job avec la commande run. Ne pas reprendre le job bloqué. Si la prochaine tentative échoue, transmettre le diagnostic et le checkpoint après vérification de leur confidentialité. Ne pas relancer run automatiquement.

Tests : npm test (241 tests réussis sous Node 22.16.0). Les nouveaux tests utilisent des doubles Playwright. Aucun accès à PedagoraPilot, aucune création de compte, aucun rendu réel. Ce correctif n'ajoute pas de réconciliation automatique ni de vérification réseau préalable.
