# Key rooms by building and name

A Room is identified by its building code and room name. The database uses that pair as its primary key, and related records reference the pair. The floorplan snapshot stores rooms by name inside their building and floor; graph nodes refer to rooms by name within their own building. API responses still expose a string room ID (`BK2-A158`) and a floor. Route requests distinguish room IDs with the `room:` prefix.

Room UUIDs let distinct polygons reuse a name, but every producer and consumer had to carry the same opaque ID alongside a building, floor, and name. The new key makes those references readable at the cost of requiring building-wide name uniqueness and treating a rename as an identity change. For the existing snapshot, same-floor duplicates become a single room with multiple polygons. Cross-floor duplicates need distinct names, since a Room belongs to one floor.
