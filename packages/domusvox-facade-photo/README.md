# @domusvox/facade-photo

Suggests the windows and doors of one side of the house from your own photo of it,
locally and without AI. The setup assistant used it in "Windows and doors" until windows and
doors moved to openPlan3D (#207); kept for later use.

1. You tap the four corners of the wall in the photo: top left, top right, bottom
   right, bottom left, seen from outside.
2. The photo is straightened to the length of that side and its floors (3 m each).
3. On each floor, the band between 0.8 and 2.1 m above the floor is compared column
   by column with the usual brightness of the wall. Columns that differ clearly
   (glass is usually darker than the wall, frames lighter) become openings between
   0.4 and 4 m wide. On the ground floor, an opening that also differs near the
   floor is taken for a door.

```ts
import { suggestOpenings } from "@domusvox/facade-photo";

// pixels: ImageData from a canvas; corners in pixels of that image.
const openings = suggestOpenings(pixels, corners, { length: 9.4, levels: 3 });
```

The result is a suggestion: the person checks and corrects it in the front view.
It works best with a photo taken straight from the front in even light; balconies,
shadows and trees can hide or add openings.

## Privacy

The photo is read in the browser and never stored or sent. Only the suggested
openings (kind, floor, position and width in metres) are kept with the house.
Photos of other people's images, such as screenshots of map services, are not
supported; use your own photo.
