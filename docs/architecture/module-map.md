# Feature & Domain Module Dependency Map

Deterministically generated from `src/` via `dependency-cruiser` (`npm run docs:module-map`).

```mermaid
flowchart LR
    subgraph App_Routes["App Routes"]
        app["src/app"]
        app__app_["src/app/(app)"]
        app__app__dashboard["src/app/(app)/dashboard"]
        app__app__expenses["src/app/(app)/expenses"]
        app__app__reports["src/app/(app)/reports"]
        app__app__settings["src/app/(app)/settings"]
        app__app__split_groups["src/app/(app)/split-groups"]
        app_auth_callback["src/app/auth/callback"]
        app_auth_signout["src/app/auth/signout"]
        app_components["src/app/components"]
        app_join["src/app/join"]
        app_login["src/app/login"]
    end
    subgraph API_Routes["API Routes"]
        app_api["src/app/api"]
    end
    subgraph UI_Components["UI Components"]
        components_shared["src/components/shared"]
        components_shell["src/components/shell"]
        components_ui["src/components/ui"]
    end
    subgraph Domain___Lib["Domain & Lib"]
        controllers["src/controllers"]
        lib_api["src/lib/api"]
        lib_auth["src/lib/auth"]
        lib_errors["src/lib/errors"]
        lib_llm["src/lib/llm"]
        lib_security["src/lib/security"]
        lib_supabase["src/lib/supabase"]
        lib_transform["src/lib/transform"]
        lib_validation["src/lib/validation"]
        services["src/services"]
    end
    subgraph Shared___Entry["Shared & Entry"]
        dto["src/dto"]
        instrumentation_client_ts["src/instrumentation-client.ts"]
        instrumentation_ts["src/instrumentation.ts"]
        proxy_ts["src/proxy.ts"]
        types["src/types"]
        utils["src/utils"]
    end

    app -->|1| app_components
    app -->|4| components_ui
    app -->|2| lib_auth
    app__app_ -->|2| components_shell
    app__app_ -->|3| components_ui
    app__app_ -->|4| controllers
    app__app_ -->|1| lib_api
    app__app_ -->|2| lib_errors
    app__app__dashboard -->|8| components_shared
    app__app__dashboard -->|6| components_shell
    app__app__dashboard -->|45| components_ui
    app__app__dashboard -->|11| controllers
    app__app__dashboard -->|73| dto
    app__app__dashboard -->|1| lib_api
    app__app__dashboard -->|1| lib_errors
    app__app__dashboard -->|1| types
    app__app__dashboard -->|42| utils
    app__app__expenses -->|9| components_shared
    app__app__expenses -->|9| components_shell
    app__app__expenses -->|45| components_ui
    app__app__expenses -->|10| controllers
    app__app__expenses -->|89| dto
    app__app__expenses -->|1| lib_api
    app__app__expenses -->|1| lib_errors
    app__app__expenses -->|43| utils
    app__app__reports -->|2| components_shared
    app__app__reports -->|4| components_shell
    app__app__reports -->|57| components_ui
    app__app__reports -->|3| controllers
    app__app__reports -->|48| dto
    app__app__reports -->|3| lib_errors
    app__app__reports -->|2| lib_transform
    app__app__reports -->|2| types
    app__app__reports -->|43| utils
    app__app__settings -->|1| components_shared
    app__app__settings -->|4| components_shell
    app__app__settings -->|54| components_ui
    app__app__settings -->|6| controllers
    app__app__settings -->|29| dto
    app__app__settings -->|1| lib_api
    app__app__settings -->|2| lib_errors
    app__app__settings -->|2| types
    app__app__settings -->|15| utils
    app__app__split_groups -->|12| components_shared
    app__app__split_groups -->|14| components_shell
    app__app__split_groups -->|104| components_ui
    app__app__split_groups -->|8| controllers
    app__app__split_groups -->|70| dto
    app__app__split_groups -->|1| lib_api
    app__app__split_groups -->|1| lib_errors
    app__app__split_groups -->|1| types
    app__app__split_groups -->|41| utils
    app_api -->|32| controllers
    app_api -->|1| dto
    app_api -->|1| lib_api
    app_api -->|2| lib_auth
    app_api -->|2| lib_errors
    app_api -->|1| lib_security
    app_auth_callback -->|1| controllers
    app_auth_callback -->|1| lib_auth
    app_auth_callback -->|1| lib_errors
    app_auth_signout -->|1| controllers
    app_auth_signout -->|1| lib_auth
    app_join -->|1| components_shared
    app_join -->|12| components_ui
    app_join -->|1| controllers
    app_join -->|6| dto
    app_join -->|1| lib_errors
    app_join -->|2| utils
    app_login -->|1| components_shared
    app_login -->|4| components_ui
    app_login -->|2| lib_auth
    app_login -->|3| utils
    components_shared -->|57| components_ui
    components_shared -->|66| dto
    components_shared -->|42| utils
    components_shell -->|10| components_shared
    components_shell -->|47| components_ui
    components_shell -->|28| dto
    components_shell -->|57| utils
    components_ui -->|39| utils
    controllers -->|51| dto
    controllers -->|8| lib_api
    controllers -->|47| lib_auth
    controllers -->|18| lib_errors
    controllers -->|2| lib_llm
    controllers -->|21| lib_transform
    controllers -->|32| lib_validation
    controllers -->|82| services
    controllers -->|26| types
    controllers -->|6| utils
    dto -->|28| lib_transform
    dto -->|28| types
    lib_api -->|4| dto
    lib_api -->|2| lib_errors
    lib_api -->|1| lib_llm
    lib_api -->|1| lib_transform
    lib_api -->|1| types
    lib_auth -->|2| lib_errors
    lib_auth -->|5| lib_supabase
    lib_auth -->|1| types
    lib_auth -->|1| utils
    lib_llm -->|3| dto
    lib_llm -->|6| lib_errors
    lib_llm -->|9| types
    lib_security -->|2| dto
    lib_security -->|3| lib_errors
    lib_security -->|1| lib_supabase
    lib_security -->|2| types
    lib_supabase -->|1| dto
    lib_supabase -->|1| lib_auth
    lib_supabase -->|4| lib_errors
    lib_supabase -->|1| lib_security
    lib_supabase -->|7| types
    lib_transform -->|5| dto
    lib_transform -->|1| lib_api
    lib_transform -->|7| lib_errors
    lib_transform -->|5| types
    lib_validation -->|1| lib_errors
    proxy_ts -->|1| lib_supabase
    services -->|31| dto
    services -->|11| lib_api
    services -->|30| lib_auth
    services -->|21| lib_errors
    services -->|3| lib_llm
    services -->|4| lib_security
    services -->|3| lib_supabase
    services -->|2| lib_transform
    services -->|31| types
    services -->|5| utils
    utils -->|12| dto
    utils -->|3| types
```

