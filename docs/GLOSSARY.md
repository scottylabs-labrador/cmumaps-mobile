# CMU Maps

The campus map of buildings, rooms, and the routes between them.

## Language

**Building**:
A campus structure with a code, a name, and one or more floors.
_Avoid_: Location, place

**Room**:
A named space on one floor of a building. A room name is unique within its building. A Room may have more than one mapped polygon.
_Avoid_: Location, place

**Building Photo**:
A photo associated with a Building rather than a particular Room.

**Room Photo**:
A photo associated with a specific Room in a Building.

**25Live Location**:
A space listed in CMU's 25Live inventory. A 25Live Location does not necessarily correspond to a mapped Room.

**Reservation**:
One scheduled use of a **25Live Location** for a time interval. The same event can reserve multiple locations or time intervals.

**TartanConnect Event**:
An event a student organization lists on TartanConnect. Its location is free text and need not match a mapped Room. Distinct from a **Reservation**.

**Floor**:
One level of a building.
_Avoid_: Story

**Floor Placement**:
The alignment of a **Floor**'s plan with the campus map, defined by a shared reference point, a rotation, and a scale.

**Geographic Center**:
The **Floor Placement** reference point expressed as latitude and longitude. It need not be the geometric center of the **Floor**.

**Local Center**:
The same **Floor Placement** reference point expressed in the floor plan's x and y coordinates.
_Avoid_: PDF Center

**Printer**:
One advertised destination where campus printing is available, regardless of how many devices are there.

**Eatery**:
One dining venue run through CMU Dining, shown at a Room. A food truck with no Room is shown at an outside point instead. Several Eateries can share a Room.
_Avoid_: Restaurant, food place

**Printer Scope**:
The search constraint that limits results to Printers.
_Avoid_: Printer mode, browse mode

**Shuttle Mode**:
The campus transit view for browsing shuttle routes, reading timetables, and seeing stops and vehicle positions.

**Added Route**:
A shuttle route a rider keeps on their Shuttle map. It remains added when the route list is collapsed or the route is not running.

**Route Preview**:
A temporary Shuttle map view centered on one route. Previewing a route does not add or remove any Added Routes.

**Last-Known Vehicle Position**:
A shuttle vehicle's most recent reported position when it is no longer current. It is distinct from the vehicle's live position and does not imply the route is running.

**Food Scope**:
The search constraint that limits results to Eateries. Eateries are grouped by Availability: those open now first, then those opening later today, then those closed for today, then those with no published hours. Within the first two groups the sooner closing or opening comes first, and relevance breaks ties.
_Avoid_: Food mode, dining mode

**Availability**:
Where an Eatery stands at one moment: Open now, Opens later today, Closed for today, or Hours unavailable. Today means the Pittsburgh calendar day.
_Avoid_: Status, open state

**Published Schedule**:
The dates CMU Dining lists hours for, including dates it marks closed. A date that is not listed says nothing about whether the Eatery is open.
_Avoid_: Hours, calendar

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
