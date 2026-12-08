# Feature & Domain Module Dependency Map

Deterministically generated from `src/` via `dependency-cruiser` (`npm run docs:module-map`).

```mermaid
flowchart LR
    subgraph App_Routes["App Routes"]
        app["src/app"]
        app__app_["src/app/(app)"]
        app__app__dashboard["src/app/(app)/dashboard"]
        app__app__expenses["src/app/(app)/expenses"]
        app__app__settings["src/app/(app)/settings"]
        app__app__split_groups["src/app/(app)/split-groups"]
        app_auth_callback["src/app/auth/callback"]
        app_auth_signout["src/app/auth/signout"]
        app_join["src/app/join"]
        app_login["src/app/login"]
    end
    subgraph API_Routes["API Routes"]
        app_api_account["src/app/api/account"]
        app_api_auth["src/app/api/auth"]
        app_api_cron["src/app/api/cron"]
        app_api_dashboard["src/app/api/dashboard"]
        app_api_dev["src/app/api/dev"]
        app_api_expenses["src/app/api/expenses"]
        app_api_fx["src/app/api/fx"]
        app_api_groups["src/app/api/groups"]
        app_api_health["src/app/api/health"]
        app_api_notifications["src/app/api/notifications"]
        app_api_ready["src/app/api/ready"]
        app_api_realtime["src/app/api/realtime"]
        app_api_receipts["src/app/api/receipts"]
        app_api_reminders["src/app/api/reminders"]
        app_api_search["src/app/api/search"]
        app_api_settings["src/app/api/settings"]
    end
    subgraph UI_Components["UI Components"]
        components_onboarding["src/components/onboarding"]
        components_shared["src/components/shared"]
        components_shell["src/components/shell"]
        components_ui["src/components/ui"]
    end
    subgraph Domain___Lib["Domain & Lib"]
        lib_api["src/lib/api"]
        lib_auth["src/lib/auth"]
        lib_expenses["src/lib/expenses"]
        lib_groups["src/lib/groups"]
        lib_security["src/lib/security"]
        lib_settings["src/lib/settings"]
        lib_supabase["src/lib/supabase"]
    end
    subgraph Shared___Entry["Shared & Entry"]
        dto["src/dto"]
        proxy_ts["src/proxy.ts"]
        services["src/services"]
        types["src/types"]
        utils["src/utils"]
    end

    app -->|2| components_ui
    app -->|2| lib_auth
    app__app_ -->|1| components_shell
    app__app_ -->|1| components_ui
    app__app_ -->|1| dto
    app__app_ -->|1| lib_auth
    app__app_ -->|1| services
    app__app__dashboard -->|2| components_shared
    app__app__dashboard -->|4| components_shell
    app__app__dashboard -->|15| components_ui
    app__app__dashboard -->|9| dto
    app__app__dashboard -->|1| lib_auth
    app__app__dashboard -->|1| services
    app__app__dashboard -->|27| utils
    app__app__expenses -->|3| components_shared
    app__app__expenses -->|4| components_shell
    app__app__expenses -->|12| components_ui
    app__app__expenses -->|5| dto
    app__app__expenses -->|1| lib_auth
    app__app__expenses -->|1| services
    app__app__expenses -->|16| utils
    app__app__settings -->|1| components_shell
    app__app__settings -->|14| components_ui
    app__app__settings -->|10| dto
    app__app__settings -->|1| lib_auth
    app__app__settings -->|1| services
    app__app__settings -->|4| utils
    app__app__split_groups -->|1| components_onboarding
    app__app__split_groups -->|3| components_shared
    app__app__split_groups -->|7| components_shell
    app__app__split_groups -->|21| components_ui
    app__app__split_groups -->|13| dto
    app__app__split_groups -->|1| lib_auth
    app__app__split_groups -->|1| services
    app__app__split_groups -->|26| utils
    app_api_account -->|2| dto
    app_api_account -->|1| lib_auth
    app_api_account -->|2| lib_supabase
    app_api_account -->|1| services
    app_api_auth -->|4| lib_api
    app_api_auth -->|4| lib_auth
    app_api_auth -->|2| lib_supabase
    app_api_cron -->|1| lib_auth
    app_api_cron -->|2| lib_supabase
    app_api_cron -->|1| services
    app_api_dashboard -->|1| dto
    app_api_dashboard -->|1| lib_api
    app_api_dashboard -->|1| lib_auth
    app_api_dashboard -->|1| lib_security
    app_api_dashboard -->|1| lib_supabase
    app_api_dashboard -->|1| services
    app_api_dev -->|1| lib_supabase
    app_api_expenses -->|2| dto
    app_api_expenses -->|2| lib_api
    app_api_expenses -->|2| lib_auth
    app_api_expenses -->|2| lib_security
    app_api_expenses -->|2| lib_supabase
    app_api_expenses -->|2| services
    app_api_fx -->|2| dto
    app_api_fx -->|1| lib_auth
    app_api_fx -->|1| lib_security
    app_api_fx -->|1| lib_supabase
    app_api_fx -->|1| utils
    app_api_groups -->|31| dto
    app_api_groups -->|4| lib_api
    app_api_groups -->|19| lib_auth
    app_api_groups -->|9| lib_security
    app_api_groups -->|21| lib_supabase
    app_api_groups -->|22| services
    app_api_notifications -->|2| dto
    app_api_notifications -->|1| lib_auth
    app_api_notifications -->|1| lib_supabase
    app_api_ready -->|1| lib_auth
    app_api_realtime -->|2| dto
    app_api_realtime -->|1| lib_api
    app_api_realtime -->|1| lib_auth
    app_api_realtime -->|1| lib_supabase
    app_api_receipts -->|2| dto
    app_api_receipts -->|1| lib_auth
    app_api_receipts -->|1| lib_security
    app_api_receipts -->|1| lib_supabase
    app_api_receipts -->|1| services
    app_api_reminders -->|2| dto
    app_api_reminders -->|1| lib_auth
    app_api_reminders -->|1| lib_supabase
    app_api_reminders -->|1| services
    app_api_search -->|1| dto
    app_api_search -->|1| lib_auth
    app_api_search -->|1| lib_security
    app_api_search -->|1| lib_supabase
    app_api_search -->|1| services
    app_api_settings -->|9| dto
    app_api_settings -->|6| lib_auth
    app_api_settings -->|1| lib_security
    app_api_settings -->|6| lib_supabase
    app_api_settings -->|6| services
    app_auth_callback -->|1| lib_auth
    app_auth_callback -->|1| lib_supabase
    app_auth_signout -->|2| lib_auth
    app_auth_signout -->|1| lib_supabase
    app_join -->|2| components_ui
    app_join -->|1| dto
    app_join -->|1| lib_auth
    app_join -->|1| services
    app_join -->|1| utils
    app_login -->|1| components_ui
    app_login -->|2| lib_auth
    app_login -->|1| utils
    components_onboarding -->|2| components_ui
    components_onboarding -->|2| utils
    components_shared -->|2| components_onboarding
    components_shared -->|2| components_shell
    components_shared -->|10| components_ui
    components_shared -->|4| dto
    components_shared -->|13| utils
    components_shell -->|2| components_onboarding
    components_shell -->|1| components_shared
    components_shell -->|6| components_ui
    components_shell -->|3| dto
    components_shell -->|10| utils
    components_ui -->|20| utils
    dto -->|6| types
    lib_api -->|1| dto
    lib_auth -->|1| lib_supabase
    lib_auth -->|1| utils
    lib_expenses -->|1| lib_groups
    lib_expenses -->|5| types
    lib_expenses -->|5| utils
    lib_groups -->|6| lib_expenses
    lib_groups -->|1| lib_security
    lib_groups -->|1| lib_supabase
    lib_groups -->|11| types
    lib_groups -->|8| utils
    lib_security -->|1| lib_supabase
    lib_settings -->|1| lib_expenses
    lib_settings -->|4| types
    lib_settings -->|2| utils
    lib_supabase -->|1| lib_auth
    lib_supabase -->|3| types
    proxy_ts -->|1| lib_supabase
    services -->|19| dto
    services -->|5| lib_auth
    services -->|1| lib_security
    services -->|8| lib_supabase
    services -->|11| types
    services -->|20| utils
    utils -->|5| dto
```

