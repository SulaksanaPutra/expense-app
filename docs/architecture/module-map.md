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
        lib_ai_helper["src/lib/ai-helper"]
        lib_auth["src/lib/auth"]
        lib_errors["src/lib/errors"]
        lib_reports["src/lib/reports"]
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
    app__app__dashboard -->|4| components_shell
    app__app__dashboard -->|41| components_ui
    app__app__dashboard -->|11| controllers
    app__app__dashboard -->|72| dto
    app__app__dashboard -->|1| lib
    app__app__dashboard -->|1| lib_errors
    app__app__dashboard -->|1| types
    app__app__dashboard -->|30| utils
    app__app__expenses -->|4| components_shared
    app__app__expenses -->|4| components_shell
    app__app__expenses -->|44| components_ui
    app__app__expenses -->|10| controllers
    app__app__expenses -->|94| dto
    app__app__expenses -->|1| lib
    app__app__expenses -->|1| lib_errors
    app__app__expenses -->|30| utils
    app__app__reports -->|3| components_shell
    app__app__reports -->|51| components_ui
    app__app__reports -->|3| controllers
    app__app__reports -->|37| dto
    app__app__reports -->|1| lib
    app__app__reports -->|2| lib_errors
    app__app__reports -->|1| lib_reports
    app__app__reports -->|1| types
    app__app__reports -->|19| utils
    app__app__settings -->|1| components_shared
    app__app__settings -->|4| components_shell
    app__app__settings -->|51| components_ui
    app__app__settings -->|5| controllers
    app__app__settings -->|27| dto
    app__app__settings -->|1| lib
    app__app__settings -->|1| lib_errors
    app__app__settings -->|1| types
    app__app__settings -->|10| utils
    app__app__split_groups -->|5| components_shared
    app__app__split_groups -->|4| components_shell
    app__app__split_groups -->|96| components_ui
    app__app__split_groups -->|8| controllers
    app__app__split_groups -->|83| dto
    app__app__split_groups -->|1| lib
    app__app__split_groups -->|1| lib_errors
    app__app__split_groups -->|1| types
    app__app__split_groups -->|32| utils
    app_api -->|32| controllers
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
    components_shared -->|28| utils
    components_shell -->|7| components_shared
    components_shell -->|39| components_ui
    components_shell -->|17| dto
    components_shell -->|21| utils
    components_ui -->|26| utils
    controllers -->|48| dto
    controllers -->|69| lib
    controllers -->|1| lib_ai_helper
    controllers -->|17| lib_auth
    controllers -->|7| lib_reports
    controllers -->|2| lib_security
    controllers -->|132| services
    controllers -->|28| types
    controllers -->|4| utils
    dto -->|30| lib
    dto -->|29| types
    lib -->|3| dto
    lib -->|2| types
    lib_ai_helper -->|1| dto
    lib_ai_helper -->|1| types
    lib_auth -->|1| lib
    lib_auth -->|1| lib_supabase
    lib_auth -->|1| utils
    lib_errors -->|2| lib
    lib_reports -->|3| dto
    lib_reports -->|4| lib
    lib_reports -->|4| types
    lib_security -->|1| lib
    lib_security -->|1| lib_supabase
    lib_security -->|1| types
    lib_supabase -->|3| lib
    lib_supabase -->|1| lib_auth
    lib_supabase -->|4| types
    proxy_ts -->|1| lib_supabase
    services -->|25| dto
    services -->|19| lib
    services -->|1| lib_ai_helper
    services -->|3| lib_auth
    services -->|1| lib_reports
    services -->|2| lib_supabase
    services -->|30| types
    services -->|2| utils
    utils -->|2| dto
