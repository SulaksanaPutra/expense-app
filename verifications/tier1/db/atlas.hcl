# verifications/tier1/db/atlas.hcl
# Protected Tier 1 Atlas migration lint configuration for LedgerSplit (PostgreSQL 17 / Supabase).

env "ci" {
  dev = getenv("ATLAS_DEV_URL")

  migration {
    dir = "file://supabase/migrations"
  }

  lint {
    destructive {
      error = true
      # Runs even if an inline "-- atlas:nolint" directive is added
      force = true
      # Allow contract-phase drops only after an explicit drop_ rename release
      allow_column {
        match = "drop_.+"
      }
      allow_table {
        match = "drop_.+"
      }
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