## Module Dependency Summary

| Module | Files | Internal Imports | Depends On | Depended By |
| --- | ---: | ---: | --- | --- |
| `src/app` | 6 | 5 | `src/components/ui`, `src/lib/auth` | - |
| `src/app/(app)` | 2 | 5 | `src/components/shell`, `src/components/ui`, `src/dto`, `src/lib/auth`, `src/services` | - |
| `src/app/(app)/dashboard` | 11 | 68 | `src/components/shared`, `src/components/shell`, `src/components/ui`, `src/dto`, `src/lib/auth`, `src/services`, `src/utils` | - |
| `src/app/(app)/expenses` | 10 | 53 | `src/components/shared`, `src/components/shell`, `src/components/ui`, `src/dto`, `src/lib/auth`, `src/services`, `src/utils` | - |
| `src/app/(app)/settings` | 11 | 55 | `src/components/shell`, `src/components/ui`, `src/dto`, `src/lib/auth`, `src/services`, `src/utils` | - |
| `src/app/(app)/split-groups` | 16 | 104 | `src/components/onboarding`, `src/components/shared`, `src/components/shell`, `src/components/ui`, `src/dto`, `src/lib/auth`, `src/services`, `src/utils` | - |
| `src/app/api/account` | 1 | 6 | `src/dto`, `src/lib/auth`, `src/lib/supabase`, `src/services` | - |
| `src/app/api/auth` | 4 | 10 | `src/lib/api`, `src/lib/auth`, `src/lib/supabase` | - |
| `src/app/api/cron` | 1 | 4 | `src/lib/auth`, `src/lib/supabase`, `src/services` | - |
| `src/app/api/dashboard` | 1 | 6 | `src/dto`, `src/lib/api`, `src/lib/auth`, `src/lib/security`, `src/lib/supabase`, `src/services` | - |
| `src/app/api/dev` | 1 | 1 | `src/lib/supabase` | - |
| `src/app/api/expenses` | 2 | 12 | `src/dto`, `src/lib/api`, `src/lib/auth`, `src/lib/security`, `src/lib/supabase`, `src/services` | - |
| `src/app/api/fx` | 1 | 6 | `src/dto`, `src/lib/auth`, `src/lib/security`, `src/lib/supabase`, `src/utils` | - |
| `src/app/api/groups` | 20 | 106 | `src/dto`, `src/lib/api`, `src/lib/auth`, `src/lib/security`, `src/lib/supabase`, `src/services` | - |
| `src/app/api/health` | 1 | 0 | - | - |
| `src/app/api/notifications` | 1 | 4 | `src/dto`, `src/lib/auth`, `src/lib/supabase` | - |
| `src/app/api/ready` | 1 | 1 | `src/lib/auth` | - |
| `src/app/api/realtime` | 1 | 5 | `src/dto`, `src/lib/api`, `src/lib/auth`, `src/lib/supabase` | - |
| `src/app/api/receipts` | 1 | 6 | `src/dto`, `src/lib/auth`, `src/lib/security`, `src/lib/supabase`, `src/services` | - |
| `src/app/api/reminders` | 1 | 5 | `src/dto`, `src/lib/auth`, `src/lib/supabase`, `src/services` | - |
| `src/app/api/search` | 1 | 5 | `src/dto`, `src/lib/auth`, `src/lib/security`, `src/lib/supabase`, `src/services` | - |
| `src/app/api/settings` | 6 | 28 | `src/dto`, `src/lib/auth`, `src/lib/security`, `src/lib/supabase`, `src/services` | - |
| `src/app/auth/callback` | 1 | 2 | `src/lib/auth`, `src/lib/supabase` | - |
| `src/app/auth/signout` | 1 | 3 | `src/lib/auth`, `src/lib/supabase` | - |
| `src/app/join` | 2 | 7 | `src/components/ui`, `src/dto`, `src/lib/auth`, `src/services`, `src/utils` | - |
| `src/app/login` | 2 | 5 | `src/components/ui`, `src/lib/auth`, `src/utils` | - |
| `src/components/onboarding` | 5 | 13 | `src/components/ui`, `src/utils` | `src/app/(app)/split-groups`, `src/components/shared`, `src/components/shell` |
| `src/components/shared` | 5 | 40 | `src/components/onboarding`, `src/components/shell`, `src/components/ui`, `src/dto`, `src/utils` | `src/app/(app)/dashboard`, `src/app/(app)/expenses`, `src/app/(app)/split-groups`, `src/components/shell` |
| `src/components/shell` | 9 | 48 | `src/components/onboarding`, `src/components/shared`, `src/components/ui`, `src/dto`, `src/utils` | `src/app/(app)`, `src/app/(app)/dashboard`, `src/app/(app)/expenses`, `src/app/(app)/settings`, `src/app/(app)/split-groups`, `src/components/shared` |
| `src/components/ui` | 23 | 63 | `src/utils` | `src/app`, `src/app/(app)`, `src/app/(app)/dashboard`, `src/app/(app)/expenses`, `src/app/(app)/settings`, `src/app/(app)/split-groups`, `src/app/join`, `src/app/login`, `src/components/onboarding`, `src/components/shared`, `src/components/shell` |
| `src/dto` | 9 | 22 | `src/types` | `src/app/(app)`, `src/app/(app)/dashboard`, `src/app/(app)/expenses`, `src/app/(app)/settings`, `src/app/(app)/split-groups`, `src/app/api/account`, `src/app/api/dashboard`, `src/app/api/expenses`, `src/app/api/fx`, `src/app/api/groups`, `src/app/api/notifications`, `src/app/api/realtime`, `src/app/api/receipts`, `src/app/api/reminders`, `src/app/api/search`, `src/app/api/settings`, `src/app/join`, `src/components/shared`, `src/components/shell`, `src/lib/api`, `src/services`, `src/utils` |
| `src/lib/api` | 1 | 1 | `src/dto` | `src/app/api/auth`, `src/app/api/dashboard`, `src/app/api/expenses`, `src/app/api/groups`, `src/app/api/realtime` |
| `src/lib/auth` | 2 | 3 | `src/lib/supabase`, `src/utils` | `src/app`, `src/app/(app)`, `src/app/(app)/dashboard`, `src/app/(app)/expenses`, `src/app/(app)/settings`, `src/app/(app)/split-groups`, `src/app/api/account`, `src/app/api/auth`, `src/app/api/cron`, `src/app/api/dashboard`, `src/app/api/expenses`, `src/app/api/fx`, `src/app/api/groups`, `src/app/api/notifications`, `src/app/api/ready`, `src/app/api/realtime`, `src/app/api/receipts`, `src/app/api/reminders`, `src/app/api/search`, `src/app/api/settings`, `src/app/auth/callback`, `src/app/auth/signout`, `src/app/join`, `src/app/login`, `src/lib/supabase`, `src/services` |
| `src/lib/expenses` | 5 | 14 | `src/lib/groups`, `src/types`, `src/utils` | `src/lib/groups`, `src/lib/settings` |
| `src/lib/groups` | 12 | 47 | `src/lib/expenses`, `src/lib/security`, `src/lib/supabase`, `src/types`, `src/utils` | `src/lib/expenses` |
| `src/lib/security` | 2 | 1 | `src/lib/supabase` | `src/app/api/dashboard`, `src/app/api/expenses`, `src/app/api/fx`, `src/app/api/groups`, `src/app/api/receipts`, `src/app/api/search`, `src/app/api/settings`, `src/lib/groups`, `src/services` |
| `src/lib/settings` | 4 | 9 | `src/lib/expenses`, `src/types`, `src/utils` | - |
| `src/lib/supabase` | 4 | 5 | `src/lib/auth`, `src/types` | `src/app/api/account`, `src/app/api/auth`, `src/app/api/cron`, `src/app/api/dashboard`, `src/app/api/dev`, `src/app/api/expenses`, `src/app/api/fx`, `src/app/api/groups`, `src/app/api/notifications`, `src/app/api/realtime`, `src/app/api/receipts`, `src/app/api/reminders`, `src/app/api/search`, `src/app/api/settings`, `src/app/auth/callback`, `src/app/auth/signout`, `src/lib/auth`, `src/lib/groups`, `src/lib/security`, `src/proxy.ts`, `src/services` |
| `src/proxy.ts` | 1 | 1 | `src/lib/supabase` | - |
| `src/services` | 29 | 123 | `src/dto`, `src/lib/auth`, `src/lib/security`, `src/lib/supabase`, `src/types`, `src/utils` | `src/app/(app)`, `src/app/(app)/dashboard`, `src/app/(app)/expenses`, `src/app/(app)/settings`, `src/app/(app)/split-groups`, `src/app/api/account`, `src/app/api/cron`, `src/app/api/dashboard`, `src/app/api/expenses`, `src/app/api/groups`, `src/app/api/receipts`, `src/app/api/reminders`, `src/app/api/search`, `src/app/api/settings`, `src/app/join` |
| `src/types` | 1 | 0 | - | `src/dto`, `src/lib/expenses`, `src/lib/groups`, `src/lib/settings`, `src/lib/supabase`, `src/services` |
| `src/utils` | 12 | 12 | `src/dto` | `src/app/(app)/dashboard`, `src/app/(app)/expenses`, `src/app/(app)/settings`, `src/app/(app)/split-groups`, `src/app/api/fx`, `src/app/join`, `src/app/login`, `src/components/onboarding`, `src/components/shared`, `src/components/shell`, `src/components/ui`, `src/lib/auth`, `src/lib/expenses`, `src/lib/groups`, `src/lib/settings`, `src/services` |

