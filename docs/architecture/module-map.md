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
        lib_errors["src/lib/errors"]
        lib_security["src/lib/security"]
        lib_supabase["src/lib/supabase"]
        services["src/services"]
    end
    subgraph Shared___Entry["Shared & Entry"]
        dto["src/dto"]
        hooks["src/hooks"]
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
    app__app_ -->|1| lib_errors
    app__app__dashboard -->|3| components_shared
    app__app__dashboard -->|6| components_shell
    app__app__dashboard -->|18| components_ui
    app__app__dashboard -->|11| controllers
    app__app__dashboard -->|50| dto
    app__app__dashboard -->|1| lib_errors
    app__app__dashboard -->|1| types
    app__app__dashboard -->|25| utils
    app__app__expenses -->|5| components_shared
    app__app__expenses -->|3| components_shell
    app__app__expenses -->|23| components_ui
    app__app__expenses -->|10| controllers
    app__app__expenses -->|44| dto
    app__app__expenses -->|4| hooks
    app__app__expenses -->|1| lib_errors
    app__app__expenses -->|22| utils
    app__app__settings -->|1| components_shell
    app__app__settings -->|14| components_ui
    app__app__settings -->|5| controllers
    app__app__settings -->|26| dto
    app__app__settings -->|1| hooks
    app__app__settings -->|1| lib
    app__app__settings -->|1| lib_errors
    app__app__settings -->|1| types
    app__app__settings -->|4| utils
    app__app__split_groups -->|1| components_onboarding
    app__app__split_groups -->|3| components_shared
    app__app__split_groups -->|9| components_shell
    app__app__split_groups -->|38| components_ui
    app__app__split_groups -->|8| controllers
    app__app__split_groups -->|29| dto
    app__app__split_groups -->|8| hooks
    app__app__split_groups -->|1| lib
    app__app__split_groups -->|1| lib_errors
    app__app__split_groups -->|1| types
    app__app__split_groups -->|21| utils
    app_api -->|26| controllers
    app_api -->|1| dto
    app_api -->|1| lib
    app_api -->|1| lib_errors
    app_api -->|1| lib_security
    app_api -->|1| services
    app_auth_callback -->|1| controllers
    app_auth_signout -->|1| controllers
    app_join -->|5| components_ui
    app_join -->|1| controllers
    app_join -->|3| dto
    app_join -->|1| lib
    app_login -->|1| components_ui
    app_login -->|2| lib_auth
    app_login -->|1| utils
    components_onboarding -->|2| components_ui
    components_onboarding -->|2| utils
    components_shared -->|2| components_onboarding
    components_shared -->|12| components_shell
    components_shared -->|21| components_ui
    components_shared -->|26| dto
    components_shared -->|23| utils
    components_shell -->|3| components_onboarding
    components_shell -->|1| components_shared
    components_shell -->|14| components_ui
    components_shell -->|7| dto
    components_shell -->|19| utils
    components_ui -->|20| utils
    controllers -->|42| dto
    controllers -->|54| lib
    controllers -->|100| services
    controllers -->|20| types
    controllers -->|2| utils
    dto -->|28| lib
    dto -->|25| types
    hooks -->|6| app__app__expenses
    hooks -->|2| app__app__settings
    hooks -->|15| app__app__split_groups
    hooks -->|10| components_shell
    hooks -->|4| components_ui
    hooks -->|43| dto
    hooks -->|7| utils
    lib -->|1| dto
    lib_api -->|1| dto
    lib_api -->|1| lib
    lib_auth -->|1| lib_supabase
    lib_auth -->|1| utils
    lib_errors -->|2| lib
    lib_security -->|1| lib_supabase
    lib_supabase -->|3| lib
    lib_supabase -->|1| lib_auth
    lib_supabase -->|3| types
    proxy_ts -->|1| lib_supabase
    services -->|23| dto
    services -->|17| lib
    services -->|3| lib_auth
    services -->|2| lib_supabase
    services -->|27| types
    services -->|3| utils
