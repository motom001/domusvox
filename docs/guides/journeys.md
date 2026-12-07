# See a change without trying it out

A pull request with the label `preview` walks the persona journeys (adding the label starts it; main always walks them, so there is a "before"). The same label builds a preview image `ghcr.io/motom001/domusvox:pr-<number>` to try on a NAS. Both are left out without the label to keep the shared runners free. The journeys are short ways through DomusVox as Mara, Renate, Ben and Viktor would take them, with a screenshot after each step. The pictures come from the container image of the change, so the embedded openPlan3D editor is part of them. A reviewer judges a change from the pictures and only tries it out when something looks wrong.

## What the pull request shows

The check **Persona journeys** writes one comment in the pull request and updates it on every push:

- **Changed**: each screen that looks different from main, before and after, with the share of the screen that changed.
- **New screens**: steps that main does not have yet.
- **Stopped**: a journey that could not go on, with the step and the reason, and a picture of the screen at that moment.
- **All journeys, step by step**: folded away, every screen of the change.

The full-size pictures and a page with all of them (`index.html`) are in the artifact **journeys-report** of the run. The screenshots are kept on the branch `journey-screens`; it always holds one commit, `main/` and one folder per open pull request, and a closed pull request's folder is removed.

## The journeys

| Persona | Journey |
| --- | --- |
| Mara | opens DomusVox for the first time and looks around (sample house, room, list, 3D) |
| Mara | sets up her home from an address, up to openPlan3D and back to the Hallway View |
| Mara | looks at her home on the phone |
| Renate | reads the tablet in the hallway: wall mode, floors, large text, high contrast |
| Renate | sees the tablet in the evening (dark) and walks past the calm screen |
| Ben | draws the floor plan in openPlan3D and sees it in 3D |
| Ben | connects Homey (a made-up Homey answered in the browser) |
| Ben | looks for a package |
| Viktor | keeps two houses apart |

They run in German, on the hallway tablet's screen (1280 × 800), at a fixed day and time, with motion reduced. Nothing leaves the machine: map data comes from the made-up town hall in `packages/domusvox-osm/src/fixtures`, every other outside address is blocked. Never use a real address or a real home in a journey.

## Run them yourself

```sh
docker run --rm -p 8080:8080 ghcr.io/motom001/domusvox:next   # or :pr-<number>
npm run journeys -w @domusvox/wall
```

The pictures land in `packages/wall/journeys-out/`. `JOURNEYS_URL` names another address, for example `JOURNEYS_URL=http://nas:8080`. To compare two runs:

```sh
node scripts/journeys-report.mjs --current <new folder> --baseline <old folder> --out report
```

## Add or change a step

Journeys live in `packages/wall/journeys/<persona>.journey.ts`. A step is an action and a `shot("caption")`:

```ts
await page.getByRole("button", { name: "Große Schrift" }).click();
await shot("Large text");
```

- Find things by role and name, the way a screen reader does, and go to a page by its address. Never by position in a menu: menus change.
- Captions are short and in English; they become the labels in the comment.
- A journey shows; the tests in `packages/wall/e2e` check details. Keep a journey to the steps a person would want to see.
- Before each picture the journey waits until the page is still (two equal screenshots in a row), so plans and 3D views are fully drawn.
