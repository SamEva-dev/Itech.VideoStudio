# BACK-009A — Agent résident, première tranche

## Installation locale (Windows)
Appliquer les fichiers de ce correctif après CONSOL-001D. Recompiler l'API. Aucune migration : le rapport est enregistré dans CapabilitiesJson existant. Depuis le dossier moteur, installer les dépendances existantes avec `npm ci` (Node >=22.16), FFmpeg/ffprobe dans PATH, Ollama en local. Dans la page Agents, créer un agent et relever le workspace, l'agent et la clé (une seule émission). Une identité par processus.

```powershell
$env:IVS_API_ORIGIN = 'https://localhost:PORT'
$env:IVS_WORKSPACE_ID = 'GUID_WORKSPACE'
$env:IVS_AGENT_ID = 'GUID_AGENT'
$env:IVS_OLLAMA_URL = 'http://127.0.0.1:11434'
$secret = Read-Host 'Clé agent' -AsSecureString
$ptr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secret)
try {
  $env:IVS_AGENT_KEY = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($ptr)
  node --experimental-strip-types src/agent/worker.ts
} finally {
  Remove-Item Env:IVS_AGENT_KEY -ErrorAction SilentlyContinue
  [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($ptr)
  $secret.Dispose()
}
```

Remplacer les placeholders. Utiliser un certificat de développement approuvé par Node (NODE_EXTRA_CA_CERTS vers certificat public PEM si nécessaire), jamais désactiver TLS. La clé reste dans l'environnement du processus durant l'exécution ; ne pas la mettre en ligne de commande ni en fichier. Ctrl+C pour arrêter. Ne pas lancer agent:inventory en parallèle. Alternative avec environnement déjà configuré : `npm run agent:run`.

## Recette
Actualiser Agents : dernier heartbeat, inventaire et détails JSON (Hardware, Tools). Arrêter Ollama : rapport null, reprise au redémarrage. Couper API : retries espacés 30 à 300 s. Révoquer agent : HTTP 401 et arrêt. Ctrl+C : arrêt sans nouvelle requête. Pas de redirection HTTP ; HTTP autorisé uniquement pour API loopback. Aucun secret journalisé par le worker. Pas de données GPU, hostname ou utilisateurs collectées.

## Limites
Processus résident au premier plan, pas encore service Windows ni installateur signé. Pas de coffre durable pour la clé, ni polling de jobs. Playwright/Kokoro : présence du package seulement, pas de test d'exécution. FFmpeg/ffprobe : commande -version. Inventaire déclaré, non attestation matérielle. Délai de heartbeat 30 s après chaque tentative réussie ; 429 attend 30 s. Arrêt pendant une sonde locale : jusqu'à 5 s environ. Les sondes sont exécutées sur le poste, aucune commande distante. Tests Node avec doubles réseau, compilation .NET et recette réelle à faire. AuthGate et UI inchangés.
