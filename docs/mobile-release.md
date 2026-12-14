# Release the mobile app

Publishing a GitHub Release starts a production release (including a published prerelease). Draft releases and ordinary pushes do not start native builds or OTA updates. The Release workflow checks out the release tag and runs [apps/mobile/.eas/workflows/deploy-production.yml](../apps/mobile/.eas/workflows/deploy-production.yml) for its exact commit SHA. Both native builds and over-the-air updates follow this release trigger.

The separate [Store metadata workflow](../.github/workflows/store-metadata.yml) runs on every push to `main`, or by manual dispatch using the selected ref. It publishes Android and iOS metadata directly through Fastlane on GitHub, independently of release success, without consuming EAS Workflow minutes or build quota. GitHub Actions usage still applies. iOS requires an editable matching App Store version; Google may automatically send listing changes for review. Publishing a GitHub Release does not separately trigger metadata publishing.

The committed `version` in [apps/mobile/app.config.ts](../apps/mobile/app.config.ts) is the store version. `runtimeVersion` uses policy `appVersion`, so that same value is the runtime version. An over-the-air update applies only to binaries built with that version. Leave `version` unchanged when the update should reach those binaries. Raise `version` when the native project changes, so the new binaries have their own runtime version.

The fingerprint decides the release. `version`, `ios.buildNumber`, and `android.versionCode` stay out of the hash.

- A platform with a production build for its fingerprint: publish that platform's over-the-air update. Binaries built with the committed version receive it.
- A platform with no production build for its fingerprint, including the first release: build and submit that platform. Today the first version is `1.0.0`.

Android uploads completed releases to the Play internal testing track (`track: "internal"` and `releaseStatus: "completed"` in [apps/mobile/eas.json](../apps/mobile/eas.json)). New native builds become available to opted-in internal testers after Google finishes any required processing or review; they do not roll out to public production users. iOS is uploaded to TestFlight. Store metadata is managed by the separate Fastlane workflow. A person submits the iOS build for App Review. Pull requests and branch pushes do not trigger native releases.

The store version and the runtime version are the committed `version`. EAS `autoIncrement` sets `ios.buildNumber` and `android.versionCode`. Those build numbers stay off the runtime version.

## Release tag convention

- Patch tags, such as `v1.0.1` and `v1.0.2`, are intended for OTA-only updates.
  Keep `app.config.ts`'s `version` unchanged at the installed binary's version
  (for example, `1.0.0`) so the update targets its existing runtime.
- Minor tags, such as `v1.1.0`, are intended for new native builds. Bump the
  app configuration's `version` for the new native release and ensure native
  compatibility changes are reflected in the fingerprint.

The Git tag and the app configuration version need not match for OTA releases.
This is a naming convention, not a workflow switch: the fingerprint lookup
still determines whether each platform builds or publishes an update. A patch
tag can trigger a build if no compatible build exists; a minor tag alone does
not force a build. Changing only the app version does not force a build either,
because version fields are excluded from the fingerprint.

The Expo project is `@scottylabs/cmumaps` (`6158b479-bc89-41f9-a0cf-d6b56143f4e4`). Create the robot user on that account. `extra.eas.projectId` and `updates.url` in [apps/mobile/app.config.ts](../apps/mobile/app.config.ts) both use that id.

## One-time setup

Run the EAS commands from `apps/mobile`.

1. Invite a robot user that can build, submit, and publish updates. Create an access token for it and store the token as the GitHub Actions secret `EXPO_TOKEN`.
2. Link this GitHub repository to the Expo project. The release job runs the workflow from the commit with `eas workflow:run --ref`, which requires that link.
3. Store the Android Google Maps key where the fingerprint job and the cloud build can read it. Use visibility `sensitive`. A secret is hidden from app config, so the Maps plugin would be omitted and the fingerprint would not match. iOS uses Apple Maps and needs no key. In Google Cloud, that key must allow the Maps SDK for Android (package `org.scottylabs.cmumaps` plus its SHA-1).

   ```sh
   bunx eas-cli env:set --name EXPO_PUBLIC_GOOGLE_MAPS_API_KEY --value "$GOOGLE_MAPS_API_KEY" --environment production --visibility sensitive --non-interactive
   ```

4. Let EAS create the signing credentials, and give EAS an App Store Connect API key plus a Play Console service account:

   ```sh
   bunx eas-cli credentials:configure-build -p ios -e production
   bunx eas-cli credentials:configure-build -p android -e production
   bunx eas-cli credentials -p ios
   bunx eas-cli credentials -p android
   ```

