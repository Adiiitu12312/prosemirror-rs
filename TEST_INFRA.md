# E2E Test Infra: prosemirror-rs

## Test Philosophy
- **Opaque-Box & Requirement-Driven**: Derived strictly from user specifications in `ORIGINAL_REQUEST.md` and feature scope in `PROJECT.md`, without coupling to internal module implementation details.
- **Dual-Execution Capability**:
  1. *Local Host Execution*: Fast, zero-rustc Node.js test runner (`scripts/run-e2e-tests.mjs` / `tests/e2e/runner.js`) executing against the upstream JS ProseMirror reference oracle (`oracle/server.js`, `oracle/editor_oracle.mjs`) and validating fixture schemas without local cargo/rustc compilation.
  2. *Remote CI Execution*: Rust integration harness (`crates/prosemirror-integration-tests`, target `tests/e2e/e2e_suite.rs`) running against native Rust crates across Ubuntu, Windows, and macOS in GitHub Actions CI.
- **Systematic 4-Tier Hierarchy**:
  - Tier 1: Feature Coverage (Category-Partition equivalence class testing, >=5 tests per feature).
  - Tier 2: Boundary & Corner Cases (Boundary Value Analysis testing limits, empty states, and invalid inputs, >=5 tests per feature).
  - Tier 3: Cross-Feature Interactions (Pairwise and combinatorial testing across module boundaries).
  - Tier 4: Real-World Application Scenarios (End-to-end user editing sessions and production workflows).
  - Tier 5: Adversarial Coverage Hardening (Phase 2 differential fuzzing and white-box stress testing).

---

## Feature Inventory
| # | Feature | Source (Requirement) | Tier 1 (Min) | Tier 2 (Min) | Tier 3 | Tier 4 |
|---|---------|----------------------|:------------:|:------------:|:------:|:------:|
| 1 | Model Document Tree & Fragments | ORIGINAL_REQUEST §R3 | 5 | 5 | ✓ | ✓ |
| 2 | DOM Serialization & Parsing | ORIGINAL_REQUEST §R3 | 5 | 5 | ✓ | ✓ |
| 3 | Transform Steps & StepMap | ORIGINAL_REQUEST §R3 | 5 | 5 | ✓ | ✓ |
| 4 | EditorState & Transactions | ORIGINAL_REQUEST §R3 | 5 | 5 | ✓ | ✓ |
| 5 | Undo/Redo History | ORIGINAL_REQUEST §R3 | 5 | 5 | ✓ | ✓ |
| 6 | Editing Commands | ORIGINAL_REQUEST §R3 | 5 | 5 | ✓ | ✓ |
| 7 | Test Builder DSL | ORIGINAL_REQUEST §R3 | 5 | 5 | ✓ | ✓ |
| 8 | Clean Manifests & Zero Lints | ORIGINAL_REQUEST §R1 | 5 | 5 | ✓ | ✓ |
| 9 | Differential Fuzzing Protocol | ORIGINAL_REQUEST §R4 | 5 | 5 | ✓ | ✓ |
| 10 | 6-Invariant Semantic Verification | ORIGINAL_REQUEST §R4 | 5 | 5 | ✓ | ✓ |
| 11 | Fuzz Parity Exceptions Management | ORIGINAL_REQUEST §R4 | 5 | 5 | ✓ | ✓ |
| 12 | Native View Layout Contracts | ORIGINAL_REQUEST §R5 | 5 | 5 | ✓ | ✓ |
| 13 | AccessKit Accessibility Tree | ORIGINAL_REQUEST §R5 | 5 | 5 | ✓ | ✓ |
| 14 | cosmic-text Shaping & Rendering | ORIGINAL_REQUEST §R5 | 5 | 5 | ✓ | ✓ |
| 15 | Touch Handles & IME Physics | ORIGINAL_REQUEST §R5 | 5 | 5 | ✓ | ✓ |
| 16 | Zero Wasm-Bindgen Dependency Leakage | ORIGINAL_REQUEST §R5 | 5 | 5 | ✓ | ✓ |
| 17 | Multi-OS Remote CI Verification | ORIGINAL_REQUEST §R1 | 5 | 5 | ✓ | ✓ |
| 18 | 100% Upstream Parity Test Passing | ORIGINAL_REQUEST §R3 | 5 | 5 | ✓ | ✓ |
| 19 | Tier 5 Adversarial Coverage Hardening | Project Pattern §Phase 2 | 5 | 5 | ✓ | ✓ |
| **Total** | **All 19 Features** | | **≥ 95** | **≥ 95** | **≥ 19** | **≥ 5** |

---

## Test Architecture

