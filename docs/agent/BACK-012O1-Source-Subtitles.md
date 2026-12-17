# BACK-012O1 — Source subtitles

Apply after BACK-012N2. Both SRT assets uploaded by the voice-package importer are now referenced at Studio snapshot level. Server checks workspace, Ready state and subtitle kind. References are kept in historical versions and prevent media deletion. No EF migration beyond BACK-012N2 is needed.

The referenced SRT files are original package artifacts, not re-timed exports of an edited Studio. They can be downloaded privately or unlinked (historical versions remain protected). Import refuses a locked subtitle track. Empty timelines clear the pair. Save the draft to persist references. Existing snapshots without the new optional fields remain readable.

QA: import a valid package; save/reload; download FR/EN; confirm the original scene subtitle text and durations are unchanged; unlink/save/restore; attempt deletion of referenced media, foreign workspace and non-subtitle references; verify locked tracks and old snapshots. The orchestrated narration and final rendering remain separate, unfinished work.
