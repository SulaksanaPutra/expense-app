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
        app_api["src/app/api"]
    end
    subgraph UI_Components["UI Components"]
        components_shared["src/components/shared"]
        components_shell["src/components/shell"]
        components_ui["src/components/ui"]
    end
    subgraph Domain___Lib["Domain & Lib"]
        controllers["src/controllers"]
        lib["src/lib"]
        lib_auth["src/lib/auth"]
        lib_errors["src/lib/errors"]
        lib_security["src/lib/security"]
        lib_supabase["src/lib/supabase"]
        services["src/services"]
    end
    subgraph Shared___Entry["Shared & Entry"]
        dto["src/dto"]
        proxy_ts["src/proxy.ts"]
        types["src/types"]
        utils["src/utils"]
    end

    app -->|4| components_ui
    app -->|2| lib_auth
    app__app_ -->|1| components_shell
    app__app_ -->|3| components_ui
    app__app_ -->|1| controllers
    app__app_ -->|1| dto
    app__app_ -->|1| lib_errors
    app__app__dashboard -->|4| components_shared
    app__app__dashboard -->|3| components_shell
    app__app__dashboard -->|40| components_ui
    app__app__dashboard -->|11| controllers
    app__app__dashboard -->|71| dto
    app__app__dashboard -->|1| lib
    app__app__dashboard -->|1| lib_errors
    app__app__dashboard -->|1| types
    app__app__dashboard -->|27| utils
    app__app__expenses -->|4| components_shared
    app__app__expenses -->|3| components_shell
    app__app__expenses -->|44| components_ui
    app__app__expenses -->|10| controllers
    app__app__expenses -->|93| dto
    app__app__expenses -->|1| lib
    app__app__expenses -->|1| lib_errors
    app__app__expenses -->|27| utils
    app__app__settings -->|1| components_shared
    app__app__settings -->|2| components_shell
    app__app__settings -->|51| components_ui
    app__app__settings -->|5| controllers
    app__app__settings -->|26| dto
    app__app__settings -->|1| lib
    app__app__settings -->|1| lib_errors
    app__app__settings -->|1| types
    app__app__settings -->|7| utils
    app__app__split_groups -->|5| components_shared
    app__app__split_groups -->|3| components_shell
    app__app__split_groups -->|96| components_ui
    app__app__split_groups -->|8| controllers
    app__app__split_groups -->|82| dto
    app__app__split_groups -->|1| lib
    app__app__split_groups -->|1| lib_errors
    app__app__split_groups -->|1| types
    app__app__split_groups -->|29| utils
    app_api -->|28| controllers
    app_api -->|1| dto
    app_api -->|1| lib
    app_api -->|1| lib_errors
    app_api -->|1| lib_security
    app_api -->|1| services
    app_auth_callback -->|1| controllers
    app_auth_signout -->|1| controllers
    app_join -->|1| components_shared
    app_join -->|12| components_ui
    app_join -->|1| controllers
    app_join -->|4| dto
    app_join -->|1| lib
    app_join -->|2| utils
    app_login -->|1| components_shared
    app_login -->|4| components_ui
    app_login -->|2| lib_auth
    app_login -->|3| utils
    components_shared -->|53| components_ui
    components_shared -->|47| dto
    components_shared -->|26| utils
    components_shell -->|7| components_shared
    components_shell -->|30| components_ui
    components_shell -->|13| dto
    components_shell -->|17| utils
    components_ui -->|21| utils
    controllers -->|42| dto
    controllers -->|61| lib
    controllers -->|16| lib_auth
    controllers -->|2| lib_security
    controllers -->|110| services
    controllers -->|24| types
    controllers -->|3| utils
    dto -->|28| lib
    dto -->|25| types
    lib -->|3| dto
    lib -->|2| types
    lib_auth -->|1| lib
    lib_auth -->|1| lib_supabase
    lib_auth -->|1| utils
    lib_errors -->|2| lib
    lib_security -->|1| lib
    lib_security -->|1| lib_supabase
    lib_security -->|1| types
    lib_supabase -->|3| lib
    lib_supabase -->|1| lib_auth
    lib_supabase -->|4| types
    proxy_ts -->|1| lib_supabase
    services -->|21| dto
    services -->|15| lib
    services -->|3| lib_auth
    services -->|2| lib_supabase
    services -->|27| types
    services -->|2| utils
    utils -->|1| dto
