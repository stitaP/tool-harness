# Goldfish review of boards, epics and cards

The Tool Harness reviews a kanban board the way Google's **Elephant-Goldfish Model** (EGM, Apache-2.0,
<https://github.com/google/elephant-goldfish-model>) reviews a design.
- **The elephant:** the design run and the board, which hold all the context.
- **The goldfish:** reviewers that each read only the document and the source it points at, with no earlier conversation. Gaps and unstated assumptions show to a fresh reader.

```bash
harness kanban goldfish "DineFlow (5)"                      # board + epics + every card not yet built
harness kanban goldfish --card US0429                       # one card
harness kanban goldfish --epic MF042 --resolve              # one epic and its cards, with proposed fixes
harness kanban goldfish --card US0429 --resolve --apply     # write the fixes into the card
```

| level | EGM reviewers (personas + standard) | reads |
|---|---|---|
| board | zoom-out (`zoom-out-standard`) | every epic and card title, summary and files |
| epic | design critic + structural (`feature-spec-standard`) | the epic's goal and its cards' acceptance and checks |
| card | implementation readiness + codebase details (`implementation-readiness-standard`, the zero-decision rule) | the card, the files it touches that exist, the cards it builds on, the project file list, the spec paragraphs it matches |

## Output

- **Findings:** each is Blocker, Major or Nit.
- **Card comments:** each card gets one comment with its Blocker and Major findings, so the worker reads it when the card starts.
- **Report:** `<project>/.stitap/goldfish/<board>-<time>.md` holds every finding, the most severe first.

## Resolve and apply

- `--resolve` runs EGM's resolve step as the elephant, for each card with findings. One call classifies every finding as PROPOSE FIX, CONTEST, ESCALATE or DECLINE, and proposes the card's new acceptance, test cases, files and check.
- `--apply` writes those fields and adds a "GOLDFISH REVIEW CHANGES" note to the card. Running and done cards are never changed.

## Where the prompts come from

- The personas and standards are EGM's own files, read at run time from `vendor/elephant-goldfish-model` (a read-only shallow clone; nothing from it is executed).
- Another checkout can be used with `kanban.egm_path`.
- Updating EGM: `git -C vendor/elephant-goldfish-model pull`.
