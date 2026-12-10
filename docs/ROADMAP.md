# Staged Plan and Coverage Tracker

Each stage ends with a runnable app, tests passing and this file updated. Features are never removed from the inventory; they only move between statuses.

| Stage | Theme | Contents (feature IDs) | Exit criteria |
|---|---|---|---|
| **S1** | Foundations | A01–A07, A09 (in-app), A13, B01–B03, B05 (blocks), B07 (links), B09, B15, C01, C03, D01, D02 (basic), D04, F03, F04, F08 (local), G01, I01, I03, I04, K05, K07, L01, L02, L03, L05, L08, L09 | Unit + browser checks pass, screenshots reviewed at 3 sizes |
| **S2** | Study core | A08, A10–A12, B02 source mode, B04, B05 highlight, B06, B08, B11–B13, B16, C02, C04–C06, C09, C13, D02–D03, D08, F01–F02, G02–G03, G07–G09, I02, L07 | Flashcard review works offline; links survive renames |
| **S3** | Media | E01–E06, E08, E10–E13, G06, G10–G13, G16, I08, B10, B14, B17, B18, C07, C14, D05, L06 | Audio+notes sync demo; PDF annotate; OCR on-device |
| **S4** | Accounts and sync | F05–F07, K01–K04, K06, C08, C10, C12, D07, G15 | Two devices converge after offline edits; E2EE round-trip test |
| **S5** | Collaboration | H01–H06, B07 (embeds) | Two users co-edit; permissions enforced server-side |
| **S6** | Integrations | A09 (share target), G04, G14, I05–I07, J01–J03, J05, J06, J08, J09, D06, E09, E15 | Clipper and email capture land notes |
| **S7** | AI (opt-in) | M01–M05, E14 | Data-use screen shows exactly what is sent |
| **S8** | Native and polish | G05, J04, J07, E07, H07, H08, L04, C11, full a11y audit | Store builds, widgets, localisation |

## Coverage summary (updated at the end of each stage)

Counts are computed from `FEATURE_INVENTORY.md` by `scripts/coverage.py`.

*(Generated block below.)*

<!-- COVERAGE:START -->
<!-- COVERAGE:END -->

## Stage 1 verification record

*(Filled in after checks run. See bottom of this file.)*