### Directory Layout
```
D:\prosemirror-rs\
├── scripts/
│   └── run-e2e-tests.mjs                     # CLI runner entry point for Node.js
│
├── tests/
│   └── e2e/
│       ├── runner.js                         # Core Node test runner, schema validator & oracle executor
│       ├── e2e_suite.rs                      # Rust test runner entry point for CI cargo test
│       ├── harness/                          # Rust execution harness for prosemirror-integration-tests
│       │   ├── mod.rs                        # Harness module exports
│       │   ├── types.rs                      # Serde data structures matching fixture schema
│       │   ├── executor.rs                   # Action dispatcher (doc, step, cmd, view, state)
│       │   └── invariants.rs                 # 6 semantic invariant verifiers
│       │
│       ├── schema/
│       │   └── fixture.schema.json           # JSON Schema draft-07 validating all fixtures
│       │
│       └── fixtures/
│           ├── tier1_feature/                # Tier 1: Feature Coverage (feat01..feat19, 95+ tests)
│           ├── tier2_boundary/               # Tier 2: Boundary & Corner Cases (bound01..bound19, 95+ tests)
│           ├── tier3_interactions/           # Tier 3: Cross-Feature Interactions (interact01..interact20, 20 tests)
│           └── tier4_workflows/              # Tier 4: Real-World Workflows (workflow01..workflow05, 5 workflows)
```

### Test Case Format & Fixture Schema
Each test fixture file is a structured JSON document conforming to `tests/e2e/schema/fixture.schema.json`:
- `tier`: Numerical tier (1, 2, 3, 4).
- `featureId`: Target feature identifier (`feat01_model` .. `feat19_adversarial_hardening`).
- `featureName`: Human-readable name.
- `schema`: Schema name (`default`, `custom`, `basic`, `list`).
- `cases`: Array of test cases containing:
  - `id`: Unique test case ID (e.g. `T1_FEAT01_001`, `T2_BOUND01_001`, `T3_INT_01`, `T4_SCN_01`).
  - `name`: Short snake_case identifier.
  - `description`: Plain text requirement/behavior under test.
  - `initial`: Initial document AST and selection bookmark.
  - `actions`: Sequential array of operations (`slice`, `step`, `command`, `text`, `key`, `selection`, `history`, `paste`, `layout_query`, `composition`, `system_assertion`).
  - `expected`: Target document AST, selection, step map, or handled status.
  - `invariants`: List of semantic invariants asserted (`doc_valid`, `selection_inside_doc`, `step_invertible`, `step_map_sound`, `layout_monotonic`, `oracle_parity`).

### Test Runner Invocation & Semantics
- **Local Node Runner**:
  ```bash
  node scripts/run-e2e-tests.mjs [options]
  ```
  - Options:
    - `--suite <tier1|tier2|tier3|tier4|all>` (default: `all`)
    - `--feature <1..19>`
    - `--test <test_id>`
    - `--oracle`: Run against upstream JS ProseMirror reference oracle.
    - `--validate-only`: Validate schemas, IDs, and minimum count constraints.
    - `--reporter <console|json|junit>`
    - `--bail`: Stop on first failure.
- **Exit Codes**:
  - `0`: SUCCESS (all tests pass and meet thresholds)
  - `1`: TEST_FAILURE (semantic mismatch)
  - `2`: SCHEMA_ERROR (JSON syntax or schema violation)
  - `3`: CONSTRAINT_VIOLATION (insufficient test counts or duplicate IDs)
  - `4`: RUNNER_ERROR (internal script error)
- **CI Rust Harness**:
  ```bash
  cargo test -p prosemirror-integration-tests --test e2e_suite
  ```

---

## Real-World Application Scenarios (Tier 4)
| # | Scenario | Features Exercised | Complexity | Workflow Description |
|---|----------|--------------------|------------|----------------------|
| 1 | Collaborative Drafting Workflow | F1, F3, F4, F5, F9, F10 | High | Multi-client concurrent edits, server rebasing, local undo branch preservation, and convergence |
| 2 | Rich-Text Publication Workflow | F1, F2, F3, F6, F7, F12 | High | Article authoring with headings, nested lists, blockquotes, code blocks, and DOM round-trip |
| 3 | Complex Structural Refactoring | F1, F3, F4, F6, F19 | High | Table cell and blockquote cross-boundary selection, deletion, slice splicing, and unwrapping |
| 4 | Native Desktop Editor Interaction | F4, F12, F13, F14, F15 | High | Multi-script text input, Japanese IME composition, touch drag selection, loupe physics, and AccessKit tree updates |
| 5 | Fuzzing Stress & Recovery Session | F3, F5, F9, F10, F11, F19 | High | 20-step random invertible burst with 6-invariant oracle verification, adversarial injection, and full rollback |

---

## Coverage Thresholds
- **Tier 1 (Feature Coverage)**: ≥ 5 test cases per feature × 19 features = **≥ 95 test cases**
- **Tier 2 (Boundary & Corner Cases)**: ≥ 5 test cases per feature × 19 features = **≥ 95 test cases**
- **Tier 3 (Cross-Feature Interactions)**: Pairwise and multi-module combinations = **≥ 19 test cases** (20 specified)
- **Tier 4 (Real-World Scenarios)**: Full lifecycle application workflows = **≥ 5 scenarios**
- **Total Minimum Threshold**: **≥ 214 opaque-box test cases**