5. Create the App Store Connect app and the Play Console app for `org.scottylabs.cmumaps`. Finish the store listing: description, screenshots, privacy policy, and age rating. Put the numeric Apple ID into `submit.production.ios.ascAppId` in [apps/mobile/eas.json](../apps/mobile/eas.json), replacing `REPLACE_WITH_APP_STORE_CONNECT_APP_ID`.
6. Complete the setup required by Play Console for internal testing, including reviewer sign-in details where required. Under Testing → Internal testing → Testers, configure an email list or Google Group, save it, and share the opt-in link with testers. They must opt in with an eligible Google account. Android submissions use the internal track with completed status; if Google rejects a completed release because the app is still in draft-only setup, finish the required Console setup before retrying. Promoting an internal release to production remains a separate, manual Play Console action.

The `production` channel on `@scottylabs/cmumaps` points at the `production` branch. If the project moves to another Expo account, update the project id and the updates URL, then point the channel at that branch again:

```sh
bunx eas-cli channel:create production --non-interactive
bunx eas-cli channel:edit production --branch production --non-interactive
```

## Store metadata publishing

The [Store metadata workflow](../.github/workflows/store-metadata.yml) runs the
Android and iOS lanes in [Fastfile](../apps/mobile/fastlane/Fastfile), using Ruby
3.3 and Fastlane 2.242.0. Either store can fail without cancelling the other.
Running the EAS workflow directly does not publish metadata.

To publish metadata from a selected ref without building or publishing an OTA update:

```sh
gh workflow run store-metadata.yml --ref main
```

Neither metadata lane uploads binaries, promotes tracks, or submits an Apple
review. Google listing changes may be sent for review automatically:
`changes_not_sent_for_review` is intentionally omitted because Google rejects
it for this app. Approval and publication timing depend on Play Console settings.
Errors requesting a different review policy fail rather than silently changing it.

### GitHub credentials

Configure repository Actions secrets in GitHub Settings → Secrets and variables
→ Actions. EAS-managed credentials are not automatically exposed to GitHub.
Never commit keys or place them in app assets. Rotate/revoke unused credentials.

- `GOOGLE_PLAY_SERVICE_ACCOUNT_JSON`: the entire service-account JSON key.
  Enable Google Play Android Developer API in its Cloud project. Invite its
  `client_email` in Play Console, scoped to CMU Maps, with app visibility and
  Manage store presence permissions. Admin and production-release permissions
  are not required for the metadata-only lane. The app must already be initialized
  in Play Console with an initial build.
- `APP_STORE_CONNECT_API_KEY_ID` and `APP_STORE_CONNECT_ISSUER_ID`: Apple team
  API key identifiers.
- `APP_STORE_CONNECT_API_PRIVATE_KEY`: the full `.p8` contents, preserving line
  breaks and BEGIN/END markers. Generate a team key with App Manager access in
  Users and Access → Integrations. Team keys can access other team apps; protect
  them accordingly. The private key can only be downloaded once. No Apple
  password or signing certificate is needed for metadata publishing.
- `APP_REVIEW_PASSWORD`: demo account password; must match the server's
  `PASSWORD_SIGN_IN` value.

`EXPO_TOKEN` is used by the EAS release workflow, not the metadata workflow.

### Text and age ratings

All paths below are relative to `apps/mobile/fastlane/`.

Shared English copy lives in `metadata/shared/en-US/`. Store-specific files in
`metadata/android/en-US/` and `metadata/ios/listing/en-US/` link to that copy where
appropriate. Edit canonical shared files to update both stores:

- `title.txt`: Android title and iOS name.
- `description.txt`: Android full description and iOS description.
- `short_description.txt`: Android short description and iOS promotional text.

iOS `subtitle.txt`, `keywords.txt`, and support/privacy URLs remain separate
files. Promotional text and subtitle are distinct Apple fields. Apple categories
are set in `Fastfile`; copyright is in `metadata/ios/listing/copyright.txt`.
Store limits differ; Fastlane and the store APIs validate uploads.

`age_rating.json` uses Apple's current API fields, including
`ageRatingOverrideV2`. Review any unanswered age-rating questions in App Store
Connect; do not invent policy answers. App Privacy, export compliance, pricing,
availability, Google Data safety, content rating, privacy-policy URL, support
contact details, and Play category remain console-managed. Apple support/privacy
URLs are automated.