```

## Module Dependency Summary

| Module                       | Files | Internal Imports | Depends On                                                                                                                                                | Depended By                                                                                                                                                                                                                                                                                                                              |
| ---------------------------- | ----: | ---------------: | --------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/app`                    |     6 |                7 | `src/components/ui`, `src/lib/auth`                                                                                                                       | -                                                                                                                                                                                                                                                                                                                                        |
| `src/app/(app)`              |     2 |                7 | `src/components/shell`, `src/components/ui`, `src/controllers`, `src/dto`, `src/lib/errors`                                                               | -                                                                                                                                                                                                                                                                                                                                        |
| `src/app/(app)/dashboard`    |    21 |              195 | `src/components/shared`, `src/components/shell`, `src/components/ui`, `src/controllers`, `src/dto`, `src/lib`, `src/lib/errors`, `src/types`, `src/utils` | -                                                                                                                                                                                                                                                                                                                                        |
| `src/app/(app)/expenses`     |    30 |              237 | `src/components/shared`, `src/components/shell`, `src/components/ui`, `src/controllers`, `src/dto`, `src/lib`, `src/lib/errors`, `src/utils`              | -                                                                                                                                                                                                                                                                                                                                        |
| `src/app/(app)/reports`      |    23 |              156 | `src/components/shell`, `src/components/ui`, `src/controllers`, `src/dto`, `src/lib`, `src/lib/errors`, `src/lib/reports`, `src/types`, `src/utils`       | -                                                                                                                                                                                                                                                                                                                                        |
| `src/app/(app)/settings`     |    15 |              124 | `src/components/shared`, `src/components/shell`, `src/components/ui`, `src/controllers`, `src/dto`, `src/lib`, `src/lib/errors`, `src/types`, `src/utils` | -                                                                                                                                                                                                                                                                                                                                        |
| `src/app/(app)/split-groups` |    39 |              321 | `src/components/shared`, `src/components/shell`, `src/components/ui`, `src/controllers`, `src/dto`, `src/lib`, `src/lib/errors`, `src/types`, `src/utils` | -                                                                                                                                                                                                                                                                                                                                        |
| `src/app/api`                |     1 |               37 | `src/controllers`, `src/dto`, `src/lib`, `src/lib/errors`, `src/lib/security`, `src/services`                                                             | -                                                                                                                                                                                                                                                                                                                                        |
| `src/app/auth/callback`      |     1 |                1 | `src/controllers`                                                                                                                                         | -                                                                                                                                                                                                                                                                                                                                        |
| `src/app/auth/signout`       |     1 |                1 | `src/controllers`                                                                                                                                         | -                                                                                                                                                                                                                                                                                                                                        |
| `src/app/join`               |     7 |               29 | `src/components/shared`, `src/components/ui`, `src/controllers`, `src/dto`, `src/lib`, `src/utils`                                                        | -                                                                                                                                                                                                                                                                                                                                        |
| `src/app/login`              |     2 |               11 | `src/components/shared`, `src/components/ui`, `src/lib/auth`, `src/utils`                                                                                 | -                                                                                                                                                                                                                                                                                                                                        |
| `src/components/shared`      |    29 |              164 | `src/components/ui`, `src/dto`, `src/utils`                                                                                                               | `src/app/(app)/dashboard`, `src/app/(app)/expenses`, `src/app/(app)/settings`, `src/app/(app)/split-groups`, `src/app/join`, `src/app/login`, `src/components/shell`                                                                                                                                                                     |
| `src/components/shell`       |    22 |              120 | `src/components/shared`, `src/components/ui`, `src/dto`, `src/utils`                                                                                      | `src/app/(app)`, `src/app/(app)/dashboard`, `src/app/(app)/expenses`, `src/app/(app)/reports`, `src/app/(app)/settings`, `src/app/(app)/split-groups`                                                                                                                                                                                    |
| `src/components/ui`          |    24 |               38 | `src/utils`                                                                                                                                               | `src/app`, `src/app/(app)`, `src/app/(app)/dashboard`, `src/app/(app)/expenses`, `src/app/(app)/reports`, `src/app/(app)/settings`, `src/app/(app)/split-groups`, `src/app/join`, `src/app/login`, `src/components/shared`, `src/components/shell`                                                                                       |
| `src/controllers`            |    32 |              308 | `src/dto`, `src/lib`, `src/lib/ai-helper`, `src/lib/auth`, `src/lib/reports`, `src/lib/security`, `src/services`, `src/types`, `src/utils`                | `src/app/(app)`, `src/app/(app)/dashboard`, `src/app/(app)/expenses`, `src/app/(app)/reports`, `src/app/(app)/settings`, `src/app/(app)/split-groups`, `src/app/api`, `src/app/auth/callback`, `src/app/auth/signout`, `src/app/join`                                                                                                    |
| `src/dto`                    |    36 |              104 | `src/lib`, `src/types`                                                                                                                                    | `src/app/(app)`, `src/app/(app)/dashboard`, `src/app/(app)/expenses`, `src/app/(app)/reports`, `src/app/(app)/settings`, `src/app/(app)/split-groups`, `src/app/api`, `src/app/join`, `src/components/shared`, `src/components/shell`, `src/controllers`, `src/lib`, `src/lib/ai-helper`, `src/lib/reports`, `src/services`, `src/utils` |
| `src/lib`                    |     8 |               11 | `src/dto`, `src/types`                                                                                                                                    | `src/app/(app)/dashboard`, `src/app/(app)/expenses`, `src/app/(app)/reports`, `src/app/(app)/settings`, `src/app/(app)/split-groups`, `src/app/api`, `src/app/join`, `src/controllers`, `src/dto`, `src/lib/auth`, `src/lib/errors`, `src/lib/reports`, `src/lib/security`, `src/lib/supabase`, `src/services`                           |
| `src/lib/ai-helper`          |     1 |                2 | `src/dto`, `src/types`                                                                                                                                    | `src/controllers`, `src/services`                                                                                                                                                                                                                                                                                                        |
| `src/lib/auth`               |     2 |                3 | `src/lib`, `src/lib/supabase`, `src/utils`                                                                                                                | `src/app`, `src/app/login`, `src/controllers`, `src/lib/supabase`, `src/services`                                                                                                                                                                                                                                                        |
| `src/lib/errors`             |     2 |                2 | `src/lib`                                                                                                                                                 | `src/app/(app)`, `src/app/(app)/dashboard`, `src/app/(app)/expenses`, `src/app/(app)/reports`, `src/app/(app)/settings`, `src/app/(app)/split-groups`, `src/app/api`                                                                                                                                                                     |
| `src/lib/reports`            |     4 |               15 | `src/dto`, `src/lib`, `src/types`                                                                                                                         | `src/app/(app)/reports`, `src/controllers`, `src/services`                                                                                                                                                                                                                                                                               |
| `src/lib/security`           |     3 |                3 | `src/lib`, `src/lib/supabase`, `src/types`                                                                                                                | `src/app/api`, `src/controllers`                                                                                                                                                                                                                                                                                                         |
| `src/lib/supabase`           |     5 |               11 | `src/lib`, `src/lib/auth`, `src/types`                                                                                                                    | `src/lib/auth`, `src/lib/security`, `src/proxy.ts`, `src/services`                                                                                                                                                                                                                                                                       |
| `src/proxy.ts`               |     1 |                1 | `src/lib/supabase`                                                                                                                                        | -                                                                                                                                                                                                                                                                                                                                        |
| `src/services`               |    31 |              109 | `src/dto`, `src/lib`, `src/lib/ai-helper`, `src/lib/auth`, `src/lib/reports`, `src/lib/supabase`, `src/types`, `src/utils`                                | `src/app/api`, `src/controllers`                                                                                                                                                                                                                                                                                                         |
| `src/types`                  |    27 |               52 | -                                                                                                                                                         | `src/app/(app)/dashboard`, `src/app/(app)/reports`, `src/app/(app)/settings`, `src/app/(app)/split-groups`, `src/controllers`, `src/dto`, `src/lib`, `src/lib/ai-helper`, `src/lib/reports`, `src/lib/security`, `src/lib/supabase`, `src/services`                                                                                      |
| `src/utils`                  |    12 |                4 | `src/dto`                                                                                                                                                 | `src/app/(app)/dashboard`, `src/app/(app)/expenses`, `src/app/(app)/reports`, `src/app/(app)/settings`, `src/app/(app)/split-groups`, `src/app/join`, `src/app/login`, `src/components/shared`, `src/components/shell`, `src/components/ui`, `src/controllers`, `src/lib/auth`, `src/services`                                           |

