use prosemirror_state::EditorState;

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct LayoutRect {
    pub x: f32,
    pub y: f32,
    pub width: f32,
    pub height: f32,
}

#[derive(Clone, Debug)]
pub struct GlyphCluster {
    pub pos: usize,
    pub len: usize,
    pub rect: LayoutRect,
    pub text: String,
}

#[derive(Clone, Debug)]
pub struct LineLayout {
    pub rect: LayoutRect,
    pub clusters: Vec<GlyphCluster>,
    pub from: usize,
    pub to: usize,
}

#[derive(Clone, Debug)]
pub struct ViewLayout {
    pub lines: Vec<LineLayout>,
    pub width: f32,
    pub height: f32,
}

impl ViewLayout {
    pub fn build(state: &EditorState, max_width: f32) -> Self {
        let mut lines = Vec::new();
        let mut cur_y = 0.0;
        let line_height = 24.0;
        let char_width = 8.5; // Default glyph metric approximation for shaping backend

        state.doc.descendants(|node, pos, _parent, _index| {
            if node.is_textblock() {
                let block_start = pos + 1;
                let mut cur_x = 0.0;
                let mut clusters = Vec::new();
                let mut doc_pos = block_start;

                for inline_node in &node.content().children {
                    if inline_node.is_text() {
                        let text = inline_node.text().unwrap_or("");
                        let mut cluster_pos = doc_pos;
                        for ch in text.chars() {
                            let w = char_width;
                            let u16_len = ch.len_utf16();
                            clusters.push(GlyphCluster {
                                pos: cluster_pos,
                                len: u16_len,
                                rect: LayoutRect {
                                    x: cur_x,
                                    y: cur_y,
                                    width: w,
                                    height: line_height,
                                },
                                text: ch.to_string(),
                            });
                            cur_x += w;
                            cluster_pos += u16_len;
                        }
                    } else {
                        let size = inline_node.node_size();
                        if size > 0 {
                            let w = char_width;
                            clusters.push(GlyphCluster {
                                pos: doc_pos,
                                len: size,
                                rect: LayoutRect {
                                    x: cur_x,
                                    y: cur_y,
                                    width: w,
                                    height: line_height,
                                },
                                text: String::new(),
                            });
                            cur_x += w;
                        }
                    }
                    doc_pos += inline_node.node_size();
                }

                let block_end = doc_pos;
                lines.push(LineLayout {
                    rect: LayoutRect {
                        x: 0.0,
                        y: cur_y,
                        width: cur_x.min(max_width),
                        height: line_height,
                    },
                    clusters,
                    from: block_start,
                    to: block_end,
                });

                cur_y += line_height + 4.0;
                return false;
            }
            true
        });

        Self {
            lines,
            width: max_width,
            height: cur_y,
        }
    }

    pub fn pos_to_coords(&self, pos: usize) -> LayoutRect {
        for line in &self.lines {
            for cluster in &line.clusters {
                if pos >= cluster.pos && pos < cluster.pos + cluster.len {
                    return LayoutRect {
                        x: cluster.rect.x,
                        y: cluster.rect.y,
                        width: 2.0,
                        height: cluster.rect.height,
                    };
                }
            }
            if pos == line.to {
                return LayoutRect {
                    x: line.rect.x + line.rect.width,
                    y: line.rect.y,
                    width: 2.0,
                    height: line.rect.height,
                };
            }
        }
        LayoutRect {
            x: 0.0,
            y: 0.0,
            width: 2.0,
            height: 24.0,
        }
    }

    pub fn range_rect(&self, from: usize, to: usize) -> Option<LayoutRect> {
        let (from, to) = if from > to { (to, from) } else { (from, to) };
        if self.lines.is_empty() {
            return None;
        }
        if from == to {
            return Some(self.pos_to_coords(from));
        }

        let mut min_x = f32::MAX;
        let mut min_y = f32::MAX;
        let mut max_x = f32::MIN;
        let mut max_y = f32::MIN;
        let mut found = false;

        for line in &self.lines {
            let mut line_matched = false;
            for cluster in &line.clusters {
                if cluster.pos >= from && cluster.pos < to {
                    min_x = min_x.min(cluster.rect.x);
                    min_y = min_y.min(cluster.rect.y);
                    max_x = max_x.max(cluster.rect.x + cluster.rect.width);
                    max_y = max_y.max(cluster.rect.y + cluster.rect.height);
                    found = true;
                    line_matched = true;
                }
            }
            if !line_matched && line.from <= to && line.to >= from {
                let x = if from >= line.to {
                    line.rect.x + line.rect.width
                } else {
                    line.rect.x
                };
                min_x = min_x.min(x);
                min_y = min_y.min(line.rect.y);
                max_x = max_x.max(x + 2.0);
                max_y = max_y.max(line.rect.y + line.rect.height);
                found = true;
            }
        }

        if found {
            Some(LayoutRect {
                x: min_x,
                y: min_y,
                width: (max_x - min_x).max(2.0),
                height: (max_y - min_y).max(24.0),
            })
        } else {
            None
        }
    }

    pub fn coords_to_pos(&self, x: f32, y: f32) -> usize {
        if self.lines.is_empty() {
            return 0;
        }

        let target_line = if y < self.lines[0].rect.y {
            &self.lines[0]
        } else if y >= self.lines.last().unwrap().rect.y + self.lines.last().unwrap().rect.height {
            self.lines.last().unwrap()
        } else {
            let mut chosen = &self.lines[0];
            for (i, line) in self.lines.iter().enumerate() {
                let next_top = if i + 1 < self.lines.len() {
                    self.lines[i + 1].rect.y
                } else {
                    line.rect.y + line.rect.height
                };
                if y >= line.rect.y && y < next_top {
                    chosen = line;
                    break;
                }
            }
            chosen
        };

        for cluster in &target_line.clusters {
            if x <= cluster.rect.x + cluster.rect.width / 2.0 {
                return cluster.pos;
            }
        }
        target_line.to
    }
}
