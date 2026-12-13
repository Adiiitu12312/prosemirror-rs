pub mod executor;
pub mod invariants;
pub mod types;

use std::fs;
use std::path::Path;
use types::FixtureFile;
pub use executor::ActionExecutor;

pub struct FixtureSuite {
    pub fixtures: Vec<FixtureFile>,
}

impl FixtureSuite {
    pub fn load_directory(dir: &Path) -> Result<Self, Box<dyn std::error::Error>> {
        let mut fixtures = Vec::new();
        if dir.exists() {
            let mut entries: Vec<_> = fs::read_dir(dir)?
                .filter_map(|e| e.ok())
                .filter(|e| e.path().extension().is_some_and(|ext| ext == "json"))
                .collect();
            entries.sort_by_key(|e| e.path());

            for entry in entries {
                let content = fs::read_to_string(entry.path())?;
                let fixture: FixtureFile = serde_json::from_str(&content)?;
                fixtures.push(fixture);
            }
        }
        Ok(Self { fixtures })
    }

    pub fn total_cases(&self) -> usize {
        self.fixtures.iter().map(|f| f.cases.len()).sum()
    }

    pub fn run_all(&self) {
        let executor = ActionExecutor::new();
        for fixture in &self.fixtures {
            for case in &fixture.cases {
                executor.execute_case(case);
            }
        }
    }
}