```

## Module Dependency Summary

| Module | Files | Internal Imports | Depends On | Depended By |
| --- | ---: | ---: | --- | --- |
| `src/app` | 6 | 7 | `src/components/ui`, `src/lib/auth` | - |
| `src/app/(app)` | 2 | 7 | `src/components/shell`, `src/components/ui`, `src/controllers`, `src/dto`, `src/lib/errors` | - |
| `src/app/(app)/dashboard` | 21 | 189 | `src/components/shared`, `src/components/shell`, `src/components/ui`, `src/controllers`, `src/dto`, `src/lib`, `src/lib/errors`, `src/types`, `src/utils` | - |
| `src/app/(app)/expenses` | 30 | 232 | `src/components/shared`, `src/components/shell`, `src/components/ui`, `src/controllers`, `src/dto`, `src/lib`, `src/lib/errors`, `src/utils` | - |
| `src/app/(app)/settings` | 15 | 118 | `src/components/shared`, `src/components/shell`, `src/components/ui`, `src/controllers`, `src/dto`, `src/lib`, `src/lib/errors`, `src/types`, `src/utils` | - |
| `src/app/(app)/split-groups` | 39 | 316 | `src/components/shared`, `src/components/shell`, `src/components/ui`, `src/controllers`, `src/dto`, `src/lib`, `src/lib/errors`, `src/types`, `src/utils` | - |
| `src/app/api` | 1 | 33 | `src/controllers`, `src/dto`, `src/lib`, `src/lib/errors`, `src/lib/security`, `src/services` | - |
| `src/app/auth/callback` | 1 | 1 | `src/controllers` | - |
| `src/app/auth/signout` | 1 | 1 | `src/controllers` | - |
| `src/app/join` | 7 | 29 | `src/components/shared`, `src/components/ui`, `src/controllers`, `src/dto`, `src/lib`, `src/utils` | - |
| `src/app/login` | 2 | 11 | `src/components/shared`, `src/components/ui`, `src/lib/auth`, `src/utils` | - |
| `src/components/shared` | 29 | 162 | `src/components/ui`, `src/dto`, `src/utils` | `src/app/(app)/dashboard`, `src/app/(app)/expenses`, `src/app/(app)/settings`, `src/app/(app)/split-groups`, `src/app/join`, `src/app/login`, `src/components/shell` |
| `src/components/shell` | 18 | 97 | `src/components/shared`, `src/components/ui`, `src/dto`, `src/utils` | `src/app/(app)`, `src/app/(app)/dashboard`, `src/app/(app)/expenses`, `src/app/(app)/settings`, `src/app/(app)/split-groups` |
| `src/components/ui` | 21 | 30 | `src/utils` | `src/app`, `src/app/(app)`, `src/app/(app)/dashboard`, `src/app/(app)/expenses`, `src/app/(app)/settings`, `src/app/(app)/split-groups`, `src/app/join`, `src/app/login`, `src/components/shared`, `src/components/shell` |
| `src/controllers` | 28 | 258 | `src/dto`, `src/lib`, `src/lib/auth`, `src/lib/security`, `src/services`, `src/types`, `src/utils` | `src/app/(app)`, `src/app/(app)/dashboard`, `src/app/(app)/expenses`, `src/app/(app)/settings`, `src/app/(app)/split-groups`, `src/app/api`, `src/app/auth/callback`, `src/app/auth/signout`, `src/app/join` |
| `src/dto` | 32 | 92 | `src/lib`, `src/types` | `src/app/(app)`, `src/app/(app)/dashboard`, `src/app/(app)/expenses`, `src/app/(app)/settings`, `src/app/(app)/split-groups`, `src/app/api`, `src/app/join`, `src/components/shared`, `src/components/shell`, `src/controllers`, `src/lib`, `src/services`, `src/utils` |
| `src/lib` | 8 | 11 | `src/dto`, `src/types` | `src/app/(app)/dashboard`, `src/app/(app)/expenses`, `src/app/(app)/settings`, `src/app/(app)/split-groups`, `src/app/api`, `src/app/join`, `src/controllers`, `src/dto`, `src/lib/auth`, `src/lib/errors`, `src/lib/security`, `src/lib/supabase`, `src/services` |
| `src/lib/auth` | 2 | 3 | `src/lib`, `src/lib/supabase`, `src/utils` | `src/app`, `src/app/login`, `src/controllers`, `src/lib/supabase`, `src/services` |
| `src/lib/errors` | 2 | 2 | `src/lib` | `src/app/(app)`, `src/app/(app)/dashboard`, `src/app/(app)/expenses`, `src/app/(app)/settings`, `src/app/(app)/split-groups`, `src/app/api` |
| `src/lib/security` | 3 | 3 | `src/lib`, `src/lib/supabase`, `src/types` | `src/app/api`, `src/controllers` |
| `src/lib/supabase` | 5 | 11 | `src/lib`, `src/lib/auth`, `src/types` | `src/lib/auth`, `src/lib/security`, `src/proxy.ts`, `src/services` |
| `src/proxy.ts` | 1 | 1 | `src/lib/supabase` | - |
| `src/services` | 28 | 95 | `src/dto`, `src/lib`, `src/lib/auth`, `src/lib/supabase`, `src/types`, `src/utils` | `src/app/api`, `src/controllers` |
| `src/types` | 25 | 48 | - | `src/app/(app)/dashboard`, `src/app/(app)/settings`, `src/app/(app)/split-groups`, `src/controllers`, `src/dto`, `src/lib`, `src/lib/security`, `src/lib/supabase`, `src/services` |
| `src/utils` | 11 | 3 | `src/dto` | `src/app/(app)/dashboard`, `src/app/(app)/expenses`, `src/app/(app)/settings`, `src/app/(app)/split-groups`, `src/app/join`, `src/app/login`, `src/components/shared`, `src/components/shell`, `src/components/ui`, `src/controllers`, `src/lib/auth`, `src/services` |

## Cross-Module Edges

| From | To | Import Count |
| --- | --- | ---: |
| `src/app` | `src/components/ui` | 4 |
| `src/app` | `src/lib/auth` | 2 |
| `src/app/(app)` | `src/components/shell` | 1 |
| `src/app/(app)` | `src/components/ui` | 3 |
| `src/app/(app)` | `src/controllers` | 1 |
| `src/app/(app)` | `src/dto` | 1 |
| `src/app/(app)` | `src/lib/errors` | 1 |
| `src/app/(app)/dashboard` | `src/components/shared` | 4 |
| `src/app/(app)/dashboard` | `src/components/shell` | 3 |
| `src/app/(app)/dashboard` | `src/components/ui` | 40 |
| `src/app/(app)/dashboard` | `src/controllers` | 11 |
| `src/app/(app)/dashboard` | `src/dto` | 71 |
| `src/app/(app)/dashboard` | `src/lib` | 1 |
| `src/app/(app)/dashboard` | `src/lib/errors` | 1 |
| `src/app/(app)/dashboard` | `src/types` | 1 |
| `src/app/(app)/dashboard` | `src/utils` | 27 |
| `src/app/(app)/expenses` | `src/components/shared` | 4 |
| `src/app/(app)/expenses` | `src/components/shell` | 3 |
| `src/app/(app)/expenses` | `src/components/ui` | 44 |
| `src/app/(app)/expenses` | `src/controllers` | 10 |
| `src/app/(app)/expenses` | `src/dto` | 93 |
| `src/app/(app)/expenses` | `src/lib` | 1 |
| `src/app/(app)/expenses` | `src/lib/errors` | 1 |
| `src/app/(app)/expenses` | `src/utils` | 27 |
| `src/app/(app)/settings` | `src/components/shared` | 1 |
| `src/app/(app)/settings` | `src/components/shell` | 2 |
| `src/app/(app)/settings` | `src/components/ui` | 51 |
| `src/app/(app)/settings` | `src/controllers` | 5 |
| `src/app/(app)/settings` | `src/dto` | 26 |
| `src/app/(app)/settings` | `src/lib` | 1 |
| `src/app/(app)/settings` | `src/lib/errors` | 1 |
| `src/app/(app)/settings` | `src/types` | 1 |
| `src/app/(app)/settings` | `src/utils` | 7 |
| `src/app/(app)/split-groups` | `src/components/shared` | 5 |
| `src/app/(app)/split-groups` | `src/components/shell` | 3 |
| `src/app/(app)/split-groups` | `src/components/ui` | 96 |
| `src/app/(app)/split-groups` | `src/controllers` | 8 |
| `src/app/(app)/split-groups` | `src/dto` | 82 |
| `src/app/(app)/split-groups` | `src/lib` | 1 |
| `src/app/(app)/split-groups` | `src/lib/errors` | 1 |
| `src/app/(app)/split-groups` | `src/types` | 1 |
| `src/app/(app)/split-groups` | `src/utils` | 29 |
| `src/app/api` | `src/controllers` | 28 |
| `src/app/api` | `src/dto` | 1 |
| `src/app/api` | `src/lib` | 1 |
| `src/app/api` | `src/lib/errors` | 1 |
| `src/app/api` | `src/lib/security` | 1 |
| `src/app/api` | `src/services` | 1 |
| `src/app/auth/callback` | `src/controllers` | 1 |
| `src/app/auth/signout` | `src/controllers` | 1 |
| `src/app/join` | `src/components/shared` | 1 |
| `src/app/join` | `src/components/ui` | 12 |
| `src/app/join` | `src/controllers` | 1 |
| `src/app/join` | `src/dto` | 4 |
| `src/app/join` | `src/lib` | 1 |
| `src/app/join` | `src/utils` | 2 |
| `src/app/login` | `src/components/shared` | 1 |
| `src/app/login` | `src/components/ui` | 4 |
| `src/app/login` | `src/lib/auth` | 2 |
| `src/app/login` | `src/utils` | 3 |
| `src/components/shared` | `src/components/ui` | 53 |
| `src/components/shared` | `src/dto` | 47 |
| `src/components/shared` | `src/utils` | 26 |
| `src/components/shell` | `src/components/shared` | 7 |
| `src/components/shell` | `src/components/ui` | 30 |
| `src/components/shell` | `src/dto` | 13 |
| `src/components/shell` | `src/utils` | 17 |
| `src/components/ui` | `src/utils` | 21 |
| `src/controllers` | `src/dto` | 42 |
| `src/controllers` | `src/lib` | 61 |
| `src/controllers` | `src/lib/auth` | 16 |
| `src/controllers` | `src/lib/security` | 2 |
| `src/controllers` | `src/services` | 110 |
| `src/controllers` | `src/types` | 24 |
| `src/controllers` | `src/utils` | 3 |
| `src/dto` | `src/lib` | 28 |
| `src/dto` | `src/types` | 25 |
| `src/lib` | `src/dto` | 3 |
| `src/lib` | `src/types` | 2 |
| `src/lib/auth` | `src/lib` | 1 |
| `src/lib/auth` | `src/lib/supabase` | 1 |
| `src/lib/auth` | `src/utils` | 1 |
| `src/lib/errors` | `src/lib` | 2 |
| `src/lib/security` | `src/lib` | 1 |
| `src/lib/security` | `src/lib/supabase` | 1 |
| `src/lib/security` | `src/types` | 1 |
| `src/lib/supabase` | `src/lib` | 3 |
| `src/lib/supabase` | `src/lib/auth` | 1 |
| `src/lib/supabase` | `src/types` | 4 |
| `src/proxy.ts` | `src/lib/supabase` | 1 |
| `src/services` | `src/dto` | 21 |
| `src/services` | `src/lib` | 15 |
| `src/services` | `src/lib/auth` | 3 |
| `src/services` | `src/lib/supabase` | 2 |
| `src/services` | `src/types` | 27 |
| `src/services` | `src/utils` | 2 |
| `src/utils` | `src/dto` | 1 |

## Dependency Cruiser Diagnostics

- **Cruised Modules:** 340
- **Errors:** 0
- **Warnings:** 0
