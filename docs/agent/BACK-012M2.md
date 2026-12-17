# BACK-012M2 — worker de narration supervisée (paquet local)

Appliquer après BACK-012O3. Aucune migration : états/checkpoints existants. Le Studio doit être à la révision 1 (montage initial non modifié) et le modèle `narration` affecté au même agent. Le worker ancien ne réserve que le preflight. La file de narration est distincte au niveau du protocole, pas de la table. Le serveur ne reçoit pas de chemins locaux ni de commandes arbitraires.

1. Préparer sur le PC agent un dossier local (ex. C:\IVS\narration-inputs). Créer un fichier `<production-guid>.json` (identifiant affiché dans les détails de production), avec les chemins locaux du rapport de capture, des faits validés et du profil vocal. Exemple :

```json
{"reportPath":"C:/capture/report.json","factsPath":"C:/capture/facts.json","profilePath":"C:/VideoStudio/config/voices/pedagora.json","style":"tutorial"}
```

2. Lancer l'agent dans un terminal interactif avec `IVS_PRODUCTION_ENABLED=1`, `IVS_REVIEWED_NARRATION_ENABLED=1`, `IVS_NARRATION_INPUT_ROOT=C:\IVS\narration-inputs`. Le profil et les faits restent locaux. Configurer le modèle narration dans la page Modèles IA.
3. Dans les détails de la production bloquée à 60 %, cliquer Lancer la narration locale. Approuver les faits et la narration dans le terminal. Le modèle provient du serveur et les hashes/tailles des captures sont contrôlés par rapport aux segments de la production. Le sous-processus de synthèse permet le renouvellement des réservations pendant le traitement.
4. Le chemin du paquet vérifié est affiché localement. Importer le dossier dans Studio (BACK-012NO1/N2/O1), enregistrer, puis confirmer la narration (BACK-012O3). La génération seule ne fait pas progresser à 75 %.

Limites : pas de transfert agent WAV/SRT ni association distante dans ce lot. Entrées préparées manuellement. Aucun replay automatique après expiration ; une nouvelle demande explicite est possible si le montage initial est intact. L'arrêt du sous-processus ne garantit pas l'arrêt immédiat de ses descendants Python/FFmpeg sous Windows. Le serveur ne reçoit qu'un état de génération locale, pas une preuve de provenance du paquet. Recette réelle Windows/Ollama/Kokoro et compilation .NET/Angular à effectuer. Aucun changement AuthGate ou VPS.
