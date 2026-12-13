# CMU Maps

## Overview

[CMU Maps](https://cmumaps.com) is the mobile app for the Carnegie Mellon University campus map.
It lets people look up buildings, rooms, and routes on campus.

Key features include:

- View floorplans
- Room level navigation
- Search for buildings and rooms
- View building and room information

## Test nearby rooms at GHC

With the backend already running, start Expo from the repo root:

```sh
EXPO_PUBLIC_SPOOF_LOCATION=GHC bun run dev:mobile
```

Open the URL or QR code printed by that Metro session. If Expo picks a different port because
8081 is in use, reloading the old session won’t enable the override. Look for the blue GHC test
pin, then open navigation and tap **Choose start** without typing. Restart Metro without the flag
to restore real GPS. Production builds ignore the flag.

## Wiki

Please check out our [wiki](https://github.com/ScottyLabs/cmumaps/wiki)
for more information about the project.