### iOS version and review information

The metadata lane resolves the marketing version and bundle identifier from
`app.config.ts`. It reuses an exact or numerically equivalent version, such as
`1.0` for `1.0.0`, without renaming it. Listing uploads require the version to be in
PREPARE_FOR_SUBMISSION, DEVELOPER_REJECTED, REJECTED, METADATA_REJECTED, or
INVALID_BINARY. It creates a version only when no conflicting unfinished version
exists. Apple may still reject creation, for example if it is older than the live
version.

If the matching version is not editable (including WAITING_FOR_REVIEW or
IN_REVIEW), the iOS metadata lane logs a skip and exits successfully without
updating the listing or any App Review Information. The lane does not select
or attach a build. Google publishing runs independently.

The `ios metadata` lane updates the App Review Information on the matching
iOS version:

- **Notes** come from `apps/mobile/fastlane/review_information.txt`.
- **Demo credentials** are `review@cmumaps.com` and the `APP_REVIEW_PASSWORD`
  secret. CI sets **Sign-in required**.
- **Review video** comes from `apps/mobile/fastlane/metadata/ios/app-review-demo.mov`.
  The lane requires this file. Fastlane replaces any existing App Review
  attachments on the matching version with this video during the metadata push.
- **Reviewer contact details** (first name, last name, phone, and email) are
  managed in App Store Connect. CI omits them from the update, so existing
  values are preserved. Enter them directly in App Store Connect before submitting.

The lane patches review information after uploading the listing. Review
submission remains manual.

For reviewer sign-in, set the server's `PASSWORD_SIGN_IN` to the same value as
`APP_REVIEW_PASSWORD` and restart or redeploy. Reviewers tap **App Review Sign-In**
on the welcome screen and enter the password from the demo password field.
The account can browse maps and directions but cannot edit map data.
Unset or empty `PASSWORD_SIGN_IN` and restart or redeploy to disable sign-in
and hide the button.

### CMU sign-in on iOS

Verify CMU sign-in in TestFlight on an iPhone that previously showed Keycloak's
`Restart login cookie not found` error. Test both a first sign-in and another
sign-in after signing out of CMU Maps without clearing browser data.

If the error still occurs with `SFSafariViewController`, switch iOS CMU sign-in
back to `openAuthSessionAsync` with `preferEphemeralSession: true` in
[`apps/mobile/src/auth/client.ts`](../apps/mobile/src/auth/client.ts). This
starts sign-in without reusing shared browser cookies. Users should expect to
enter their password and approve Duo two-factor authentication again when CMU
requires it. Android and App Review password sign-in should stay unchanged.

### Screenshots and graphics

The stores have separate screenshot directories:

- iOS: `metadata/ios/screenshots/en-US` contains six iPhone screenshots
  (1206×2622). For manual uploads, use the **iPhone 6.1-inch or 6.3-inch Display**
  slot. The native app targets iPhone only (`ios.supportsTablet: false`); on
  iPad, use the [CMU Maps website](https://cmumaps.com).
- Android: `metadata/android/en-US/images/phoneScreenshots` (1320×2868).
  Replace the six PNGs independently when Android captures are ready.

Android also has `featureGraphic.png` (1024×500) and `icon.png` (512×512) in its
images directory. Apple's app icon comes from the binary; Apple has no
separate feature graphic.

Fastlane identifies Apple device/display classes from image dimensions.
Standard Google Play phone screenshots must be JPEG or
24-bit PNG with no alpha, 320–3840 pixels per side, with the longer side no more
than 2.3 times the shorter side. Filename sorting determines order within each
set. Use high-resolution, device-accurate images reflecting the
shipped app; upscaling does not restore detail, and valid dimensions do not
guarantee review acceptance.

Android uploads replace supplied screenshot sets; absent image types remain
untouched. Hash-based sync avoids unchanged uploads. Apple uploads are additive
(`overwrite_screenshots: false`), preserving remote screenshots. Curate replacements
or removals in App Store Connect; repeated distinct uploads can fill a set.
An empty local Apple screenshot directory skips screenshot uploading.

### Local metadata publishing

From `apps/mobile`, with Bun dependencies installed, Ruby 3.3, and the appropriate
environment secrets:

```sh
bundle install
```

These commands write to the stores; run only when publishing is intended:

```sh
bundle exec fastlane android metadata
bundle exec fastlane ios metadata
```
