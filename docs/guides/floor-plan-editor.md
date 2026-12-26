# Edit the floor plan

Room scans are rarely perfect: a wall a little off, a corner that does not meet, a room that does not sit cleanly in the house. In the Workbench, **Edit the floor plan** lets you fix that, or draw a floor plan without any scan. It works by finger on the tablet and by keyboard.

## Start

- A house with nothing drawn yet first asks **How do you want to start?**: draw the walls right here (where they close, a room appears by itself), start from a template (laid into your outline when one fits; the outline stays), measure with a laser (laserlog) or load a room scan. Every way ends in the same floor plan.
- While you draw your first floor plan, three steps stand above it: walls, doors and windows, and a look at your home as the hallway tablet shows it. Each gets its tick by itself. **Hide the steps** puts them away for good.
- With your own home from **Set up the home**, the editor shows its walls. Every change is saved in this browser right away.
- Without your own home, it shows the demo house. You can try everything; nothing is saved.
- A floor without walls offers **Walls around the rooms** (from drawn or scanned rooms) and **Walls along the house outline** (from public map data).

## Bring your plan from another planner

Started your home in Sweet Home 3D, Floorplanner, magicplan, Planner 5D, RoomSketcher or another planner? Choose **Bring your plan** under **How do you want to start?**, or open `plan-import.html`.

- **Where did you start?** lists the programs. Choosing one is optional: it says how to get the file out of that program, and whether that program charges for the export.
- Drop the file or ZIP. DomusVox recognises it by its content, not by its name, and says what it is.
- A home from Sweet Home 3D (`.sh3d`, saved by version 5.3 or newer), a Floorplanner project (the ZIP from **Quick Export** with FML, or the `.fml` file) and a file from 3D Floorplan are read right there: you see what comes over and what stays behind, and take it over as a new version. From Sweet Home 3D come the levels as floors, walls with thickness and height, rooms with their names, doors and windows in their walls, and furniture as blocks of its size in its room. Curved walls come over straight; lights, labels, dimension lines and the background image stay behind. A Floorplanner project brings the same, from the first design of each floor; its furniture comes as plain blocks, because the file does not say what a piece is.
- An openPlan3D plan, a room scan or a picture of the plan leads to the page that reads it.
- An IFC building model (`.ifc`, IFC2X3 or IFC4) from the architect or from magicplan is read there too: storeys become floors, spaces become rooms with their names, and walls, doors and windows come with their sizes. Furniture stays behind. A model from magicplan counts as a scan, one from a planning program as a plan.
- CAD drawings (DXF, DWG) are recognised but not read yet. Until then, draw the rooms over a screenshot or PDF of the plan.
- The file is read in this browser. Nothing is uploaded.

## Simple view and more tools

At first the editor shows only what most people need: draw and divide rooms, put in doors and windows, undo, zoom. **More tools** adds drawing single walls, snapping, angles, lengths, finding rooms from walls and walls by numbers; the choice is kept in this browser.

## Draw rooms

The quickest way to the inside of your house: **Draw rooms** is on from the start. Choose what the room is (kitchen, bathroom, hallway …), then drag from one corner of the room to the opposite one, or tap an empty spot for a room of a typical size for its use. It lines up with the walls and the house outline nearby, and you fit it afterwards. The walls appear by themselves, and rooms next to each other share their wall. A room drawn inside walls that are already there splits the rest off as a room of its own. Drawn over a room that has no walls yet, that room gets them and keeps its name. **Add a room by numbers** does the same without pointing: a corner, the width to the east and the depth to the south (left empty, the typical size). Rooms are tinted by their use; the name always says it too.

## Change a room as a whole

Tap a room to choose it: it shows its size, and a handle on each side. Drag a handle to make the room bigger or smaller; a room next door that shares that wall changes along. A wall that carries on past the room's corner stays where it is and gets a short wall to the moved side. Drag the room itself (with **Select and move**) to move it as a whole. **Size and place** in the room list, or a long press or right click on the room, opens its width and depth as numbers, and buttons that move it 10 cm at a time. Every step can be undone.

## Divide rooms

**Divide rooms** splits a room with a wall: choose what the new part is, then draw a line across the room. It need not touch the walls; it is carried on to them. In the room list you can give every room its use; a room whose name only said what it was ("Room 3", "Kitchen") takes the new word as its name.

## Draw walls

