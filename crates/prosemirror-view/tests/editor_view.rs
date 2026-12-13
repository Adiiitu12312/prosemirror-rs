use std::cell::RefCell;
use std::rc::Rc;
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};

use prosemirror_state::{EditorState, EditorStateConfig, Plugin, Selection};
use prosemirror_test_builder::{doc, p, test_schema};
use prosemirror_view::{
    build_accessibility_tree, AccessibilityRole, ClipboardOptions, EditorProps, EditorView,
    HandlePhysics, ImeHandler, ImeState, LayoutRect, SelectionHandles, ViewFrame, ViewHost,
    ViewLayout,
};

#[derive(Default)]
struct HostState {
    renders: usize,
    scrolls: usize,
    destroyed: usize,
    focused: bool,
}

struct Host(Rc<RefCell<HostState>>);

impl ViewHost for Host {
    fn render(&mut self, _: ViewFrame<'_>) {
        self.0.borrow_mut().renders += 1;
    }

    fn has_focus(&self) -> bool {
        self.0.borrow().focused
    }

    fn focus(&mut self) {
        self.0.borrow_mut().focused = true;
    }

    fn scroll_to_selection(&mut self, _: LayoutRect) {
        self.0.borrow_mut().scrolls += 1;
    }

    fn destroy(&mut self) {
        self.0.borrow_mut().destroyed += 1;
    }
}

fn state(plugins: Vec<Plugin>) -> EditorState {
    EditorState::create(EditorStateConfig {
        schema: test_schema().clone(),
        doc: Some(doc!(p!("hello")).node),
        selection: Some(Selection::cursor(6)),
        stored_marks: None,
        plugins,
    })
}

#[test]
fn applies_edits_renders_and_cleans_up_the_host() {
    let host = Rc::new(RefCell::new(HostState::default()));
    let mut view = EditorView::new(Host(Rc::clone(&host)), state(Vec::new()), EditorProps::default());
    assert_eq!(host.borrow().renders, 1);
    view.focus();
    assert!(view.has_focus());
    assert!(view.insert_text(" world"));
    assert_eq!(view.state().doc.text_between(1, 12), "hello world");
    assert_eq!(host.borrow().renders, 2);
    assert_eq!(host.borrow().scrolls, 1);
    view.destroy();
    assert!(view.is_destroyed());
    assert!(!view.insert_text("!"));
    drop(view);
    assert_eq!(host.borrow().destroyed, 1);
}

#[test]
fn dispatches_pastes_with_metadata_and_respects_editability() {
    let host = Rc::new(RefCell::new(HostState::default()));
    let events = Rc::new(RefCell::new(Vec::new()));
    let recorded = Rc::clone(&events);
    let props = EditorProps {
        dispatch_transaction: Some(Box::new(move |state, tr| {
            recorded.borrow_mut().push(tr.get_meta("uiEvent").cloned());
            Some(state.apply(&tr))
        })),
        ..EditorProps::default()
    };
    let mut view = EditorView::new(Host(host), state(Vec::new()), props);
    assert!(view.paste(" world", None, true, &ClipboardOptions::default()).unwrap());
    assert_eq!(view.state().doc.text_between(1, 12), "hello world");
    assert_eq!(events.borrow().as_slice(), [Some(serde_json::json!("paste"))]);

    view.update(view.state().clone(), EditorProps { editable: Some(Arc::new(|_| false)), ..EditorProps::default() });
    assert!(!view.insert_text("!"));
    assert!(!view.paste("!", None, true, &ClipboardOptions::default()).unwrap());
}

#[test]
fn applies_composition_updates_and_commits_through_the_view() {
    let host = Rc::new(RefCell::new(HostState::default()));
    let mut view = EditorView::new(Host(host), state(Vec::new()), EditorProps::default());
    view.composition_start();
    assert!(view.composing());
    assert!(view.composition_update("nihon"));
    assert_eq!(view.state().doc.text_between(1, 11), "hellonihon");
    assert!(view.composition_end("日本"));
    assert!(!view.composing());
    assert_eq!(view.state().doc.text_between(1, 8), "hello日本");
}

#[test]
fn keeps_composition_positions_when_a_transaction_is_filtered() {
    let host = Rc::new(RefCell::new(HostState::default()));
    let accept = AtomicBool::new(false);
    let plugin = Plugin::unkeyed(None).with_filter_transaction(move |_, _| accept.swap(true, Ordering::Relaxed));
    let mut view = EditorView::new(Host(host), state(vec![plugin]), EditorProps::default());

    view.composition_start();
    assert!(!view.composition_update("discard"));
    assert!(view.composition_update("preview"));
    assert!(view.composition_end("日"));
    assert_eq!(view.state().doc.text_between(1, 7), "hello日");
}

