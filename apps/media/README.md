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

For now, edit the existing
[`building_room_images`](../mobile/assets/location_images/building_room_images)
tree. Use `<code>/<code>.jpg` for a building or `<code>/<room-name>.jpg` for a
room. Add, replace, or delete the corresponding JPEG and deploy to regenerate
the manifest. Only put photos intended for public access in the tree.

Railway IaC creates the service. Register the custom domain separately with
`railway domain media.cmumaps.com --port 8080 --service @cmumaps/media --environment mobile`,
then add the records shown by Railway to the `cmumaps.com` DNS zone.

Build and run from the repository root:

```sh
docker build -f apps/media/Dockerfile -t cmumaps-media .
docker run --rm -p 8080:8080 cmumaps-media
curl -fsS http://localhost:8080/manifest.json
```