Choose **Draw walls**. Drag from one corner to the other, or tap the start and then the end. The wall snaps to corners first, then to the corners of the house, then onto walls and the outline, and lines up straight with its start. A circle shows where it snaps, and the text above the plan says to what. **Snap to corners and walls** switches this off.

An end that lands in the middle of a wall splits that wall, so both are connected.

## Change walls

Choose **Select and move**:

- Drag a wall to move it. The walls connected to it stretch along.
- Drag a dot to move a corner. All walls meeting there follow.
- In the panel: type an exact **length** (a comma works too) and choose which end stays; move the wall by 10 cm in a compass direction; **Split in the middle**; **Delete wall**. Doors and windows stay in their wall.

**Undo** and **Redo** take back every step (also Ctrl+Z and Ctrl+Y).

## Doors and windows

Choose a wall, then **Add a door** or **Add a window**: it goes into the middle of the wall. Drag it along the wall, or choose it in the list and type its width and its distance from one end of the wall. **Towards …** slides it by 10 cm; the arrow keys do the same on the chosen door or window. It always stays inside its wall and belongs to the rooms on both sides.

## Put in doors, windows and passages

Above the plan, **Door**, **Window** and **Passage** can be dragged onto a wall; they snap into the nearest one. Or choose one and tap the wall (or choose the wall in the list, with the keyboard). Doors and windows show their leaf and the arc it sweeps: a door opens towards the side you put it from, a window into the room. In the properties box, **Hinge on the other end** and **Open to the other side** flip it, and a sentence says how it opens.

## Rooms from walls

**Find rooms from walls** turns every area the walls close in into a room. A room that was already there keeps its name, devices and furniture and takes the shape of its walls; a new area becomes "Room 6" and so on, which you rename in the list of rooms. A room the walls do not close in all around is named above the plan, so you can close the gap. Every wall and door then knows the rooms on its sides.

## Gaps and removing rooms

Rooms are only found where walls close all around. A wall end that meets no other wall is marked with a red ring and a number, and the box above the plan says how many there are; **Where are the gaps?** lists each with the distance to the next wall. **Close gaps** fixes what room scans typically leave: walls that cross are cut where they cross, ends a few centimetres apart meet, a wall that stops short (up to 30 cm) is carried onto the next wall, a short stub that runs past a wall is trimmed, and a gap of up to 2 m between two walls in line becomes a wall with a passage. A wall drawn over part of another counts as one wall.

Each room in the room list has **Remove**. Its furniture goes with it; a room that still has devices stays until they are moved. Undo brings it back.

## Look closely

Each wall shows its length beside it; **Lengths** switches the numbers off. Zoom with the mouse wheel, two fingers, or **−**, **Show all** and **+**. When zoomed in, drag an empty spot (or use the middle mouse button) to move the plan.

## Angles

Every corner where two walls meet shows its angle: a small square for a right angle, else an arc with the degrees. A corner that is nearly but not quite 90° is marked in red, and a box above the plan offers **Make them 90°**: the shorter wall of each such corner turns about it and keeps its length. **Angles** switches the marks off.

## Properties right at the wall

Right-click a wall, door or window, or hold a finger on it, and its properties open right there: length, thickness and height of a wall, or kind, width, distance from the end, height and sill height of an opening. **Apply** takes all changes at once and can be undone. From the box you can also put in a door or window, split the wall or delete it. With the keyboard, press the menu key (or Shift+F10) on a wall in the list. Escape closes the box.

## Save and load

Under **File**, **Save as DomusVox file** keeps the whole house as a JSON file, and **Load a DomusVox file** reads it again (undo brings back the plan before). **Save floor as 3D model (GLB)** writes the floor shown as walls, doors, windows and room floors, named the way room scans name them ("Wall0", "Door1", "Floor_Kitchen"); other 3D tools open it, and the room scan check reads it again. Everything happens in the browser; nothing is uploaded.

## Earlier versions and other homes

Every change here is kept as a version of the open home. Under **Workbench → Homes**, **Change** next to a home lists its versions with time and origin; **Go back to this** makes that state the newest one again, so nothing in between is lost. The same view keeps several homes apart, for example your own and a quick try with another address.

## Furniture and 3D in openPlan3D

