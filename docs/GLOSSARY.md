# CMU Maps

The campus map of buildings, rooms, and the routes between them.

## Language

**Building**:
A campus structure with a code, a name, and one or more floors.
_Avoid_: Location, place

**Room**:
A named space on one floor of a building. A room name is unique within its building. A Room may have more than one mapped polygon.
_Avoid_: Location, place

**Floor**:
One level of a building.
_Avoid_: Story

**Printer**:
One advertised destination where campus printing is available, regardless of how many devices are there.

**Eatery**:
One dining venue run through CMU Dining, shown at a Room. A food truck with no Room is shown at an outside point instead. Several Eateries can share a Room.
_Avoid_: Restaurant, food place

**Printer Scope**:
The search constraint that limits results to Printers.
_Avoid_: Printer mode, browse mode

**CUC**:
The public building. Its floors can be seen without a signed-in person.
_Avoid_: Public location

**Waypoint**:
The start or end of a route: a person's position, a coordinate, a building, or a room.
_Avoid_: Pin, location

**Fastest**:
The route kind with no extra cost for walking outside.
_Avoid_: Shortest

**Inside**:
The route kind that prefers staying indoors.
_Avoid_: Indoor

**Campus Target**:
A Building, Floor, Room, Printer, or coordinate selected on the map or encoded in a link.
_Avoid_: Place, location