## Module Dependency Summary

| Module | Files | Internal Imports | Depends On | Depended By |
| --- | ---: | ---: | --- | --- |
| `src/app` | 6 | 8 | `src/app/components`, `src/components/ui`, `src/lib/auth` | - |
| `src/app/(app)` | 2 | 12 | `src/components/shell`, `src/components/ui`, `src/controllers`, `src/lib/api`, `src/lib/errors` | - |
| `src/app/(app)/dashboard` | 23 | 219 | `src/components/shared`, `src/components/shell`, `src/components/ui`, `src/controllers`, `src/dto`, `src/lib/api`, `src/lib/errors`, `src/types`, `src/utils` | - |
| `src/app/(app)/expenses` | 30 | 253 | `src/components/shared`, `src/components/shell`, `src/components/ui`, `src/controllers`, `src/dto`, `src/lib/api`, `src/lib/errors`, `src/utils` | - |
| `src/app/(app)/reports` | 31 | 213 | `src/components/shared`, `src/components/shell`, `src/components/ui`, `src/controllers`, `src/dto`, `src/lib/errors`, `src/lib/transform`, `src/types`, `src/utils` | - |
| `src/app/(app)/settings` | 16 | 138 | `src/components/shared`, `src/components/shell`, `src/components/ui`, `src/controllers`, `src/dto`, `src/lib/api`, `src/lib/errors`, `src/types`, `src/utils` | - |
| `src/app/(app)/split-groups` | 39 | 342 | `src/components/shared`, `src/components/shell`, `src/components/ui`, `src/controllers`, `src/dto`, `src/lib/api`, `src/lib/errors`, `src/types`, `src/utils` | - |
| `src/app/api` | 1 | 39 | `src/controllers`, `src/dto`, `src/lib/api`, `src/lib/auth`, `src/lib/errors`, `src/lib/security` | - |
| `src/app/auth/callback` | 1 | 3 | `src/controllers`, `src/lib/auth`, `src/lib/errors` | - |
| `src/app/auth/signout` | 1 | 2 | `src/controllers`, `src/lib/auth` | - |
| `src/app/components` | 1 | 0 | - | `src/app` |
| `src/app/join` | 7 | 31 | `src/components/shared`, `src/components/ui`, `src/controllers`, `src/dto`, `src/lib/errors`, `src/utils` | - |
| `src/app/login` | 2 | 11 | `src/components/shared`, `src/components/ui`, `src/lib/auth`, `src/utils` | - |
| `src/components/shared` | 37 | 210 | `src/components/ui`, `src/dto`, `src/utils` | `src/app/(app)/dashboard`, `src/app/(app)/expenses`, `src/app/(app)/reports`, `src/app/(app)/settings`, `src/app/(app)/split-groups`, `src/app/join`, `src/app/login`, `src/components/shell` |
| `src/components/shell` | 35 | 208 | `src/components/shared`, `src/components/ui`, `src/dto`, `src/utils` | `src/app/(app)`, `src/app/(app)/dashboard`, `src/app/(app)/expenses`, `src/app/(app)/reports`, `src/app/(app)/settings`, `src/app/(app)/split-groups` |
| `src/components/ui` | 38 | 73 | `src/utils` | `src/app`, `src/app/(app)`, `src/app/(app)/dashboard`, `src/app/(app)/expenses`, `src/app/(app)/reports`, `src/app/(app)/settings`, `src/app/(app)/split-groups`, `src/app/join`, `src/app/login`, `src/components/shared`, `src/components/shell` |
| `src/controllers` | 32 | 293 | `src/dto`, `src/lib/api`, `src/lib/auth`, `src/lib/errors`, `src/lib/llm`, `src/lib/transform`, `src/lib/validation`, `src/services`, `src/types`, `src/utils` | `src/app/(app)`, `src/app/(app)/dashboard`, `src/app/(app)/expenses`, `src/app/(app)/reports`, `src/app/(app)/settings`, `src/app/(app)/split-groups`, `src/app/api`, `src/app/auth/callback`, `src/app/auth/signout`, `src/app/join` |
| `src/dto` | 36 | 98 | `src/lib/transform`, `src/types` | `src/app/(app)/dashboard`, `src/app/(app)/expenses`, `src/app/(app)/reports`, `src/app/(app)/settings`, `src/app/(app)/split-groups`, `src/app/api`, `src/app/join`, `src/components/shared`, `src/components/shell`, `src/controllers`, `src/lib/api`, `src/lib/llm`, `src/lib/security`, `src/lib/supabase`, `src/lib/transform`, `src/services`, `src/utils` |
| `src/instrumentation-client.ts` | 1 | 0 | - | - |
| `src/instrumentation.ts` | 1 | 0 | - | - |
| `src/lib/api` | 4 | 9 | `src/dto`, `src/lib/errors`, `src/lib/llm`, `src/lib/transform`, `src/types` | `src/app/(app)`, `src/app/(app)/dashboard`, `src/app/(app)/expenses`, `src/app/(app)/settings`, `src/app/(app)/split-groups`, `src/app/api`, `src/controllers`, `src/lib/transform`, `src/services` |
| `src/lib/auth` | 3 | 9 | `src/lib/errors`, `src/lib/supabase`, `src/types`, `src/utils` | `src/app`, `src/app/api`, `src/app/auth/callback`, `src/app/auth/signout`, `src/app/login`, `src/controllers`, `src/lib/supabase`, `src/services` |
| `src/lib/errors` | 4 | 3 | - | `src/app/(app)`, `src/app/(app)/dashboard`, `src/app/(app)/expenses`, `src/app/(app)/reports`, `src/app/(app)/settings`, `src/app/(app)/split-groups`, `src/app/api`, `src/app/auth/callback`, `src/app/join`, `src/controllers`, `src/lib/api`, `src/lib/auth`, `src/lib/llm`, `src/lib/security`, `src/lib/supabase`, `src/lib/transform`, `src/lib/validation`, `src/services` |
| `src/lib/llm` | 9 | 36 | `src/dto`, `src/lib/errors`, `src/types` | `src/controllers`, `src/lib/api`, `src/services` |
| `src/lib/security` | 4 | 8 | `src/dto`, `src/lib/errors`, `src/lib/supabase`, `src/types` | `src/app/api`, `src/lib/supabase`, `src/services` |
| `src/lib/supabase` | 11 | 30 | `src/dto`, `src/lib/auth`, `src/lib/errors`, `src/lib/security`, `src/types` | `src/lib/auth`, `src/lib/security`, `src/proxy.ts`, `src/services` |
| `src/lib/transform` | 8 | 24 | `src/dto`, `src/lib/api`, `src/lib/errors`, `src/types` | `src/app/(app)/reports`, `src/controllers`, `src/dto`, `src/lib/api`, `src/services` |
| `src/lib/validation` | 1 | 1 | `src/lib/errors` | `src/controllers` |
| `src/proxy.ts` | 1 | 1 | `src/lib/supabase` | - |
| `src/services` | 32 | 141 | `src/dto`, `src/lib/api`, `src/lib/auth`, `src/lib/errors`, `src/lib/llm`, `src/lib/security`, `src/lib/supabase`, `src/lib/transform`, `src/types`, `src/utils` | `src/controllers` |
| `src/types` | 30 | 54 | - | `src/app/(app)/dashboard`, `src/app/(app)/reports`, `src/app/(app)/settings`, `src/app/(app)/split-groups`, `src/controllers`, `src/dto`, `src/lib/api`, `src/lib/auth`, `src/lib/llm`, `src/lib/security`, `src/lib/supabase`, `src/lib/transform`, `src/services`, `src/utils` |
| `src/utils` | 20 | 20 | `src/dto`, `src/types` | `src/app/(app)/dashboard`, `src/app/(app)/expenses`, `src/app/(app)/reports`, `src/app/(app)/settings`, `src/app/(app)/split-groups`, `src/app/join`, `src/app/login`, `src/components/shared`, `src/components/shell`, `src/components/ui`, `src/controllers`, `src/lib/auth`, `src/services` |

