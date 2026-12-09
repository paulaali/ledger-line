#!/bin/bash
set -a; source .env; set +a
npx e2e "$@"
