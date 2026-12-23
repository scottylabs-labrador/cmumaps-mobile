# OpenAPI code generation

This workspace pins TypeScript 5.9.3 for `openapi-typescript`, which uses the
`ts.factory` compiler API that TypeScript 7 does not export. Keeping the
generator in a separate workspace lets the server and the rest of the monorepo
use TypeScript 7 without breaking OpenAPI type generation.

The generator converts the server's `build/swagger.yaml` into
`build/swagger.d.ts`. It is build tooling and is not needed at runtime.