#[test]
fn coords_to_pos_handles_gaps_and_out_of_bounds() {
    let doc = prosemirror_test_builder::build_doc(|ctx| {
        ctx.wrap_block("doc", |inner| {
            vec![
                prosemirror_test_builder::p(vec![prosemirror_test_builder::text("first line")])(inner),
                prosemirror_test_builder::p(vec![prosemirror_test_builder::text("second line")])(inner),
            ]
        })
    }).node;

    let state = EditorState::create(EditorStateConfig {
        schema: test_schema().clone(),
        doc: Some(doc),
        selection: Some(Selection::cursor(1)),
        stored_marks: None,
        plugins: Vec::new(),
    });

    let layout = ViewLayout::build(&state, 400.0);
    assert_eq!(layout.lines.len(), 2);
    // Line 0: y in 0.0..24.0. Gap: 24.0..28.0. Line 1: 28.0..52.0.

    // 1. Inside line 0
    let pos_in_line0 = layout.coords_to_pos(10.0, 10.0);
    assert!(pos_in_line0 >= layout.lines[0].from && pos_in_line0 <= layout.lines[0].to);

    // 2. In 4px inter-line gap (y = 25.0) -> must select line 0, NOT document end!
    let pos_in_gap = layout.coords_to_pos(10.0, 25.0);
    assert!(
        pos_in_gap >= layout.lines[0].from && pos_in_gap <= layout.lines[0].to,
        "clicking in gap must resolve to line 0, got pos {pos_in_gap}"
    );

    // 3. Above first line (y = -10.0) -> clamps to line 0, NOT document end!
    let pos_above = layout.coords_to_pos(10.0, -10.0);
    assert!(
        pos_above >= layout.lines[0].from && pos_above <= layout.lines[0].to,
        "clicking above document must clamp to line 0, got pos {pos_above}"
    );

    // 4. Below last line (y = 100.0) -> clamps to line 1
    let pos_below = layout.coords_to_pos(10.0, 100.0);
    assert!(
        pos_below >= layout.lines[1].from && pos_below <= layout.lines[1].to,
        "clicking below document must clamp to last line, got pos {pos_below}"
    );

    // 5. Horizontal bounds
    let pos_start = layout.coords_to_pos(-50.0, 10.0);
    assert_eq!(pos_start, layout.lines[0].from);
    let pos_end = layout.coords_to_pos(500.0, 10.0);
    assert_eq!(pos_end, layout.lines[0].to);
}

#[test]
fn range_rect_computes_accurate_bounds() {
    let doc = prosemirror_test_builder::build_doc(|ctx| {
        ctx.wrap_block("doc", |inner| {
            vec![
                prosemirror_test_builder::p(vec![prosemirror_test_builder::text("Line one text")])(inner),
                prosemirror_test_builder::p(vec![prosemirror_test_builder::text("Line two text")])(inner),
            ]
        })
    }).node;

    let state = EditorState::create(EditorStateConfig {
        schema: test_schema().clone(),
        doc: Some(doc),
        selection: Some(Selection::cursor(1)),
        stored_marks: None,
        plugins: Vec::new(),
    });

    let layout = ViewLayout::build(&state, 400.0);

    // Single line range
    let rect_single = layout.range_rect(1, 8).expect("single line rect");
    assert_eq!(rect_single.y, 0.0);
    assert_eq!(rect_single.height, 24.0);
    assert!(rect_single.width > 0.0);

    // Multi-line range
    let rect_multi = layout.range_rect(1, 25).expect("multi-line rect");
    assert_eq!(rect_multi.y, 0.0);
    assert!(rect_multi.height >= 48.0, "multi-line rect must span across lines");

    // Collapsed range (from == to)
    let rect_caret = layout.range_rect(3, 3).expect("caret rect");
    assert_eq!(rect_caret.width, 2.0);

    // Reversed range (normalized)
    let rect_rev = layout.range_rect(8, 1).expect("reversed range rect");
    assert_eq!(rect_rev, rect_single);

    // Completely out of bounds
    let rect_oob = layout.range_rect(500, 600);
    assert!(rect_oob.is_none());
}

