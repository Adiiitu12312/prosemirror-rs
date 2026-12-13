use serde::{Deserialize, Serialize};
use serde_json::Value;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct FixtureFile {
    #[serde(rename = "$schema")]
    pub schema_url: Option<String>,
    pub version: String,
    pub tier: u8,
    #[serde(rename = "featureId")]
    pub feature_id: String,
    #[serde(rename = "featureName")]
    pub feature_name: Option<String>,
    pub category: Option<String>,
    pub description: Option<String>,
    pub schema: Option<String>,
    pub cases: Vec<TestCase>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TestCase {
    pub id: String,
    pub name: String,
    pub description: String,
    #[serde(rename = "boundaryCondition")]
    pub boundary_condition: Option<String>,
    pub complexity: Option<String>,
    pub features: Option<Vec<String>>,
    pub initial: InitialState,
    pub actions: Vec<Action>,
    pub invariants: Option<Vec<String>>,
    #[serde(rename = "parityRequirement")]
    pub parity_requirement: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct InitialState {
    pub doc: Value,
    pub selection: Option<SelectionDef>,
    #[serde(rename = "storedMarks")]
    pub stored_marks: Option<Value>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SelectionDef {
    #[serde(rename = "type")]
    pub selection_type: Option<String>,
    pub anchor: Option<usize>,
    pub head: Option<usize>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Action {
    #[serde(rename = "type")]
    pub action_type: String,
    pub from: Option<usize>,
    pub to: Option<usize>,
    pub step: Option<Value>,
    pub command: Option<CommandDef>,
    pub text: Option<String>,
    pub key: Option<String>,
    pub action: Option<String>,
    pub query: Option<String>,
    pub target: Option<String>,
    pub expected: Option<Value>,
    #[serde(rename = "clientA")]
    pub client_a: Option<Value>,
    #[serde(rename = "clientB")]
    pub client_b: Option<Value>,
    pub remote: Option<bool>,
    #[serde(rename = "addToHistory")]
    pub add_to_history: Option<bool>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CommandDef {
    pub name: Option<String>,
    pub args: Option<Vec<Value>>,
}