```

## Module Dependency Summary

| Module | Files | Internal Imports | Depends On | Depended By |
| --- | ---: | ---: | --- | --- |
| `src/app` | 6 | 5 | `src/components/ui`, `src/lib/auth` | - |
| `src/app/(app)` | 2 | 5 | `src/components/shell`, `src/components/ui`, `src/controllers`, `src/dto`, `src/lib/errors` | - |
| `src/app/(app)/dashboard` | 21 | 151 | `src/components/shared`, `src/components/shell`, `src/components/ui`, `src/controllers`, `src/dto`, `src/lib/errors`, `src/types`, `src/utils` | - |
| `src/app/(app)/expenses` | 26 | 158 | `src/components/shared`, `src/components/shell`, `src/components/ui`, `src/controllers`, `src/dto`, `src/hooks`, `src/lib/errors`, `src/utils` | `src/hooks` |
| `src/app/(app)/settings` | 15 | 92 | `src/components/shell`, `src/components/ui`, `src/controllers`, `src/dto`, `src/hooks`, `src/lib`, `src/lib/errors`, `src/types`, `src/utils` | `src/hooks` |
| `src/app/(app)/split-groups` | 31 | 203 | `src/components/onboarding`, `src/components/shared`, `src/components/shell`, `src/components/ui`, `src/controllers`, `src/dto`, `src/hooks`, `src/lib`, `src/lib/errors`, `src/types`, `src/utils` | `src/hooks` |
| `src/app/api` | 1 | 31 | `src/controllers`, `src/dto`, `src/lib`, `src/lib/errors`, `src/lib/security`, `src/services` | - |
| `src/app/auth/callback` | 1 | 1 | `src/controllers` | - |
| `src/app/auth/signout` | 1 | 1 | `src/controllers` | - |
| `src/app/join` | 7 | 18 | `src/components/ui`, `src/controllers`, `src/dto`, `src/lib` | - |
| `src/app/login` | 2 | 5 | `src/components/ui`, `src/lib/auth`, `src/utils` | - |
| `src/components/onboarding` | 5 | 13 | `src/components/ui`, `src/utils` | `src/app/(app)/split-groups`, `src/components/shared`, `src/components/shell` |
| `src/components/shared` | 25 | 127 | `src/components/onboarding`, `src/components/shell`, `src/components/ui`, `src/dto`, `src/utils` | `src/app/(app)/dashboard`, `src/app/(app)/expenses`, `src/app/(app)/split-groups`, `src/components/shell` |
| `src/components/shell` | 20 | 93 | `src/components/onboarding`, `src/components/shared`, `src/components/ui`, `src/dto`, `src/utils` | `src/app/(app)`, `src/app/(app)/dashboard`, `src/app/(app)/expenses`, `src/app/(app)/settings`, `src/app/(app)/split-groups`, `src/components/shared`, `src/hooks` |
| `src/components/ui` | 23 | 63 | `src/utils` | `src/app`, `src/app/(app)`, `src/app/(app)/dashboard`, `src/app/(app)/expenses`, `src/app/(app)/settings`, `src/app/(app)/split-groups`, `src/app/join`, `src/app/login`, `src/components/onboarding`, `src/components/shared`, `src/components/shell`, `src/hooks` |
| `src/controllers` | 27 | 219 | `src/dto`, `src/lib`, `src/services`, `src/types`, `src/utils` | `src/app/(app)`, `src/app/(app)/dashboard`, `src/app/(app)/expenses`, `src/app/(app)/settings`, `src/app/(app)/split-groups`, `src/app/api`, `src/app/auth/callback`, `src/app/auth/signout`, `src/app/join` |
| `src/dto` | 32 | 125 | `src/lib`, `src/types` | `src/app/(app)`, `src/app/(app)/dashboard`, `src/app/(app)/expenses`, `src/app/(app)/settings`, `src/app/(app)/split-groups`, `src/app/api`, `src/app/join`, `src/components/shared`, `src/components/shell`, `src/controllers`, `src/hooks`, `src/lib`, `src/lib/api`, `src/services` |
| `src/hooks` | 17 | 91 | `src/app/(app)/expenses`, `src/app/(app)/settings`, `src/app/(app)/split-groups`, `src/components/shell`, `src/components/ui`, `src/dto`, `src/utils` | `src/app/(app)/expenses`, `src/app/(app)/settings`, `src/app/(app)/split-groups` |
| `src/lib` | 4 | 3 | `src/dto` | `src/app/(app)/settings`, `src/app/(app)/split-groups`, `src/app/api`, `src/app/join`, `src/controllers`, `src/dto`, `src/lib/api`, `src/lib/errors`, `src/lib/supabase`, `src/services` |
| `src/lib/api` | 1 | 2 | `src/dto`, `src/lib` | - |
| `src/lib/auth` | 2 | 3 | `src/lib/supabase`, `src/utils` | `src/app`, `src/app/login`, `src/lib/supabase`, `src/services` |
| `src/lib/errors` | 2 | 2 | `src/lib` | `src/app/(app)`, `src/app/(app)/dashboard`, `src/app/(app)/expenses`, `src/app/(app)/settings`, `src/app/(app)/split-groups`, `src/app/api` |
| `src/lib/security` | 2 | 1 | `src/lib/supabase` | `src/app/api` |
| `src/lib/supabase` | 5 | 10 | `src/lib`, `src/lib/auth`, `src/types` | `src/lib/auth`, `src/lib/security`, `src/proxy.ts`, `src/services` |
| `src/proxy.ts` | 1 | 1 | `src/lib/supabase` | - |
| `src/services` | 31 | 100 | `src/dto`, `src/lib`, `src/lib/auth`, `src/lib/supabase`, `src/types`, `src/utils` | `src/app/api`, `src/controllers` |
| `src/types` | 27 | 55 | - | `src/app/(app)/dashboard`, `src/app/(app)/settings`, `src/app/(app)/split-groups`, `src/controllers`, `src/dto`, `src/lib/supabase`, `src/services` |
| `src/utils` | 8 | 2 | - | `src/app/(app)/dashboard`, `src/app/(app)/expenses`, `src/app/(app)/settings`, `src/app/(app)/split-groups`, `src/app/login`, `src/components/onboarding`, `src/components/shared`, `src/components/shell`, `src/components/ui`, `src/controllers`, `src/hooks`, `src/lib/auth`, `src/services` |

## Cross-Module Edges

| From | To | Import Count |
| --- | --- | ---: |
| `src/app` | `src/components/ui` | 2 |
| `src/app` | `src/lib/auth` | 2 |
| `src/app/(app)` | `src/components/shell` | 1 |
| `src/app/(app)` | `src/components/ui` | 1 |
| `src/app/(app)` | `src/controllers` | 1 |
| `src/app/(app)` | `src/dto` | 1 |
| `src/app/(app)` | `src/lib/errors` | 1 |
| `src/app/(app)/dashboard` | `src/components/shared` | 3 |
| `src/app/(app)/dashboard` | `src/components/shell` | 6 |
| `src/app/(app)/dashboard` | `src/components/ui` | 18 |
| `src/app/(app)/dashboard` | `src/controllers` | 11 |
| `src/app/(app)/dashboard` | `src/dto` | 50 |
| `src/app/(app)/dashboard` | `src/lib/errors` | 1 |
| `src/app/(app)/dashboard` | `src/types` | 1 |
| `src/app/(app)/dashboard` | `src/utils` | 25 |
| `src/app/(app)/expenses` | `src/components/shared` | 5 |
| `src/app/(app)/expenses` | `src/components/shell` | 3 |
| `src/app/(app)/expenses` | `src/components/ui` | 23 |
| `src/app/(app)/expenses` | `src/controllers` | 10 |
| `src/app/(app)/expenses` | `src/dto` | 44 |
| `src/app/(app)/expenses` | `src/hooks` | 4 |
| `src/app/(app)/expenses` | `src/lib/errors` | 1 |
| `src/app/(app)/expenses` | `src/utils` | 22 |
| `src/app/(app)/settings` | `src/components/shell` | 1 |
| `src/app/(app)/settings` | `src/components/ui` | 14 |
| `src/app/(app)/settings` | `src/controllers` | 5 |
| `src/app/(app)/settings` | `src/dto` | 26 |
| `src/app/(app)/settings` | `src/hooks` | 1 |
| `src/app/(app)/settings` | `src/lib` | 1 |
| `src/app/(app)/settings` | `src/lib/errors` | 1 |
| `src/app/(app)/settings` | `src/types` | 1 |
| `src/app/(app)/settings` | `src/utils` | 4 |
| `src/app/(app)/split-groups` | `src/components/onboarding` | 1 |
| `src/app/(app)/split-groups` | `src/components/shared` | 3 |
| `src/app/(app)/split-groups` | `src/components/shell` | 9 |
| `src/app/(app)/split-groups` | `src/components/ui` | 38 |
| `src/app/(app)/split-groups` | `src/controllers` | 8 |
| `src/app/(app)/split-groups` | `src/dto` | 29 |
| `src/app/(app)/split-groups` | `src/hooks` | 8 |
| `src/app/(app)/split-groups` | `src/lib` | 1 |
| `src/app/(app)/split-groups` | `src/lib/errors` | 1 |
| `src/app/(app)/split-groups` | `src/types` | 1 |
| `src/app/(app)/split-groups` | `src/utils` | 21 |
| `src/app/api` | `src/controllers` | 26 |
| `src/app/api` | `src/dto` | 1 |
| `src/app/api` | `src/lib` | 1 |
| `src/app/api` | `src/lib/errors` | 1 |
| `src/app/api` | `src/lib/security` | 1 |
| `src/app/api` | `src/services` | 1 |
| `src/app/auth/callback` | `src/controllers` | 1 |
| `src/app/auth/signout` | `src/controllers` | 1 |
| `src/app/join` | `src/components/ui` | 5 |
| `src/app/join` | `src/controllers` | 1 |
| `src/app/join` | `src/dto` | 3 |
| `src/app/join` | `src/lib` | 1 |
| `src/app/login` | `src/components/ui` | 1 |
| `src/app/login` | `src/lib/auth` | 2 |
| `src/app/login` | `src/utils` | 1 |
| `src/components/onboarding` | `src/components/ui` | 2 |
| `src/components/onboarding` | `src/utils` | 2 |
| `src/components/shared` | `src/components/onboarding` | 2 |
| `src/components/shared` | `src/components/shell` | 12 |
| `src/components/shared` | `src/components/ui` | 21 |
| `src/components/shared` | `src/dto` | 26 |
| `src/components/shared` | `src/utils` | 23 |
| `src/components/shell` | `src/components/onboarding` | 3 |
| `src/components/shell` | `src/components/shared` | 1 |
| `src/components/shell` | `src/components/ui` | 14 |
| `src/components/shell` | `src/dto` | 7 |
| `src/components/shell` | `src/utils` | 19 |
| `src/components/ui` | `src/utils` | 20 |
| `src/controllers` | `src/dto` | 42 |
| `src/controllers` | `src/lib` | 54 |
| `src/controllers` | `src/services` | 100 |
| `src/controllers` | `src/types` | 20 |
| `src/controllers` | `src/utils` | 2 |
| `src/dto` | `src/lib` | 28 |
| `src/dto` | `src/types` | 25 |
| `src/hooks` | `src/app/(app)/expenses` | 6 |
| `src/hooks` | `src/app/(app)/settings` | 2 |
| `src/hooks` | `src/app/(app)/split-groups` | 15 |
| `src/hooks` | `src/components/shell` | 10 |
| `src/hooks` | `src/components/ui` | 4 |
| `src/hooks` | `src/dto` | 43 |
| `src/hooks` | `src/utils` | 7 |
| `src/lib` | `src/dto` | 1 |
| `src/lib/api` | `src/dto` | 1 |
| `src/lib/api` | `src/lib` | 1 |
| `src/lib/auth` | `src/lib/supabase` | 1 |
| `src/lib/auth` | `src/utils` | 1 |
| `src/lib/errors` | `src/lib` | 2 |
| `src/lib/security` | `src/lib/supabase` | 1 |
| `src/lib/supabase` | `src/lib` | 3 |
| `src/lib/supabase` | `src/lib/auth` | 1 |
| `src/lib/supabase` | `src/types` | 3 |
| `src/proxy.ts` | `src/lib/supabase` | 1 |
| `src/services` | `src/dto` | 23 |
| `src/services` | `src/lib` | 17 |
| `src/services` | `src/lib/auth` | 3 |
| `src/services` | `src/lib/supabase` | 2 |
| `src/services` | `src/types` | 27 |
| `src/services` | `src/utils` | 3 |

## Dependency Cruiser Diagnostics

- **Cruised Modules:** 347
- **Errors:** 0
- **Warnings:** 0