#[test]
fn selection_handles_respects_forward_and_backward_directions() {
    let doc = prosemirror_test_builder::build_doc(|ctx| {
        ctx.wrap_block("doc", |inner| {
            vec![prosemirror_test_builder::p(vec![prosemirror_test_builder::text("Selection direction test")])(inner)]
        })
    }).node;

    let layout = ViewLayout::build(&EditorState::create(EditorStateConfig {
        schema: test_schema().clone(),
        doc: Some(doc.clone()),
        selection: Some(Selection::cursor(1)),
        stored_marks: None,
        plugins: Vec::new(),
    }), 400.0);
    let physics = HandlePhysics::default();

    // 1. Forward selection (anchor = 1, head = 10)
    let forward_state = EditorState::create(EditorStateConfig {
        schema: test_schema().clone(),
        doc: Some(doc.clone()),
        selection: Some(Selection::text(1, 10)),
        stored_marks: None,
        plugins: Vec::new(),
    });
    let forward_handles = SelectionHandles::compute(&forward_state, &layout, &physics, false, None);
    assert_eq!(forward_handles.anchor_handle.unwrap().pos, 1);
    assert_eq!(forward_handles.head_handle.unwrap().pos, 10);

    // 2. Backward selection (anchor = 10, head = 1) -> must NOT swap anchor and head!
    let backward_state = EditorState::create(EditorStateConfig {
        schema: test_schema().clone(),
        doc: Some(doc.clone()),
        selection: Some(Selection::text(10, 1)),
        stored_marks: None,
        plugins: Vec::new(),
    });
    let backward_handles = SelectionHandles::compute(&backward_state, &layout, &physics, false, None);
    assert_eq!(backward_handles.anchor_handle.unwrap().pos, 10, "anchor handle must stay at anchor pos 10");
    assert_eq!(backward_handles.head_handle.unwrap().pos, 1, "head handle must stay at head pos 1");

    // 3. Dragging loupe deduplication
    let dragging_handles = SelectionHandles::compute(&forward_state, &layout, &physics, true, Some((100.0, 150.0)));
    assert!(dragging_handles.loupe_rect.is_some());
    let loupe = dragging_handles.loupe_rect.unwrap();
    assert_eq!(loupe.x, 60.0);
    assert_eq!(loupe.y, 90.0);
}

#[test]
fn ime_map_through_and_editor_view_dispatch_mapping() {
    let mut ime = ImeHandler::new();
    let doc = prosemirror_test_builder::build_doc(|ctx| {
        ctx.wrap_block("doc", |inner| {
            vec![prosemirror_test_builder::p(vec![prosemirror_test_builder::text("Existing text")])(inner)]
        })
    }).node;

    let mut state = EditorState::create(EditorStateConfig {
        schema: test_schema().clone(),
        doc: Some(doc),
        selection: Some(Selection::cursor(5)),
        stored_marks: None,
        plugins: Vec::new(),
    });

    // Start composition at pos 5
    ime.handle_composition_start(&state);
    let tr_comp = ime.handle_composition_update(&state, "abc");
    state = state.apply(&tr_comp);
    assert_eq!(ime.state, ImeState::Composing { from: 5, to: 8, text: "abc".to_string() });

    // Simulate external transaction inserting 4 characters at pos 1 (before composition range)
    let mut tr_ext = state.tr();
    tr_ext.insert_text("NEW ", 1, 1);
    let mapping = tr_ext.mapping().clone();
    ime.map_through(&mapping);
    assert_eq!(
        ime.state,
        ImeState::Composing { from: 9, to: 12, text: "abc".to_string() },
        "IME positions must shift forward by 4"
    );

    // Test through EditorView::dispatch
    let host = Rc::new(RefCell::new(HostState::default()));
    let mut view = EditorView::new(Host(host), state, EditorProps::default());

    // Public getters
    assert!(!view.layout().lines.is_empty());
    assert_eq!(view.ime().state, ImeState::Idle);
    assert!(view.decorations().is_empty());

    // Begin composition
    view.composition_start();
    assert!(view.composition_update("kana"));
    let pre_ime = view.ime().state.clone();
    let (c_from, c_to) = match pre_ime {
        ImeState::Composing { from, to, .. } => (from, to),
        _ => panic!("expected composing"),
    };

    // Dispatch external non-composition transaction at pos 1
    let mut ext_tr = view.state().tr();
    ext_tr.insert_text("prefix_", 1, 1);
    let prefix_len = "prefix_".encode_utf16().count();
    assert!(view.dispatch(ext_tr));

    // Verify view.ime() offsets are automatically remapped!
    match &view.ime().state {
        ImeState::Composing { from, to, text } => {
            assert_eq!(*from, c_from + prefix_len);
            assert_eq!(*to, c_to + prefix_len);
            assert_eq!(text, "kana");
        }
        _ => panic!("expected composing state after external transaction"),
    }
}

