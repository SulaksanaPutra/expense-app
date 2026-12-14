# verifications/tier1/db/atlas.hcl
# Protected Tier 1 Atlas migration lint configuration for LedgerSplit (PostgreSQL 17 / Supabase).
#
# NOTE: Uses Atlas Community (OSS)-compatible lint options so CI never fails with
# "Atlas Pro required" errors. Contract-phase `drop_` column/table prefix rules and
# `-- atlas:nolint` bypass detection are enforced deterministically by
# `verifications/tier1/db/check-migrations.mjs`.
#
# If you run with an Atlas Pro license, you may additionally add `force = true` and
# `allow_column` / `allow_table` blocks inside `lint.destructive`.

env "ci" {
  dev = getenv("ATLAS_DEV_URL")

  migration {
    dir = "file://supabase/migrations"
  }

  lint {
    destructive {
      error = true
    }

    data_depend {
      error = true
    }

    incompatible {
      error = true
    }

    concurrent_index {
      error = true
    }

    non_linear {
      error = true
    }
  }
}
