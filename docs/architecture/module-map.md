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
        components_onboarding["src/components/onboarding"]
        components_shared["src/components/shared"]
        components_shell["src/components/shell"]
        components_ui["src/components/ui"]
    end
    subgraph Domain___Lib["Domain & Lib"]
        controllers["src/controllers"]
        lib["src/lib"]
        lib_api["src/lib/api"]
        lib_auth["src/lib/auth"]
        lib_security["src/lib/security"]
        lib_supabase["src/lib/supabase"]
        services["src/services"]
        services_engines["src/services/engines"]
    end
    subgraph Shared___Entry["Shared & Entry"]
        dto["src/dto"]
        proxy_ts["src/proxy.ts"]
        types["src/types"]
        utils["src/utils"]
    end

    app -->|2| components_ui
    app -->|2| lib_auth
    app__app_ -->|1| components_shell
    app__app_ -->|1| components_ui
    app__app_ -->|1| controllers
    app__app_ -->|1| dto
    app__app__dashboard -->|2| components_shared
    app__app__dashboard -->|4| components_shell
    app__app__dashboard -->|15| components_ui
    app__app__dashboard -->|1| controllers
    app__app__dashboard -->|19| dto
    app__app__dashboard -->|1| lib
    app__app__dashboard -->|17| utils
    app__app__expenses -->|3| components_shared
    app__app__expenses -->|4| components_shell
    app__app__expenses -->|12| components_ui
    app__app__expenses -->|1| controllers
    app__app__expenses -->|13| dto
    app__app__expenses -->|1| lib
    app__app__expenses -->|11| utils
    app__app__settings -->|1| components_shell
    app__app__settings -->|14| components_ui
    app__app__settings -->|2| controllers
    app__app__settings -->|11| dto
    app__app__settings -->|1| lib
    app__app__settings -->|5| utils
    app__app__split_groups -->|1| components_onboarding
    app__app__split_groups -->|3| components_shared
    app__app__split_groups -->|8| components_shell
    app__app__split_groups -->|21| components_ui
    app__app__split_groups -->|1| controllers
    app__app__split_groups -->|30| dto
    app__app__split_groups -->|1| lib
    app__app__split_groups -->|17| utils
    app_api -->|19| controllers
    app_api -->|1| dto
    app_api -->|1| lib
    app_api -->|1| lib_security
    app_api -->|1| services
    app_auth_callback -->|1| controllers
    app_auth_signout -->|1| controllers
    app_join -->|2| components_ui
    app_join -->|1| controllers
    app_join -->|2| dto
    app_join -->|1| lib
    app_login -->|1| components_ui
    app_login -->|2| lib_auth
    app_login -->|1| utils
    components_onboarding -->|2| components_ui
    components_onboarding -->|2| utils
    components_shared -->|2| components_onboarding
    components_shared -->|2| components_shell
    components_shared -->|10| components_ui
    components_shared -->|5| dto
    components_shared -->|8| utils
    components_shell -->|2| components_onboarding
    components_shell -->|1| components_shared
    components_shell -->|6| components_ui
    components_shell -->|3| dto
    components_shell -->|10| utils
    components_ui -->|20| utils
    controllers -->|31| dto
    controllers -->|21| lib
    controllers -->|1| lib_auth
    controllers -->|45| services
    controllers -->|5| services_engines
    controllers -->|7| types
    controllers -->|2| utils
    dto -->|19| lib
    dto -->|15| types
    lib_api -->|1| dto
    lib_api -->|1| lib
    lib_auth -->|1| lib_supabase
    lib_auth -->|1| utils
    lib_security -->|1| lib_supabase
    lib_supabase -->|2| lib
    lib_supabase -->|1| lib_auth
    lib_supabase -->|3| types
    proxy_ts -->|1| lib_supabase
    services -->|20| dto
    services -->|20| lib
    services -->|5| lib_auth
    services -->|6| lib_security
    services -->|3| lib_supabase
    services -->|8| services_engines
    services -->|14| types
    services -->|11| utils
    services_engines -->|3| types
    services_engines -->|3| utils