#[test]
fn accessibility_tree_builds_nested_lists_and_tracks_focus() {
    let doc = prosemirror_test_builder::build_doc(|ctx| {
        ctx.wrap_block("doc", |inner| {
            vec![
                prosemirror_test_builder::h1(vec![prosemirror_test_builder::text("Heading")])(inner),
                inner.wrap_block("bullet_list", |list_ctx| {
                    vec![
                        list_ctx.wrap_block("list_item", |item_ctx| {
                            vec![prosemirror_test_builder::p(vec![prosemirror_test_builder::text("Item 1")])(item_ctx)]
                        }),
                    ]
                }),
            ]
        })
    }).node;

    // Selection inside Item 1
    let target_pos = 14;
    let state = EditorState::create(EditorStateConfig {
        schema: test_schema().clone(),
        doc: Some(doc),
        selection: Some(Selection::cursor(target_pos)),
        stored_marks: None,
        plugins: Vec::new(),
    });

    let layout = ViewLayout::build(&state, 500.0);
    let tree = build_accessibility_tree(&state, &layout);

    assert_eq!(tree.root_id, 1);
    let roles: Vec<_> = tree.nodes.iter().map(|n| n.role).collect();
    assert!(roles.contains(&AccessibilityRole::Document));
    assert!(roles.contains(&AccessibilityRole::Heading));
    assert!(roles.contains(&AccessibilityRole::List), "Tree must include AccessibilityRole::List");
    assert!(roles.contains(&AccessibilityRole::ListItem), "Tree must include AccessibilityRole::ListItem");
    assert!(roles.contains(&AccessibilityRole::Paragraph));
    assert!(roles.contains(&AccessibilityRole::InlineTextBox));

    // Verify bounds exist for all nodes
    for node in &tree.nodes {
        assert!(node.bounds.is_some(), "node {:?} (role {:?}) must have bounds", node.id, node.role);
        let b = node.bounds.unwrap();
        assert!(b.width > 0.0);
        assert!(b.height > 0.0);
    }

    // Verify focus_id points to the inner focused text node containing cursor target_pos
    assert_ne!(tree.focus_id, tree.root_id, "focus_id should focus the active node, not root");
    let focused_node = tree.nodes.iter().find(|n| n.id == tree.focus_id).expect("focused node must exist");
    assert!(
        focused_node.role == AccessibilityRole::InlineTextBox || focused_node.role == AccessibilityRole::Paragraph,
        "focused node should be the focused text block or inline text box, got {:?}",
        focused_node.role
    );
}

#[test]
fn layout_doc_pos_synchronization_with_non_text_inline_nodes() {
    let br = test_schema().node_type("hard_break").unwrap().create(None, None, None);
    let doc = prosemirror_test_builder::build_doc(|ctx| {
        ctx.wrap_block("doc", |inner| {
            vec![prosemirror_test_builder::p(vec![
                prosemirror_test_builder::text("A")(inner),
                br,
                prosemirror_test_builder::text("B")(inner),
            ])(inner)]
        })
    }).node;

    let state = EditorState::create(EditorStateConfig {
        schema: test_schema().clone(),
        doc: Some(doc),
        selection: None,
        stored_marks: None,
        plugins: Vec::new(),
    });

    let layout = ViewLayout::build(&state, 400.0);
    assert_eq!(layout.lines.len(), 1);
    let line = &layout.lines[0];
    assert_eq!(line.from, 1);
    assert_eq!(line.to, 4, "line.to must equal 4 (1 + len('A') + node_size(br) + len('B'))");

    assert_eq!(line.clusters.len(), 3);
    assert_eq!(line.clusters[0].pos, 1);
    assert_eq!(line.clusters[0].len, 1);
    assert_eq!(line.clusters[0].text, "A");

    assert_eq!(line.clusters[1].pos, 2, "hard_break cluster must be at pos 2");
    assert_eq!(line.clusters[1].len, 1);

    assert_eq!(line.clusters[2].pos, 3, "character 'B' cluster must be at pos 3, synchronized after hard_break");
    assert_eq!(line.clusters[2].len, 1);
    assert_eq!(line.clusters[2].text, "B");

    // pos_to_coords verification
    let coords_b = layout.pos_to_coords(3);
    assert_eq!(coords_b.x, line.clusters[2].rect.x);

    let coords_end = layout.pos_to_coords(4);
    assert_eq!(coords_end.x, line.rect.x + line.rect.width);
}

