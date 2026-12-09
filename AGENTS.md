# Notes for coding agents

Read [CONTRIBUTING.md](CONTRIBUTING.md) first: personas, tests, translations, Conventional Commits.

## Usability rules for every screen

Every page of the Workbench and of Home follows the rules in [Guidelines → Screens, forms and tables](docs/concept/07-guidelines.md#screens-forms-and-tables). In short:

1. **Use the space.** Fill the width beside the navigation; where a list and the chosen item belong together, use three columns (navigation, list, chosen item with its editing). Nothing scrolls sideways while there is room.
2. **The answer is next to the action.** What a tap opens or changes appears beside it, not further down the page.
3. **A box or dot sits right before its text.** Use `form-choice` for checkboxes and radio buttons; never stretch them with a rule like `.x__field input { width: 100% }`.
4. **Switches say what is on**, in words or with a mark, not by colour only.
5. **The right element, compactly placed.** Short values side by side in a `form-grid`, numbers in short fields, each label once.
6. **Hints stand right under their field** (`form-hint`, linked with `aria-describedby`).
7. **Offer only what makes sense** for the chosen kind, and relations both ways.
8. **Every table is sortable** with `SortHeader` and `useTableSort` from `packages/wall/src/components/SortableTable.tsx`; from 10 rows add `TableFilter`.
9. **Calm look as in Ablago** (motom001/dms).

The browser test `packages/wall/e2e/layout.spec.ts` opens every Workbench page and its forms on a tablet and a wide screen and fails on detached checkboxes and sideways scrolling. Add a new page to its list. Pull requests that change a screen show before and after screenshots.

## Pull requests and CI

Open a pull request as a **draft** while you are still pushing to it and mark it ready for review when it is done. The browser check runs only on ready pull requests, and the runners are shared by all repositories of the account. Put small changes on the same topic into one pull request. See [Operations → GitHub Actions](docs/concept/08-operations-roadmap.md#github-actions).
