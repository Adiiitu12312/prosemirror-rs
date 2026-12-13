use prosemirror_model::Node;
use prosemirror_state::EditorState;
use crate::layout::{LayoutRect, ViewLayout};

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum AccessibilityRole {
    Document,
    Paragraph,
    Heading,
    Blockquote,
    List,
    ListItem,
    InlineTextBox,
}

#[derive(Clone, Debug, PartialEq)]
pub struct AccessibilityNode {
    pub id: u64,
    pub role: AccessibilityRole,
    pub label: Option<String>,
    pub value: Option<String>,
    pub children: Vec<u64>,
    pub bounds: Option<LayoutRect>,
}

#[derive(Clone, Debug, PartialEq)]
pub struct AccessibilityTreeUpdate {
    pub nodes: Vec<AccessibilityNode>,
    pub root_id: u64,
    pub focus_id: u64,
}

struct AccessibilityTreeBuilder<'a> {
    layout: &'a ViewLayout,
    nodes: Vec<AccessibilityNode>,
    next_id: u64,
    focus_pos: usize,
    focused: (usize, u64),
}

impl<'a> AccessibilityTreeBuilder<'a> {
    fn new(layout: &'a ViewLayout, focus_pos: usize) -> Self {
        Self {
            layout,
            nodes: Vec::new(),
            next_id: 1,
            focus_pos,
            focused: (0, 1),
        }
    }

    fn check_focus(&mut self, id: u64, from: usize, to: usize, depth: usize) {
        if (from..=to).contains(&self.focus_pos) && depth >= self.focused.0 {
            self.focused = (depth, id);
        }
    }

    fn process_node(&mut self, node: &Node, from: usize, depth: usize) -> u64 {
        let is_root = depth == 0;
        let to = from + if is_root { node.content().size() } else { node.node_size() };
        let border = usize::from(!is_root && !node.is_leaf());

        if is_root {
            let root_id = self.next_id;
            self.next_id += 1;
            let root_index = self.nodes.len();
            let root_bounds = self.layout.range_rect(0, node.content().size()).or(Some(LayoutRect {
                x: 0.0,
                y: 0.0,
                width: self.layout.width,
                height: self.layout.height,
            }));

            self.nodes.push(AccessibilityNode {
                id: root_id,
                role: AccessibilityRole::Document,
                label: Some("ProseMirror Editor".to_string()),
                value: None,
                children: Vec::new(),
                bounds: root_bounds,
            });
            self.check_focus(root_id, from, to, depth);

            let mut children = Vec::with_capacity(node.child_count());
            let mut offset = from + border;
            for child in &node.content().children {
                let child_id = self.process_node(child, offset, depth + 1);
                children.push(child_id);
                offset += child.node_size();
            }
            self.nodes[root_index].children = children;
            return root_id;
        }

        if node.is_textblock() {
            let block_id = self.next_id;
            self.next_id += 1;

            let role = match node.type_name() {
                "heading" => AccessibilityRole::Heading,
                "blockquote" => AccessibilityRole::Blockquote,
                _ => AccessibilityRole::Paragraph,
            };

            let text_content = node.text_between(0, node.content().size());
            let block_bounds = self.layout.range_rect(from, to).or_else(|| Some(self.layout.pos_to_coords(from)));

            let text_box_id = self.next_id;
            self.next_id += 1;

            let text_start = from + border;
            let text_end = to.saturating_sub(border);
            let text_bounds = self.layout.range_rect(text_start, text_end).or(block_bounds);

            self.nodes.push(AccessibilityNode {
                id: text_box_id,
                role: AccessibilityRole::InlineTextBox,
                label: None,
                value: Some(text_content.clone()),
                children: Vec::new(),
                bounds: text_bounds,
            });

            self.nodes.push(AccessibilityNode {
                id: block_id,
                role,
                label: Some(text_content),
                value: None,
                children: vec![text_box_id],
                bounds: block_bounds,
            });

            self.check_focus(block_id, from, to, depth);
            self.check_focus(text_box_id, text_start, text_end, depth + 1);

            return block_id;
        }

        let block_id = self.next_id;
        self.next_id += 1;

        let role = match node.type_name() {
            "blockquote" => AccessibilityRole::Blockquote,
            "bullet_list" | "ordered_list" => AccessibilityRole::List,
            "list_item" => AccessibilityRole::ListItem,
            "heading" => AccessibilityRole::Heading,
            _ if node.is_inline() => AccessibilityRole::InlineTextBox,
            _ => AccessibilityRole::Paragraph,
        };

        let container_bounds = self.layout.range_rect(from, to).or_else(|| Some(self.layout.pos_to_coords(from)));
        let node_index = self.nodes.len();
        self.nodes.push(AccessibilityNode {
            id: block_id,
            role,
            label: None,
            value: node.text().map(str::to_owned),
            children: Vec::new(),
            bounds: container_bounds,
        });

        self.check_focus(block_id, from, to, depth);

        let mut children = Vec::with_capacity(node.child_count());
        let mut offset = from + border;
        for child in &node.content().children {
            let child_id = self.process_node(child, offset, depth + 1);
            children.push(child_id);
            offset += child.node_size();
        }
        self.nodes[node_index].children = children;

        block_id
    }
}

pub fn build_accessibility_tree(state: &EditorState, layout: &ViewLayout) -> AccessibilityTreeUpdate {
    let focus_pos = state.selection.head(&state.doc);
    let mut builder = AccessibilityTreeBuilder::new(layout, focus_pos);
    let root_id = builder.process_node(&state.doc, 0, 0);

    AccessibilityTreeUpdate {
        nodes: builder.nodes,
        root_id,
        focus_id: builder.focused.1,
    }
}