```

## Module Dependency Summary

| Module | Files | Internal Imports | Depends On | Depended By |
| --- | ---: | ---: | --- | --- |
| `src/app` | 6 | 5 | `src/components/ui`, `src/lib/auth` | - |
| `src/app/(app)` | 2 | 4 | `src/components/shell`, `src/components/ui`, `src/controllers`, `src/dto` | - |
| `src/app/(app)/dashboard` | 11 | 74 | `src/components/shared`, `src/components/shell`, `src/components/ui`, `src/controllers`, `src/dto`, `src/lib`, `src/utils` | - |
| `src/app/(app)/expenses` | 10 | 60 | `src/components/shared`, `src/components/shell`, `src/components/ui`, `src/controllers`, `src/dto`, `src/lib`, `src/utils` | - |
| `src/app/(app)/settings` | 11 | 59 | `src/components/shell`, `src/components/ui`, `src/controllers`, `src/dto`, `src/lib`, `src/utils` | - |
| `src/app/(app)/split-groups` | 17 | 121 | `src/components/onboarding`, `src/components/shared`, `src/components/shell`, `src/components/ui`, `src/controllers`, `src/dto`, `src/lib`, `src/utils` | - |
| `src/app/api` | 1 | 23 | `src/controllers`, `src/dto`, `src/lib`, `src/lib/security`, `src/services` | - |
| `src/app/auth/callback` | 1 | 1 | `src/controllers` | - |
| `src/app/auth/signout` | 1 | 1 | `src/controllers` | - |
| `src/app/join` | 2 | 7 | `src/components/ui`, `src/controllers`, `src/dto`, `src/lib` | - |
| `src/app/login` | 2 | 5 | `src/components/ui`, `src/lib/auth`, `src/utils` | - |
| `src/components/onboarding` | 5 | 13 | `src/components/ui`, `src/utils` | `src/app/(app)/split-groups`, `src/components/shared`, `src/components/shell` |
| `src/components/shared` | 5 | 36 | `src/components/onboarding`, `src/components/shell`, `src/components/ui`, `src/dto`, `src/utils` | `src/app/(app)/dashboard`, `src/app/(app)/expenses`, `src/app/(app)/split-groups`, `src/components/shell` |
| `src/components/shell` | 9 | 48 | `src/components/onboarding`, `src/components/shared`, `src/components/ui`, `src/dto`, `src/utils` | `src/app/(app)`, `src/app/(app)/dashboard`, `src/app/(app)/expenses`, `src/app/(app)/settings`, `src/app/(app)/split-groups`, `src/components/shared` |
| `src/components/ui` | 23 | 63 | `src/utils` | `src/app`, `src/app/(app)`, `src/app/(app)/dashboard`, `src/app/(app)/expenses`, `src/app/(app)/settings`, `src/app/(app)/split-groups`, `src/app/join`, `src/app/login`, `src/components/onboarding`, `src/components/shared`, `src/components/shell` |
| `src/controllers` | 21 | 115 | `src/dto`, `src/lib`, `src/lib/auth`, `src/services`, `src/services/engines`, `src/types`, `src/utils` | `src/app/(app)`, `src/app/(app)/dashboard`, `src/app/(app)/expenses`, `src/app/(app)/settings`, `src/app/(app)/split-groups`, `src/app/api`, `src/app/auth/callback`, `src/app/auth/signout`, `src/app/join` |
| `src/dto` | 23 | 84 | `src/lib`, `src/types` | `src/app/(app)`, `src/app/(app)/dashboard`, `src/app/(app)/expenses`, `src/app/(app)/settings`, `src/app/(app)/split-groups`, `src/app/api`, `src/app/join`, `src/components/shared`, `src/components/shell`, `src/controllers`, `src/lib/api`, `src/services` |
| `src/lib` | 3 | 2 | - | `src/app/(app)/dashboard`, `src/app/(app)/expenses`, `src/app/(app)/settings`, `src/app/(app)/split-groups`, `src/app/api`, `src/app/join`, `src/controllers`, `src/dto`, `src/lib/api`, `src/lib/supabase`, `src/services` |
| `src/lib/api` | 1 | 2 | `src/dto`, `src/lib` | - |
| `src/lib/auth` | 2 | 3 | `src/lib/supabase`, `src/utils` | `src/app`, `src/app/login`, `src/controllers`, `src/lib/supabase`, `src/services` |
| `src/lib/security` | 2 | 1 | `src/lib/supabase` | `src/app/api`, `src/services` |
| `src/lib/supabase` | 4 | 7 | `src/lib`, `src/lib/auth`, `src/types` | `src/lib/auth`, `src/lib/security`, `src/proxy.ts`, `src/services` |
| `src/proxy.ts` | 1 | 1 | `src/lib/supabase` | - |
| `src/services` | 21 | 107 | `src/dto`, `src/lib`, `src/lib/auth`, `src/lib/security`, `src/lib/supabase`, `src/services/engines`, `src/types`, `src/utils` | `src/app/api`, `src/controllers` |
| `src/services/engines` | 3 | 7 | `src/types`, `src/utils` | `src/controllers`, `src/services` |
| `src/types` | 14 | 24 | - | `src/controllers`, `src/dto`, `src/lib/supabase`, `src/services`, `src/services/engines` |
| `src/utils` | 8 | 2 | - | `src/app/(app)/dashboard`, `src/app/(app)/expenses`, `src/app/(app)/settings`, `src/app/(app)/split-groups`, `src/app/login`, `src/components/onboarding`, `src/components/shared`, `src/components/shell`, `src/components/ui`, `src/controllers`, `src/lib/auth`, `src/services`, `src/services/engines` |

## Cross-Module Edges

| From | To | Import Count |
| --- | --- | ---: |
| `src/app` | `src/components/ui` | 2 |
| `src/app` | `src/lib/auth` | 2 |
| `src/app/(app)` | `src/components/shell` | 1 |
| `src/app/(app)` | `src/components/ui` | 1 |
| `src/app/(app)` | `src/controllers` | 1 |
| `src/app/(app)` | `src/dto` | 1 |
| `src/app/(app)/dashboard` | `src/components/shared` | 2 |
| `src/app/(app)/dashboard` | `src/components/shell` | 4 |
| `src/app/(app)/dashboard` | `src/components/ui` | 15 |
| `src/app/(app)/dashboard` | `src/controllers` | 1 |
| `src/app/(app)/dashboard` | `src/dto` | 19 |
| `src/app/(app)/dashboard` | `src/lib` | 1 |
| `src/app/(app)/dashboard` | `src/utils` | 17 |
| `src/app/(app)/expenses` | `src/components/shared` | 3 |
| `src/app/(app)/expenses` | `src/components/shell` | 4 |
| `src/app/(app)/expenses` | `src/components/ui` | 12 |
| `src/app/(app)/expenses` | `src/controllers` | 1 |
| `src/app/(app)/expenses` | `src/dto` | 13 |
| `src/app/(app)/expenses` | `src/lib` | 1 |
| `src/app/(app)/expenses` | `src/utils` | 11 |
| `src/app/(app)/settings` | `src/components/shell` | 1 |
| `src/app/(app)/settings` | `src/components/ui` | 14 |
| `src/app/(app)/settings` | `src/controllers` | 2 |
| `src/app/(app)/settings` | `src/dto` | 11 |
| `src/app/(app)/settings` | `src/lib` | 1 |
| `src/app/(app)/settings` | `src/utils` | 5 |
| `src/app/(app)/split-groups` | `src/components/onboarding` | 1 |
| `src/app/(app)/split-groups` | `src/components/shared` | 3 |
| `src/app/(app)/split-groups` | `src/components/shell` | 8 |
| `src/app/(app)/split-groups` | `src/components/ui` | 21 |
| `src/app/(app)/split-groups` | `src/controllers` | 1 |
| `src/app/(app)/split-groups` | `src/dto` | 30 |
| `src/app/(app)/split-groups` | `src/lib` | 1 |
| `src/app/(app)/split-groups` | `src/utils` | 17 |
| `src/app/api` | `src/controllers` | 19 |
| `src/app/api` | `src/dto` | 1 |
| `src/app/api` | `src/lib` | 1 |
| `src/app/api` | `src/lib/security` | 1 |
| `src/app/api` | `src/services` | 1 |
| `src/app/auth/callback` | `src/controllers` | 1 |
| `src/app/auth/signout` | `src/controllers` | 1 |
| `src/app/join` | `src/components/ui` | 2 |
| `src/app/join` | `src/controllers` | 1 |
| `src/app/join` | `src/dto` | 2 |
| `src/app/join` | `src/lib` | 1 |
| `src/app/login` | `src/components/ui` | 1 |
| `src/app/login` | `src/lib/auth` | 2 |
| `src/app/login` | `src/utils` | 1 |
| `src/components/onboarding` | `src/components/ui` | 2 |
| `src/components/onboarding` | `src/utils` | 2 |
| `src/components/shared` | `src/components/onboarding` | 2 |
| `src/components/shared` | `src/components/shell` | 2 |
| `src/components/shared` | `src/components/ui` | 10 |
| `src/components/shared` | `src/dto` | 5 |
| `src/components/shared` | `src/utils` | 8 |
| `src/components/shell` | `src/components/onboarding` | 2 |
| `src/components/shell` | `src/components/shared` | 1 |
| `src/components/shell` | `src/components/ui` | 6 |
| `src/components/shell` | `src/dto` | 3 |
| `src/components/shell` | `src/utils` | 10 |
| `src/components/ui` | `src/utils` | 20 |
| `src/controllers` | `src/dto` | 31 |
| `src/controllers` | `src/lib` | 21 |
| `src/controllers` | `src/lib/auth` | 1 |
| `src/controllers` | `src/services` | 45 |
| `src/controllers` | `src/services/engines` | 5 |
| `src/controllers` | `src/types` | 7 |
| `src/controllers` | `src/utils` | 2 |
| `src/dto` | `src/lib` | 19 |
| `src/dto` | `src/types` | 15 |
| `src/lib/api` | `src/dto` | 1 |
| `src/lib/api` | `src/lib` | 1 |
| `src/lib/auth` | `src/lib/supabase` | 1 |
| `src/lib/auth` | `src/utils` | 1 |
| `src/lib/security` | `src/lib/supabase` | 1 |
| `src/lib/supabase` | `src/lib` | 2 |
| `src/lib/supabase` | `src/lib/auth` | 1 |
| `src/lib/supabase` | `src/types` | 3 |
| `src/proxy.ts` | `src/lib/supabase` | 1 |
| `src/services` | `src/dto` | 20 |
| `src/services` | `src/lib` | 20 |
| `src/services` | `src/lib/auth` | 5 |
| `src/services` | `src/lib/security` | 6 |
| `src/services` | `src/lib/supabase` | 3 |
| `src/services` | `src/services/engines` | 8 |
| `src/services` | `src/types` | 14 |
| `src/services` | `src/utils` | 11 |
| `src/services/engines` | `src/types` | 3 |
| `src/services/engines` | `src/utils` | 3 |

## Dependency Cruiser Diagnostics

- **Cruised Modules:** 211
- **Errors:** 0
- **Warnings:** 0
