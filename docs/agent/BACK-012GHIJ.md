# BACK-012GHIJ — Editorial styles, targeted regeneration and text import

Incremental patch after BACK-012DEF. No database migration or new dependency. No AuthGate changes.

## Local workflow

1. Generate a reviewed capture report using the existing workflow.
2. Prepare reviewed bilingual facts (BACK-012ABC).
3. Run `npm run narration:capture -- "C:\capture\report.json" "C:\capture\facts.json" qwen3:8b "C:\capture\narration.json" commercial`.
   Optional final style: tutorial (default), commercial, training, demo. Style is an additional instruction to the existing Ollama client; the facts-only policy is retained.
4. Review the text and quality entries. `estimatedSeconds` assumes 150 words/minute; `exceedsCapture` flags a possible overrun, not a measured audio duration or a rejection. Actual durations come from BACK-012DEF.
5. Regenerate one scene with `npm run narration:regenerate -- "C:\capture\report.json" "C:\capture\narration.json" STEP_GUID "C:\capture\narration-v2.json" tutorial`. The capture report is verified, and the original draft is not overwritten. The model stays the same. Both languages of the selected scene are regenerated. Other scenes are unchanged. The optional style applies only to the selected scene; its override is recorded on that scene. Human review is required again.
6. In the persistent Studio for the corresponding project, select Import FR/EN narration and choose the draft JSON. This works with a Studio constructed from capture step IDs (BACK-011H4), not arbitrary manually-created scene IDs. The UI checks the current workspace, project, scenario revision fetched from the API, scene IDs, media references and voice-track lock. The user must verify the media corresponds to the report; the UI does not compare the media hashes to the actual stored assets. Confirm replacement, review the text, then Save. Undo is supported. Import does not modify subtitles, media, timing, other tracks or approval state directly; the existing Studio save/review workflow applies.
7. To generate actual audio, run the existing `narration:voice` command against the reviewed draft. This remains a separate local workflow. There is no WAV upload/association, voice selection in the persistent UI, automatic regeneration from Angular, or orchestration of narration yet. Do not treat imported text as synchronized audio. If text is edited in the Studio, the local draft is not updated automatically.

## Tests

Engine: 366 pass, zero failures, including 4 new editorial tests using a simulated Ollama client. Frontend: 231 pass, 2 skipped, zero failures, including 3 new import tests. The previous orphan removal script (CONSOL-001A) must have been applied; the two unused files were present in the base and were removed from the local test tree. Full Angular compilation and real inference have not been performed. Final E2E recipe remains QA-FINAL-001.

## Remaining work

Secure transfer and persistence of per-language audio and subtitle assets, binding hashes and text revisions, voice selection, server-side consistency checks, real timing and quality checks, and integration into the production worker. No factual or linguistic correctness guarantee from the estimated duration check. No automatic publication.