## Cross-Module Edges

| From | To | Import Count |
| --- | --- | ---: |
| `src/app` | `src/components/ui` | 2 |
| `src/app` | `src/lib/auth` | 2 |
| `src/app/(app)` | `src/components/shell` | 1 |
| `src/app/(app)` | `src/components/ui` | 1 |
| `src/app/(app)` | `src/dto` | 1 |
| `src/app/(app)` | `src/lib/auth` | 1 |
| `src/app/(app)` | `src/services` | 1 |
| `src/app/(app)/dashboard` | `src/components/shared` | 2 |
| `src/app/(app)/dashboard` | `src/components/shell` | 4 |
| `src/app/(app)/dashboard` | `src/components/ui` | 15 |
| `src/app/(app)/dashboard` | `src/dto` | 9 |
| `src/app/(app)/dashboard` | `src/lib/auth` | 1 |
| `src/app/(app)/dashboard` | `src/services` | 1 |
| `src/app/(app)/dashboard` | `src/utils` | 27 |
| `src/app/(app)/expenses` | `src/components/shared` | 3 |
| `src/app/(app)/expenses` | `src/components/shell` | 4 |
| `src/app/(app)/expenses` | `src/components/ui` | 12 |
| `src/app/(app)/expenses` | `src/dto` | 5 |
| `src/app/(app)/expenses` | `src/lib/auth` | 1 |
| `src/app/(app)/expenses` | `src/services` | 1 |
| `src/app/(app)/expenses` | `src/utils` | 16 |
| `src/app/(app)/settings` | `src/components/shell` | 1 |
| `src/app/(app)/settings` | `src/components/ui` | 14 |
| `src/app/(app)/settings` | `src/dto` | 10 |
| `src/app/(app)/settings` | `src/lib/auth` | 1 |
| `src/app/(app)/settings` | `src/services` | 1 |
| `src/app/(app)/settings` | `src/utils` | 4 |
| `src/app/(app)/split-groups` | `src/components/onboarding` | 1 |
| `src/app/(app)/split-groups` | `src/components/shared` | 3 |
| `src/app/(app)/split-groups` | `src/components/shell` | 7 |
| `src/app/(app)/split-groups` | `src/components/ui` | 21 |
| `src/app/(app)/split-groups` | `src/dto` | 13 |
| `src/app/(app)/split-groups` | `src/lib/auth` | 1 |
| `src/app/(app)/split-groups` | `src/services` | 1 |
| `src/app/(app)/split-groups` | `src/utils` | 26 |
| `src/app/api/account` | `src/dto` | 2 |
| `src/app/api/account` | `src/lib/auth` | 1 |
| `src/app/api/account` | `src/lib/supabase` | 2 |
| `src/app/api/account` | `src/services` | 1 |
| `src/app/api/auth` | `src/lib/api` | 4 |
| `src/app/api/auth` | `src/lib/auth` | 4 |
| `src/app/api/auth` | `src/lib/supabase` | 2 |
| `src/app/api/cron` | `src/lib/auth` | 1 |
| `src/app/api/cron` | `src/lib/supabase` | 2 |
| `src/app/api/cron` | `src/services` | 1 |
| `src/app/api/dashboard` | `src/dto` | 1 |
| `src/app/api/dashboard` | `src/lib/api` | 1 |
| `src/app/api/dashboard` | `src/lib/auth` | 1 |
| `src/app/api/dashboard` | `src/lib/security` | 1 |
| `src/app/api/dashboard` | `src/lib/supabase` | 1 |
| `src/app/api/dashboard` | `src/services` | 1 |
| `src/app/api/dev` | `src/lib/supabase` | 1 |
| `src/app/api/expenses` | `src/dto` | 2 |
| `src/app/api/expenses` | `src/lib/api` | 2 |
| `src/app/api/expenses` | `src/lib/auth` | 2 |
| `src/app/api/expenses` | `src/lib/security` | 2 |
| `src/app/api/expenses` | `src/lib/supabase` | 2 |
| `src/app/api/expenses` | `src/services` | 2 |
| `src/app/api/fx` | `src/dto` | 2 |
| `src/app/api/fx` | `src/lib/auth` | 1 |
| `src/app/api/fx` | `src/lib/security` | 1 |
| `src/app/api/fx` | `src/lib/supabase` | 1 |
| `src/app/api/fx` | `src/utils` | 1 |
| `src/app/api/groups` | `src/dto` | 31 |
| `src/app/api/groups` | `src/lib/api` | 4 |
| `src/app/api/groups` | `src/lib/auth` | 19 |
| `src/app/api/groups` | `src/lib/security` | 9 |
| `src/app/api/groups` | `src/lib/supabase` | 21 |
| `src/app/api/groups` | `src/services` | 22 |
| `src/app/api/notifications` | `src/dto` | 2 |
| `src/app/api/notifications` | `src/lib/auth` | 1 |
| `src/app/api/notifications` | `src/lib/supabase` | 1 |
| `src/app/api/ready` | `src/lib/auth` | 1 |
| `src/app/api/realtime` | `src/dto` | 2 |
| `src/app/api/realtime` | `src/lib/api` | 1 |
| `src/app/api/realtime` | `src/lib/auth` | 1 |
| `src/app/api/realtime` | `src/lib/supabase` | 1 |
| `src/app/api/receipts` | `src/dto` | 2 |
| `src/app/api/receipts` | `src/lib/auth` | 1 |
| `src/app/api/receipts` | `src/lib/security` | 1 |
| `src/app/api/receipts` | `src/lib/supabase` | 1 |
| `src/app/api/receipts` | `src/services` | 1 |
| `src/app/api/reminders` | `src/dto` | 2 |
| `src/app/api/reminders` | `src/lib/auth` | 1 |
| `src/app/api/reminders` | `src/lib/supabase` | 1 |
| `src/app/api/reminders` | `src/services` | 1 |
| `src/app/api/search` | `src/dto` | 1 |
| `src/app/api/search` | `src/lib/auth` | 1 |
| `src/app/api/search` | `src/lib/security` | 1 |
| `src/app/api/search` | `src/lib/supabase` | 1 |
| `src/app/api/search` | `src/services` | 1 |
| `src/app/api/settings` | `src/dto` | 9 |
| `src/app/api/settings` | `src/lib/auth` | 6 |
| `src/app/api/settings` | `src/lib/security` | 1 |
| `src/app/api/settings` | `src/lib/supabase` | 6 |
| `src/app/api/settings` | `src/services` | 6 |
| `src/app/auth/callback` | `src/lib/auth` | 1 |
| `src/app/auth/callback` | `src/lib/supabase` | 1 |
| `src/app/auth/signout` | `src/lib/auth` | 2 |
| `src/app/auth/signout` | `src/lib/supabase` | 1 |
| `src/app/join` | `src/components/ui` | 2 |
| `src/app/join` | `src/dto` | 1 |
| `src/app/join` | `src/lib/auth` | 1 |
| `src/app/join` | `src/services` | 1 |
| `src/app/join` | `src/utils` | 1 |
| `src/app/login` | `src/components/ui` | 1 |
| `src/app/login` | `src/lib/auth` | 2 |
| `src/app/login` | `src/utils` | 1 |
| `src/components/onboarding` | `src/components/ui` | 2 |
| `src/components/onboarding` | `src/utils` | 2 |
| `src/components/shared` | `src/components/onboarding` | 2 |
| `src/components/shared` | `src/components/shell` | 2 |
| `src/components/shared` | `src/components/ui` | 10 |
| `src/components/shared` | `src/dto` | 4 |
| `src/components/shared` | `src/utils` | 13 |
| `src/components/shell` | `src/components/onboarding` | 2 |
| `src/components/shell` | `src/components/shared` | 1 |
| `src/components/shell` | `src/components/ui` | 6 |
| `src/components/shell` | `src/dto` | 3 |
| `src/components/shell` | `src/utils` | 10 |
| `src/components/ui` | `src/utils` | 20 |
| `src/dto` | `src/types` | 6 |
| `src/lib/api` | `src/dto` | 1 |
| `src/lib/auth` | `src/lib/supabase` | 1 |
| `src/lib/auth` | `src/utils` | 1 |
| `src/lib/expenses` | `src/lib/groups` | 1 |
| `src/lib/expenses` | `src/types` | 5 |
| `src/lib/expenses` | `src/utils` | 5 |
| `src/lib/groups` | `src/lib/expenses` | 6 |
| `src/lib/groups` | `src/lib/security` | 1 |
| `src/lib/groups` | `src/lib/supabase` | 1 |
| `src/lib/groups` | `src/types` | 11 |
| `src/lib/groups` | `src/utils` | 8 |
| `src/lib/security` | `src/lib/supabase` | 1 |
| `src/lib/settings` | `src/lib/expenses` | 1 |
| `src/lib/settings` | `src/types` | 4 |
| `src/lib/settings` | `src/utils` | 2 |
| `src/lib/supabase` | `src/lib/auth` | 1 |
| `src/lib/supabase` | `src/types` | 3 |
| `src/proxy.ts` | `src/lib/supabase` | 1 |
| `src/services` | `src/dto` | 19 |
| `src/services` | `src/lib/auth` | 5 |
| `src/services` | `src/lib/security` | 1 |
| `src/services` | `src/lib/supabase` | 8 |
| `src/services` | `src/types` | 11 |
| `src/services` | `src/utils` | 20 |
| `src/utils` | `src/dto` | 5 |

