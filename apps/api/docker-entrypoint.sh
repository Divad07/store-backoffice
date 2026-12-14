#!/bin/sh
set -e

# Apply any pending database migrations, then make sure an Owner account exists.
echo "[entrypoint] Applying database migrations..."
node node_modules/prisma/build/index.js migrate deploy

echo "[entrypoint] Checking for an Owner account..."
node dist/seed.js

if [ "$SEED_STAFF" = "true" ]; then
  echo "[entrypoint] Creating demo staff for every role..."
  node dist/seed-staff.js
fi

exec "$@"