## Cross-Module Edges

| From                         | To                      | Import Count |
| ---------------------------- | ----------------------- | -----------: |
| `src/app`                    | `src/components/ui`     |            4 |
| `src/app`                    | `src/lib/auth`          |            2 |
| `src/app/(app)`              | `src/components/shell`  |            1 |
| `src/app/(app)`              | `src/components/ui`     |            3 |
| `src/app/(app)`              | `src/controllers`       |            1 |
| `src/app/(app)`              | `src/dto`               |            1 |
| `src/app/(app)`              | `src/lib/errors`        |            1 |
| `src/app/(app)/dashboard`    | `src/components/shared` |            4 |
| `src/app/(app)/dashboard`    | `src/components/shell`  |            4 |
| `src/app/(app)/dashboard`    | `src/components/ui`     |           41 |
| `src/app/(app)/dashboard`    | `src/controllers`       |           11 |
| `src/app/(app)/dashboard`    | `src/dto`               |           72 |
| `src/app/(app)/dashboard`    | `src/lib`               |            1 |
| `src/app/(app)/dashboard`    | `src/lib/errors`        |            1 |
| `src/app/(app)/dashboard`    | `src/types`             |            1 |
| `src/app/(app)/dashboard`    | `src/utils`             |           30 |
| `src/app/(app)/expenses`     | `src/components/shared` |            4 |
| `src/app/(app)/expenses`     | `src/components/shell`  |            4 |
| `src/app/(app)/expenses`     | `src/components/ui`     |           44 |
| `src/app/(app)/expenses`     | `src/controllers`       |           10 |
| `src/app/(app)/expenses`     | `src/dto`               |           94 |
| `src/app/(app)/expenses`     | `src/lib`               |            1 |
| `src/app/(app)/expenses`     | `src/lib/errors`        |            1 |
| `src/app/(app)/expenses`     | `src/utils`             |           30 |
| `src/app/(app)/reports`      | `src/components/shell`  |            3 |
| `src/app/(app)/reports`      | `src/components/ui`     |           51 |
| `src/app/(app)/reports`      | `src/controllers`       |            3 |
| `src/app/(app)/reports`      | `src/dto`               |           37 |
| `src/app/(app)/reports`      | `src/lib`               |            1 |
| `src/app/(app)/reports`      | `src/lib/errors`        |            2 |
| `src/app/(app)/reports`      | `src/lib/reports`       |            1 |
| `src/app/(app)/reports`      | `src/types`             |            1 |
| `src/app/(app)/reports`      | `src/utils`             |           19 |
| `src/app/(app)/settings`     | `src/components/shared` |            1 |
| `src/app/(app)/settings`     | `src/components/shell`  |            4 |
| `src/app/(app)/settings`     | `src/components/ui`     |           51 |
| `src/app/(app)/settings`     | `src/controllers`       |            5 |
| `src/app/(app)/settings`     | `src/dto`               |           27 |
| `src/app/(app)/settings`     | `src/lib`               |            1 |
| `src/app/(app)/settings`     | `src/lib/errors`        |            1 |
| `src/app/(app)/settings`     | `src/types`             |            1 |
| `src/app/(app)/settings`     | `src/utils`             |           10 |
| `src/app/(app)/split-groups` | `src/components/shared` |            5 |
| `src/app/(app)/split-groups` | `src/components/shell`  |            4 |
| `src/app/(app)/split-groups` | `src/components/ui`     |           96 |
| `src/app/(app)/split-groups` | `src/controllers`       |            8 |
| `src/app/(app)/split-groups` | `src/dto`               |           83 |
| `src/app/(app)/split-groups` | `src/lib`               |            1 |
| `src/app/(app)/split-groups` | `src/lib/errors`        |            1 |
| `src/app/(app)/split-groups` | `src/types`             |            1 |
| `src/app/(app)/split-groups` | `src/utils`             |           32 |
| `src/app/api`                | `src/controllers`       |           32 |
| `src/app/api`                | `src/dto`               |            1 |
| `src/app/api`                | `src/lib`               |            1 |
| `src/app/api`                | `src/lib/errors`        |            1 |
| `src/app/api`                | `src/lib/security`      |            1 |
| `src/app/api`                | `src/services`          |            1 |
| `src/app/auth/callback`      | `src/controllers`       |            1 |
| `src/app/auth/signout`       | `src/controllers`       |            1 |
| `src/app/join`               | `src/components/shared` |            1 |
| `src/app/join`               | `src/components/ui`     |           12 |
| `src/app/join`               | `src/controllers`       |            1 |
| `src/app/join`               | `src/dto`               |            4 |
| `src/app/join`               | `src/lib`               |            1 |
| `src/app/join`               | `src/utils`             |            2 |
| `src/app/login`              | `src/components/shared` |            1 |
| `src/app/login`              | `src/components/ui`     |            4 |
| `src/app/login`              | `src/lib/auth`          |            2 |
| `src/app/login`              | `src/utils`             |            3 |
| `src/components/shared`      | `src/components/ui`     |           53 |
| `src/components/shared`      | `src/dto`               |           47 |
| `src/components/shared`      | `src/utils`             |           28 |
| `src/components/shell`       | `src/components/shared` |            7 |
| `src/components/shell`       | `src/components/ui`     |           39 |
| `src/components/shell`       | `src/dto`               |           17 |
| `src/components/shell`       | `src/utils`             |           21 |
| `src/components/ui`          | `src/utils`             |           26 |
| `src/controllers`            | `src/dto`               |           48 |
| `src/controllers`            | `src/lib`               |           69 |
| `src/controllers`            | `src/lib/ai-helper`     |            1 |
| `src/controllers`            | `src/lib/auth`          |           17 |
| `src/controllers`            | `src/lib/reports`       |            7 |
| `src/controllers`            | `src/lib/security`      |            2 |
| `src/controllers`            | `src/services`          |          132 |
| `src/controllers`            | `src/types`             |           28 |
| `src/controllers`            | `src/utils`             |            4 |
| `src/dto`                    | `src/lib`               |           30 |
| `src/dto`                    | `src/types`             |           29 |
| `src/lib`                    | `src/dto`               |            3 |
| `src/lib`                    | `src/types`             |            2 |
| `src/lib/ai-helper`          | `src/dto`               |            1 |
| `src/lib/ai-helper`          | `src/types`             |            1 |
| `src/lib/auth`               | `src/lib`               |            1 |
| `src/lib/auth`               | `src/lib/supabase`      |            1 |
| `src/lib/auth`               | `src/utils`             |            1 |
| `src/lib/errors`             | `src/lib`               |            2 |
| `src/lib/reports`            | `src/dto`               |            3 |
| `src/lib/reports`            | `src/lib`               |            4 |
| `src/lib/reports`            | `src/types`             |            4 |
| `src/lib/security`           | `src/lib`               |            1 |
| `src/lib/security`           | `src/lib/supabase`      |            1 |
| `src/lib/security`           | `src/types`             |            1 |
| `src/lib/supabase`           | `src/lib`               |            3 |
| `src/lib/supabase`           | `src/lib/auth`          |            1 |
| `src/lib/supabase`           | `src/types`             |            4 |
| `src/proxy.ts`               | `src/lib/supabase`      |            1 |
| `src/services`               | `src/dto`               |           25 |
| `src/services`               | `src/lib`               |           19 |
| `src/services`               | `src/lib/ai-helper`     |            1 |
| `src/services`               | `src/lib/auth`          |            3 |
| `src/services`               | `src/lib/reports`       |            1 |
| `src/services`               | `src/lib/supabase`      |            2 |
| `src/services`               | `src/types`             |           30 |
| `src/services`               | `src/utils`             |            2 |
| `src/utils`                  | `src/dto`               |            2 |

## Dependency Cruiser Diagnostics

- **Cruised Modules:** 389
- **Errors:** 0
- **Warnings:** 0