## Dependency Cruiser Diagnostics

- **Cruised Modules:** 231
- **Errors:** 20
- **Warnings:** 0

| Severity | Rule | From | To / Cycle |
| --- | --- | --- | --- |
| `error` | `database-types-boundary` | `src/lib/expenses/debt-simplification.ts` | `src/types/database.ts` |
| `error` | `database-types-boundary` | `src/lib/expenses/export.ts` | `src/types/database.ts` |
| `error` | `database-types-boundary` | `src/lib/expenses/ledger.ts` | `src/types/database.ts` |
| `error` | `database-types-boundary` | `src/lib/expenses/queries.ts` | `src/types/database.ts` |
| `error` | `database-types-boundary` | `src/lib/expenses/split-engine.ts` | `src/types/database.ts` |
| `error` | `database-types-boundary` | `src/lib/groups/archive.ts` | `src/types/database.ts` |
| `error` | `database-types-boundary` | `src/lib/groups/audit-log.ts` | `src/types/database.ts` |
| `error` | `database-types-boundary` | `src/lib/groups/cycle-reset.ts` | `src/types/database.ts` |
| `error` | `database-types-boundary` | `src/lib/groups/departure.ts` | `src/types/database.ts` |
| `error` | `database-types-boundary` | `src/lib/groups/invite-utils.ts` | `src/types/database.ts` |
| `error` | `database-types-boundary` | `src/lib/groups/ledger-guards.ts` | `src/types/database.ts` |
| `error` | `database-types-boundary` | `src/lib/groups/ledger-metrics.ts` | `src/types/database.ts` |
| `error` | `database-types-boundary` | `src/lib/groups/onboarding.ts` | `src/types/database.ts` |
| `error` | `database-types-boundary` | `src/lib/groups/reminders.ts` | `src/types/database.ts` |
| `error` | `database-types-boundary` | `src/lib/groups/service.ts` | `src/types/database.ts` |
| `error` | `database-types-boundary` | `src/lib/groups/types.ts` | `src/types/database.ts` |
| `error` | `database-types-boundary` | `src/lib/settings/export.ts` | `src/types/database.ts` |
| `error` | `database-types-boundary` | `src/lib/settings/security.ts` | `src/types/database.ts` |
| `error` | `database-types-boundary` | `src/lib/settings/service.ts` | `src/types/database.ts` |
| `error` | `database-types-boundary` | `src/lib/settings/settlement-handles.ts` | `src/types/database.ts` |
