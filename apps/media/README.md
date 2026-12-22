# Campus photos

Caddy serves public campus photos at `https://media.cmumaps.com`. Railway
terminates HTTPS. The image build uses Bun to generate the static site; the
runtime has no Bun, database, volume, or credentials.

- `GET /health` checks the listener.
- `GET /manifest.json` maps exact building codes and room names to relative photo
  URLs. `buildings[code]` is the building photo, and `rooms[code][name]` is the
  room photo. The manifest is revalidated on reuse.
- `/photos/<content-hash>.jpg` serves a photo with immutable caching. Replacing
  a photo changes its URL. Old URLs may stop working after deployment, so clients
  should refresh the manifest.

Edit the [`photos`](photos) tree. Use `<code>/<code>.jpg` for a building or
`<code>/<room-name>.jpg` for a room. Add, replace, or delete the JPEG and deploy to regenerate
the manifest. Only put photos intended for public access in the tree.

Railway IaC creates the service. Register the custom domain separately with
`railway domain media.cmumaps.com --port 8080 --service @cmumaps/media --environment mobile`,
then add the records shown by Railway to the `cmumaps.com` DNS zone.

Verify the public hostname and manifest before releasing the mobile cutover.
That mobile release needs a native build with `expo-image`; do not send it as an
OTA update to older binaries that do not include the module.

Run `bun run dev` from the repository root to start Caddy with the rest of the
local stack. Development builds fetch photos from the Expo host on port 8082.
Restart the media task after changing photos to regenerate the manifest.

To run just the media service:

```sh
bun run --filter @cmumaps/media dev
curl -fsS http://localhost:8082/manifest.json
```
