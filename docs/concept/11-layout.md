# Layout: Home and Workbench

Every DomusVox page shares one frame: a header bar on top, the views on the left, one large work area on the right. The header switches between two areas: **Home** for everyday life and **Workbench** for setting the home up. The frame follows Ablago, a document app by the same developer, so both feel alike (decision D49).

## Header bar

| Part | What it does |
| --- | --- |
| Logo and name of the home | Shows whose home this is; a link to the start of Home |
| Home · Workbench | Switches the area; framed tabs (D54), the current one filled softly |
| Search | Finds devices, rooms and information (see below) |
| Display | Language, appearance (automatic, light, dark, high contrast) and text size, the same on every page |
| Sign-in | Who is using DomusVox, later with a picture; not there until people can sign in |

## Home

The everyday area, for the Hallway View on the wall and the phone on the sofa.

- **Views on the left:** "Before you leave", floor plan, list, 3D, and "More information". A view changes what the work area shows; it is a link, so the browser's Back works. Views with parts show them as a tree, after Ablago: the floor plan and 3D list the floors (top floor first), so the floor choice is no longer needed in the work area on wide screens.
- **Work area on the right:** the home itself, as a floor plan or in 3D; the same rooms, states and buttons in every view. The title, the status ("Before you leave") and the choice of floor belong to the work area too; the left column holds only the views.
- **Always the own home:** Home shows the home set up in the Workbench; there is no switch to the demo house. Without an own home, Home offers "Set up your home" (a link into the Workbench) and "Try the demo house".
- **More information** lays a panel over the floor plan to choose layers: power (where power flows right now), water, weather, sun, and whatever packages add later. The panel names each layer in words; the house stays visible underneath.

## Workbench

Setting up and changing the home: the setup assistant (address, house, own area, floor plan frame; windows, doors and rooms are drawn in openPlan3D, #206, #207), devices and integrations, data sources, and checking a room scan. On the left the views of the Workbench (set up the home with its steps as a tree: address, house, own area, floor plan frame; edit the floor plan, check a room scan, later settings and loading or removing demo data), on the right the work on them, in the same place and look as in Home. The first run is a guided flow; afterwards every part opens again (rule "assistant and settings are one" in [Interaction elements](10-interaction.md)).

## Divider

Between the views and the work area stands a divider with a grip, as in Ablago. It is a window splitter (WAI-ARIA `separator`): dragged, or with the arrow keys, it makes the views column wider or narrower; Enter or a tap folds the column away and back; Home folds it, End makes it widest. The width is kept on the device and is the same on every page. Narrow screens have no divider, the views are a row there.

## Search by finger

Typing on a wall tablet is slow, so the search mostly works by tapping:

1. A tap into the search field shows chips with kinds of things: lights, heating, windows, shutters, sensors.
2. After one is chosen, a second row asks where: the floors and rooms.
3. The results light up in the work area and are listed next to it, with their buttons.

Typing works as well and finds rooms, devices and information by name.

## On different screens

| Screen | Header | Views | Work area |
| --- | --- | --- | --- |
| Tablet on the wall, full screen, landscape | Calm, one line | A narrow column that folds away to an edge, so the home gets nearly the whole screen | Large; the Hallway View starts on "Before you leave" and the floor plan |
| Tablet or laptop | One line | Column on the left | Large |
| Phone | Name, area switch, search as a magnifier | A row of views above the work area | Full width |

The Workbench on the wall is protected later (for example a PIN), so guests cannot change the setup by accident.

## Steps

1. Header bar with Home · Workbench, Display menu, views column on the Hallway View; the existing pages stay separate pages behind the same frame.
2. 3D as a view inside Home instead of a page of its own.
3. Search by finger.
4. "More information" with its first layers (sun and weather exist already, power once an integration delivers it).
5. Sign-in, once DomusVox has people and roles.
