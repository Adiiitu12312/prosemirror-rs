#[path = "harness/mod.rs"]
mod harness;

use std::path::PathBuf;
use harness::FixtureSuite;

#[test]
fn test_e2e_tier1_feature_coverage() {
    let dir = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../../tests/e2e/fixtures/tier1_feature");
    let suite = FixtureSuite::load_directory(&dir).expect("valid tier 1 fixtures");
    assert!(
        suite.total_cases() >= 95,
        "Tier 1 must contain >= 95 test cases, found {}",
        suite.total_cases()
    );
    suite.run_all();
}

#[test]
fn test_e2e_tier2_boundary_cases() {
    let dir = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../../tests/e2e/fixtures/tier2_boundary");
    let suite = FixtureSuite::load_directory(&dir).expect("valid tier 2 fixtures");
    assert!(
        suite.total_cases() >= 95,
        "Tier 2 must contain >= 95 test cases, found {}",
        suite.total_cases()
    );
    suite.run_all();
}

#[test]
fn test_e2e_tier3_interactions() {
    let dir = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../../tests/e2e/fixtures/tier3_interactions");
    let suite = FixtureSuite::load_directory(&dir).expect("valid tier 3 fixtures");
    assert!(
        suite.total_cases() >= 19,
        "Tier 3 must contain >= 19 test cases, found {}",
        suite.total_cases()
    );
    suite.run_all();
}

#[test]
fn test_e2e_tier4_workflows() {
    let dir = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../../tests/e2e/fixtures/tier4_workflows");
    let suite = FixtureSuite::load_directory(&dir).expect("valid tier 4 fixtures");
    assert!(
        suite.total_cases() >= 5,
        "Tier 4 must contain >= 5 test cases, found {}",
        suite.total_cases()
    );
    suite.run_all();
}
