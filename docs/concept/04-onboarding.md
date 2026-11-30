# Onboarding and user guidance

The first steps decide whether Renate and Ben adopt the product. An assistant leads from the outside in, pre-fills everything that is publicly available and gets the user to a running tablet as early as possible. Everything after that is refinement, not a requirement.

## Flow

![Onboarding: six quick-start steps to a running hallway tablet, followed by optional refinement](../assets/diagrams/onboarding-flow.svg)

Each step comes with a suggestion that you confirm with one tap ("Is this your house?") and can be skipped, interrupted and undone. Step 5 detects smart home systems in the home network and suggests the matching packages.

| Step | For whom | What the assistant suggests | What the user does |
| --- | --- | --- | --- |
| 1 Address | Ben, Renate | Address autocompletion | Confirm the address |
| 2 Find the house | Ben, Renate | Building on aerial image/map, outline, roof, orientation | Tap "Yes, this is my house" |
| 3 Your own area | Ben, Renate | Floors estimated from height | Choose apartment/floor, mark areas as private or shared |
| 4 Rooms | Ben, Renate | Room list from smart home areas | Scan, import a scan from Polycam & co., trace or draw rectangles |
| 5 Smart home | Ben | Detected systems, devices with room assignment | Check the assignment, set roles for child and guest |
| 6 Tablet | Ben, then Mara | QR code for pairing the tablet | Hang up the tablet, done |

Shared areas are stored without neighbours' names, only as "shared".

## User guidance for Renate

- One step per screen, progress visible ("Step 3 of 6").
- "Back" and "Continue later" at any time; progress is saved.
- No jargon: "Your house" instead of "building model", "Connect" instead of "integration".
- Every automatic assumption is shown and can be corrected.
- A moment of success after each step, such as seeing your own house on the map.

## Onboarding and the three-second check

**Onboarding is the path, the hallway check stays the product.** The [market analysis](06-market-analysis.md) advises against building yet another 3D editor; the wish for address, plot, scan and furnishing, however, aims at a rich model. Both fit if the model feeds the check instead of delaying it.

1. **Usefulness first, beauty later.** After step 6 a working tablet hangs in the hallway, even if the floor plan consists only of rectangles.
2. **Automatic instead of drawing.** Public data and the iPhone scan do the work. A free-form 3D editor is not a goal; manual drawing is only the emergency exit.
3. **Every refinement pays into the check.** The orientation explains which windows get sun; the scan shows exactly where the open window is. Textures and furniture are the last, optional stage.

Data sources and scan options are described in the [architecture](05-architecture.md), privacy rules for onboarding in the [guidelines](07-guidelines.md).