#[test]
fn layout_range_rect_boundary_does_not_overexpand() {
    let doc = doc!(p!("hello world")).node;
    let state = EditorState::create(EditorStateConfig {
        schema: test_schema().clone(),
        doc: Some(doc),
        selection: None,
        stored_marks: None,
        plugins: Vec::new(),
    });

    let layout = ViewLayout::build(&state, 400.0);
    assert_eq!(layout.lines.len(), 1);
    let line = &layout.lines[0];
    assert!(line.rect.width > 20.0, "Line width must be wider than caret box");

    // Inter-block start boundary query (0 to 1) - no text clusters enclosed
    let rect_start = layout.range_rect(0, 1).expect("range_rect(0, 1) must return a rect");
    assert_eq!(rect_start.x, 0.0);
    assert_eq!(rect_start.width, 2.0, "Boundary query (0, 1) must produce 2.0 caret width, not full line width");

    // Inter-block end boundary query (12 to 13) - after line content, before doc close
    let rect_end = layout.range_rect(12, 13).expect("range_rect(12, 13) must return a rect");
    assert_eq!(rect_end.x, line.rect.x + line.rect.width);
    assert_eq!(rect_end.width, 2.0, "Trailing boundary query (12, 13) must produce 2.0 caret width");
}

#[test]
fn layout_pos_to_coords_supports_surrogate_pair_interior_offsets() {
    // Emoji 🚀 is U+1F680 (2 UTF-16 code units)
    let doc = doc!(p!("🚀 rocket")).node;
    let state = EditorState::create(EditorStateConfig {
        schema: test_schema().clone(),
        doc: Some(doc),
        selection: None,
        stored_marks: None,
        plugins: Vec::new(),
    });

    let layout = ViewLayout::build(&state, 400.0);
    let line = &layout.lines[0];
    assert_eq!(line.clusters[0].pos, 1);
    assert_eq!(line.clusters[0].len, 2, "Emoji cluster must have UTF-16 len 2");

    // Leading offset (pos 1)
    let coords_lead = layout.pos_to_coords(1);
    assert_eq!(coords_lead.x, line.clusters[0].rect.x);
    assert_eq!(coords_lead.y, line.clusters[0].rect.y);

    // Interior surrogate pair offset (pos 2) must match cluster coordinate instead of falling back to (0.0, 0.0)
    let coords_interior = layout.pos_to_coords(2);
    assert_eq!(coords_interior.x, line.clusters[0].rect.x, "Interior offset must match cluster x");
    assert_eq!(coords_interior.y, line.clusters[0].rect.y, "Interior offset must match cluster y");
    assert_eq!(coords_interior, coords_lead);
}

#[test]
fn selection_handles_hit_target_clamped_to_non_negative_x() {
    let doc = doc!(p!("hello world")).node;
    // Caret at left margin pos 1
    let state = EditorState::create(EditorStateConfig {
        schema: test_schema().clone(),
        doc: Some(doc.clone()),
        selection: Some(Selection::cursor(1)),
        stored_marks: None,
        plugins: Vec::new(),
    });

    let layout = ViewLayout::build(&state, 400.0);
    let physics = HandlePhysics::default(); // touch_target_size = 44.0

    // Collapsed selection at left margin
    let handles = SelectionHandles::compute(&state, &layout, &physics, false, None);
    let anchor = handles.anchor_handle.expect("anchor handle must exist");
    assert_eq!(anchor.pos, 1);
    assert_eq!(anchor.caret_rect.x, 0.0);
    assert!(anchor.hit_target.x >= 0.0, "Collapsed hit_target.x must be clamped >= 0.0, got {}", anchor.hit_target.x);
    assert_eq!(anchor.hit_target.x, 0.0);

    // Range selection starting at left margin (pos 1 to pos 6)
    let range_state = EditorState::create(EditorStateConfig {
        schema: test_schema().clone(),
        doc: Some(doc),
        selection: Some(Selection::text(1, 6)),
        stored_marks: None,
        plugins: Vec::new(),
    });
    let range_handles = SelectionHandles::compute(&range_state, &layout, &physics, false, None);
    let start_handle = range_handles.anchor_handle.expect("start handle must exist");
    assert!(start_handle.hit_target.x >= 0.0, "Range start hit_target.x must be clamped >= 0.0, got {}", start_handle.hit_target.x);
    assert_eq!(start_handle.hit_target.x, 0.0);
}