## Cross-Module Edges

| From | To | Import Count |
| --- | --- | ---: |
| `src/app` | `src/app/components` | 1 |
| `src/app` | `src/components/ui` | 4 |
| `src/app` | `src/lib/auth` | 2 |
| `src/app/(app)` | `src/components/shell` | 2 |
| `src/app/(app)` | `src/components/ui` | 3 |
| `src/app/(app)` | `src/controllers` | 4 |
| `src/app/(app)` | `src/lib/api` | 1 |
| `src/app/(app)` | `src/lib/errors` | 2 |
| `src/app/(app)/dashboard` | `src/components/shared` | 8 |
| `src/app/(app)/dashboard` | `src/components/shell` | 6 |
| `src/app/(app)/dashboard` | `src/components/ui` | 45 |
| `src/app/(app)/dashboard` | `src/controllers` | 11 |
| `src/app/(app)/dashboard` | `src/dto` | 73 |
| `src/app/(app)/dashboard` | `src/lib/api` | 1 |
| `src/app/(app)/dashboard` | `src/lib/errors` | 1 |
| `src/app/(app)/dashboard` | `src/types` | 1 |
| `src/app/(app)/dashboard` | `src/utils` | 42 |
| `src/app/(app)/expenses` | `src/components/shared` | 9 |
| `src/app/(app)/expenses` | `src/components/shell` | 9 |
| `src/app/(app)/expenses` | `src/components/ui` | 45 |
| `src/app/(app)/expenses` | `src/controllers` | 10 |
| `src/app/(app)/expenses` | `src/dto` | 89 |
| `src/app/(app)/expenses` | `src/lib/api` | 1 |
| `src/app/(app)/expenses` | `src/lib/errors` | 1 |
| `src/app/(app)/expenses` | `src/utils` | 43 |
| `src/app/(app)/reports` | `src/components/shared` | 2 |
| `src/app/(app)/reports` | `src/components/shell` | 4 |
| `src/app/(app)/reports` | `src/components/ui` | 57 |
| `src/app/(app)/reports` | `src/controllers` | 3 |
| `src/app/(app)/reports` | `src/dto` | 48 |
| `src/app/(app)/reports` | `src/lib/errors` | 3 |
| `src/app/(app)/reports` | `src/lib/transform` | 2 |
| `src/app/(app)/reports` | `src/types` | 2 |
| `src/app/(app)/reports` | `src/utils` | 43 |
| `src/app/(app)/settings` | `src/components/shared` | 1 |
| `src/app/(app)/settings` | `src/components/shell` | 4 |
| `src/app/(app)/settings` | `src/components/ui` | 54 |
| `src/app/(app)/settings` | `src/controllers` | 6 |
| `src/app/(app)/settings` | `src/dto` | 29 |
| `src/app/(app)/settings` | `src/lib/api` | 1 |
| `src/app/(app)/settings` | `src/lib/errors` | 2 |
| `src/app/(app)/settings` | `src/types` | 2 |
| `src/app/(app)/settings` | `src/utils` | 15 |
| `src/app/(app)/split-groups` | `src/components/shared` | 12 |
| `src/app/(app)/split-groups` | `src/components/shell` | 14 |
| `src/app/(app)/split-groups` | `src/components/ui` | 104 |
| `src/app/(app)/split-groups` | `src/controllers` | 8 |
| `src/app/(app)/split-groups` | `src/dto` | 70 |
| `src/app/(app)/split-groups` | `src/lib/api` | 1 |
| `src/app/(app)/split-groups` | `src/lib/errors` | 1 |
| `src/app/(app)/split-groups` | `src/types` | 1 |
| `src/app/(app)/split-groups` | `src/utils` | 41 |
| `src/app/api` | `src/controllers` | 32 |
| `src/app/api` | `src/dto` | 1 |
| `src/app/api` | `src/lib/api` | 1 |
| `src/app/api` | `src/lib/auth` | 2 |
| `src/app/api` | `src/lib/errors` | 2 |
| `src/app/api` | `src/lib/security` | 1 |
| `src/app/auth/callback` | `src/controllers` | 1 |
| `src/app/auth/callback` | `src/lib/auth` | 1 |
| `src/app/auth/callback` | `src/lib/errors` | 1 |
| `src/app/auth/signout` | `src/controllers` | 1 |
| `src/app/auth/signout` | `src/lib/auth` | 1 |
| `src/app/join` | `src/components/shared` | 1 |
| `src/app/join` | `src/components/ui` | 12 |
| `src/app/join` | `src/controllers` | 1 |
| `src/app/join` | `src/dto` | 6 |
| `src/app/join` | `src/lib/errors` | 1 |
| `src/app/join` | `src/utils` | 2 |
| `src/app/login` | `src/components/shared` | 1 |
| `src/app/login` | `src/components/ui` | 4 |
| `src/app/login` | `src/lib/auth` | 2 |
| `src/app/login` | `src/utils` | 3 |
| `src/components/shared` | `src/components/ui` | 57 |
| `src/components/shared` | `src/dto` | 66 |
| `src/components/shared` | `src/utils` | 42 |
| `src/components/shell` | `src/components/shared` | 10 |
| `src/components/shell` | `src/components/ui` | 47 |
| `src/components/shell` | `src/dto` | 28 |
| `src/components/shell` | `src/utils` | 57 |
| `src/components/ui` | `src/utils` | 39 |
| `src/controllers` | `src/dto` | 51 |
| `src/controllers` | `src/lib/api` | 8 |
| `src/controllers` | `src/lib/auth` | 47 |
| `src/controllers` | `src/lib/errors` | 18 |
| `src/controllers` | `src/lib/llm` | 2 |
| `src/controllers` | `src/lib/transform` | 21 |
| `src/controllers` | `src/lib/validation` | 32 |
| `src/controllers` | `src/services` | 82 |
| `src/controllers` | `src/types` | 26 |
| `src/controllers` | `src/utils` | 6 |
| `src/dto` | `src/lib/transform` | 28 |
| `src/dto` | `src/types` | 28 |
| `src/lib/api` | `src/dto` | 4 |
| `src/lib/api` | `src/lib/errors` | 2 |
| `src/lib/api` | `src/lib/llm` | 1 |
| `src/lib/api` | `src/lib/transform` | 1 |
| `src/lib/api` | `src/types` | 1 |
| `src/lib/auth` | `src/lib/errors` | 2 |
| `src/lib/auth` | `src/lib/supabase` | 5 |
| `src/lib/auth` | `src/types` | 1 |
| `src/lib/auth` | `src/utils` | 1 |
| `src/lib/llm` | `src/dto` | 3 |
| `src/lib/llm` | `src/lib/errors` | 6 |
| `src/lib/llm` | `src/types` | 9 |
| `src/lib/security` | `src/dto` | 2 |
| `src/lib/security` | `src/lib/errors` | 3 |
| `src/lib/security` | `src/lib/supabase` | 1 |
| `src/lib/security` | `src/types` | 2 |
| `src/lib/supabase` | `src/dto` | 1 |
| `src/lib/supabase` | `src/lib/auth` | 1 |
| `src/lib/supabase` | `src/lib/errors` | 4 |
| `src/lib/supabase` | `src/lib/security` | 1 |
| `src/lib/supabase` | `src/types` | 7 |
| `src/lib/transform` | `src/dto` | 5 |
| `src/lib/transform` | `src/lib/api` | 1 |
| `src/lib/transform` | `src/lib/errors` | 7 |
| `src/lib/transform` | `src/types` | 5 |
| `src/lib/validation` | `src/lib/errors` | 1 |
| `src/proxy.ts` | `src/lib/supabase` | 1 |
| `src/services` | `src/dto` | 31 |
| `src/services` | `src/lib/api` | 11 |
| `src/services` | `src/lib/auth` | 30 |
| `src/services` | `src/lib/errors` | 21 |
| `src/services` | `src/lib/llm` | 3 |
| `src/services` | `src/lib/security` | 4 |
| `src/services` | `src/lib/supabase` | 3 |
| `src/services` | `src/lib/transform` | 2 |
| `src/services` | `src/types` | 31 |
| `src/services` | `src/utils` | 5 |
| `src/utils` | `src/dto` | 12 |
| `src/utils` | `src/types` | 3 |

## Dependency Cruiser Diagnostics

- **Cruised Modules:** 471
- **Errors:** 0
- **Warnings:** 0
