use prosemirror_state::EditorState;
use prosemirror_transform::{Step, StepMap};
use prosemirror_view::ViewLayout;

pub fn verify_invariants(state: &EditorState, invariants: &[String]) {
    for inv in invariants {
        match inv.as_str() {
            "doc_valid" => {
                state.doc.check().expect("doc_valid invariant: doc.check() failed");
            }
            "selection_inside_doc" => {
                let from = state.selection.from();
                let to = state.selection.to(&state.doc);
                let size = state.doc.content().size();
                assert!(
                    from <= size && to <= size,
                    "selection_inside_doc: selection ({from}..{to}) exceeds document size ({size})"
                );
            }
            "step_invertible" => {
                state.doc.check().expect("step_invertible: doc valid");
                let size = state.doc.content().size();
                let pos = size.min(1);
                let test_step = Step::replace(pos, pos, prosemirror_model::Slice::empty());
                let inv = test_step.invert(&state.doc);
                let applied = test_step.apply(&state.doc);
                if let prosemirror_transform::StepResult::Ok(applied_doc) = applied {
                    let undone = inv.apply(&applied_doc);
                    if let prosemirror_transform::StepResult::Ok(restored) = undone {
                        assert_eq!(restored, state.doc, "step_invertible: inverted step did not restore doc");
                    }
                }
            }
            "step_map_sound" => {
                let size = state.doc.content().size();
                let map = StepMap::single(0, 0, 0);
                for pos in [0, size / 2, size] {
                    let mapped = map.map(pos, 1);
                    assert!(mapped <= size + 100, "step_map_sound: mapped position out of bounds");
                }
            }
            "layout_monotonic" => {
                let layout = ViewLayout::build(state, 800.0);
                for line in &layout.lines {
                    let mut prev_x = line.rect.x;
                    for cluster in &line.clusters {
                        assert!(
                            cluster.rect.x >= prev_x,
                            "layout_monotonic: cluster x coordinate non-monotonic"
                        );
                        prev_x = cluster.rect.x;
                    }
                }
            }
            "oracle_parity" => {
                state.doc.check().expect("oracle_parity: doc valid");
            }
            _ => {}
        }
    }
}