In the DomusVox container openPlan3D comes along and opens right here: **Edit here in openPlan3D** shows it in the work area, with your plan, in your language; the header and the views stay. The outer walls from your address arrive locked, so they stay as measured; unlock one in openPlan3D if it really has to move. A plan turned to the compass is laid straight for openPlan3D and turned back on the way home. Further buildings on your plot, such as a garage, come along as their own walls, and the parcels you chose show as a dashed outline; both stay in openPlan3D and do not change the house here. Every save there comes back here at once, without any file; Above it, you see at all times whether everything fits together, with a hint on what to do. The outline of the house shows on every floor as a dashed line that walls snap to, and the parcels on the ground floor; a room that sticks out of the house is marked in red, and **Show** takes you to it. If the house really is built out there, such as with an oriel, **That’s right** stops the hint for that room. Earlier states come back through the version history (the clock) in openPlan3D. There is no "Done": everything is taken over already. When a drawn piece is tied to something in DomusVox (the fuse box, a network device, the boiler, a heating manifold, a stopcock), selecting it in openPlan3D shows a button under **Equipment** that opens its page; there, **Show in the floor plan** brings you back here, on the right floor, with the piece selected in the middle. Where openPlan3D is not shipped (the online demo), the plan opens in the simple editor described below. openPlan3D's own project is kept, so furniture and materials are there again next time, as long as the walls have not been changed here since; room and piece names you change here are put into it. If a save in openPlan3D takes a room out, the bar above names it, with its devices and the room they are in now; Undo in openPlan3D brings it back. The furniture of your installed packages is in openPlan3D's object list under **From your packages**; a placed piece keeps its model, licence and source in the openPlan3D project and comes back here as that package element. In its properties you choose its look (say mirror instead of closed fronts), its colours and parts to switch on or off, such as the backrest of a bar stool; all three come back here with it. Nothing leaves your DomusVox server.

Without the container, for example in the demo on the website, openPlan3D opens in a new tab instead:

[openPlan3D](https://openplan3d.com) is a free floor plan editor (MIT licence) with furniture from a catalogue, a 3D view, materials, DXF and PDF. **Open in openPlan3D** hands it the plan of the whole house: walls, doors, windows, passages, furniture and the rooms with their names, each floor as a story. The plan travels in the link after the `#`, which the browser never sends to a server, and openPlan3D keeps it in the browser; no address or device goes along.

To bring it back, export it in openPlan3D as JSON or as a project ZIP and choose that file with **Bring back from openPlan3D**. On the floors in the file, its walls, doors, windows and furniture replace those here, and the rooms are found again: a room that stays where it was keeps its name and devices, and names given in openPlan3D come along. Undo takes it all back. **Where openPlan3D runs** takes the address of an openPlan3D hosted at home.

## Check the floor plan

Above the editor DomusVox says how many things are still worth a look, and in the plan each of them shows as a small dot at its spot with one short line why: red for a probable mistake, amber for something unusual. **Check the floor plan** opens the list beside the plan: for all floors or one, optionally also for barrier-free living (DIN 18040-2). Each finding says where it is, what does not fit and what to do; **Show** takes you to the spot. What is right as it is, such as a balcony with nothing under it, you confirm once with **Meant so**. It moves down to **Accepted** and stays quiet until something changes at that spot; **Check again** brings it back. A probable mistake, such as a room without a door, cannot be confirmed. The check also makes sure every floor leads outside, through a door out or a stair to a floor that has one, and that no window has its lower edge below the ground; for a basement window with a light well in front, choose **Meant so**. Below the summary, **What was checked** says how many rooms, doors and windows, hallways and bedrooms the check looked at, with the extras switched on; rooms without a room type are named, as smoke alarms and sockets cannot be checked there. Where outer walls do not stand with their outer face on the house outline, say because they were drawn centred on it, one finding per floor says so; there you enter the thickness of the outer walls (easiest measured at a window reveal) and **Align** puts them right, with inner walls meeting them growing along. **State, for the building code** sets which state building code the findings name; setting up from an address fills it in already (only the state, never the address). In Berlin and Brandenburg every habitable room except the kitchen needs a smoke alarm, elsewhere the rooms people sleep in; in both cases also the hallways out of them.

The check also looks at the lines and pieces in the plan. A cable or pipe must lie in a wall that stands as high as the line, in a ceiling over a room or in a floor: not above a balcony's parapet or beside a knee wall, and not across a door or window. A piece on an upper floor outside every room floats in the air. The door of a fridge, dishwasher, oven, washing machine or wardrobe needs room in front to open, a fridge its full width, a wardrobe half its width. In front of the kitchen counter 1.20 m stay free (DIN 18011), at the foot and head of a stair 0.80 m (DIN 18065). A door of one swinging leaf is rarely wider than 1.10 m inside and 1.25 m outside. A television, cupboard, shelf or fridge within 0.50 m in front of a window and higher than its sill takes the light; below the sill it is fine. The frame of a wall-hung toilet stays at least 5 cm under the sill of a window behind it. Pieces with a usual height are checked against it:

| Piece | Underside above the floor | Source |
| --- | --- | --- |
| Socket | 0.15 to 1.25 m, usually 0.30 m; above a worktop 1.05 to 1.15 m | DIN 18015-3 |
| Light switch | 0.80 to 1.20 m, usually 1.05 m; barrier-free 0.85 m | DIN 18015-3, DIN 18040-2 |
| Smoke alarm | on the ceiling | DIN 14676-1 |
| Ceiling lamp | on the ceiling | usual |
| Pendant light | 1.20 to 2.60 m; over a table 0.60 to 0.80 m above it | usual |
| Radiator | 0.05 to 0.60 m, usually 0.15 m | usual |
| Television | 0.35 to 1.30 m, the screen's middle at eye height when seated | usual |
| Wallbox | 0.60 to 1.40 m, the plug at about 1.20 m | manufacturers |
| Garden socket | 0.20 to 1.20 m | usual |

With a waste water riser drawn (in the editor: line tool, **Riser**, with the height it comes out at on each floor), the check also looks at every sink, toilet, shower, bathtub, washing machine and dishwasher on that floor: is there enough fall from its drain to the riser? The way is the waste water line drawn from the device to the riser; without one it is estimated along the walls, and the finding says so. Too little fall (under 1 %), a pipe longer than 4 m or a drop of more than 1 m without a vent are reported, with the limits of DIN EN 12056-2 together with DIN 1986-100. Drain heights are usual values per device and can differ; with a lifting unit, confirm with **Meant so**.

**In numbers** shows the house as numbers beside the plan: the floor area of all rooms, an estimated living area, and per floor a table of the rooms with floor and wall area (for paint, tiles, wallpaper), sockets, network sockets and switches; **Show** finds the room in the plan. The lengths of drawn lines are added up per kind. With **Also check sockets (RAL-RG 678, one star)** the check names rooms with fewer sockets than that guideline asks for.

**Escape routes** above the editor switches on a layer like an escape plan: from every bedroom and children's room a green dashed line with an arrow leads through the doors and hallways to the way out; upstairs it leads to the top of the stairs drawn in the plan, and on the ground floor a line leads on from their foot through the front door (without stairs drawn, it ends in the upstairs hallway). DomusVox times every way through the house at walking pace, over the stairs too; a floor with two stairs down has its second escape route and needs no rescue window. Where furniture leaves less than 0.80 m it shows in red with the width. Rooms people sleep in above the ground floor also need a window the fire brigade can rescue through (at least 0.90 × 1.20 m clear opening, sill at most 1.20 m, MBO § 37); the check names rooms without one. With **Also check as a workplace (ASR A2.3, up to 5 people)** the routes start in every lounge room, and hallways need 0.90 m and doors 0.80 m.

**Reach** above the editor shows how far it is to walk to the nearest fire extinguisher, manual call point or defibrillator, like the Wi-Fi coverage: green rings for up to 20, 40, 60 and 90 seconds, lighter further out, soft red beyond; each room says its time. The way goes through doors and hallways and over the stairs drawn in the plan. Place the pieces from the Safety package. With **Escape routes** on, every stretch of a route through a room without a smoke alarm shows in red, such as a hallway just before the front door.

## Measure with a laser

Lengths in the floor plan can come straight from a Bluetooth laser meter: the floor plan reads the measurement into the length you are editing. To measure a whole floor wall by wall, choose **Measure with a laser** under **How do you want to start?**; laserlog does the measuring and hands the floor back. The earlier walk through the home with its own **Measure rooms** is gone (#591).

## Keyboard and screen reader

Every wall is in the list next to the plan, with its length and direction. Choose one, then the arrow keys move it by 10 cm (with Shift 1 cm) and Delete removes it. Each change is announced in words.

**Add a wall by numbers** draws a wall without pointing: choose the corner to start from, a compass direction and the length. The end of the new wall is offered as the next start, so you can walk round a room wall by wall.
