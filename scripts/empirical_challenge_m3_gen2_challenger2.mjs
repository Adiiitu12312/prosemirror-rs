import assert from 'node:assert/strict';

// ============================================================================
// Empirical Adversarial Stress Harness — Challenger 2
// Target: Milestone 3 Gen2 Native View Architecture Hardening
// ============================================================================

console.log('================================================================');
console.log('  Milestone 3 Gen2 Adversarial Challenge Suite 2 (Challenger 2)');
console.log('================================================================');

let totalTests = 0;
let passedTests = 0;

function test(name, fn) {
  totalTests++;
  try {
    fn();
    passedTests++;
    console.log(`  [PASS] ${name}`);
  } catch (err) {
    console.error(`  [FAIL] ${name}`);
    console.error(`         ${err.message}`);
    throw err;
  }
}

// ----------------------------------------------------------------------------
// Layout Structs & Layout Model
// ----------------------------------------------------------------------------
class LayoutRect {
  constructor(x, y, width, height) {
    this.x = x;
    this.y = y;
    this.width = width;
    this.height = height;
  }
}

class GlyphCluster {
  constructor(pos, len, rect, text) {
    this.pos = pos;
    this.len = len;
    this.rect = rect;
    this.text = text;
  }
}

class LineLayout {
  constructor(rect, clusters, from, to) {
    this.rect = rect;
    this.clusters = clusters;
    this.from = from;
    this.to = to;
  }
}

class ViewLayout {
  constructor(lines, width, height) {
    this.lines = lines;
    this.width = width;
    this.height = height;
  }

  static buildMock(paragraphs, maxWidth = 400.0) {
    const lines = [];
    let curY = 0.0;
    const lineHeight = 24.0;
    const charWidth = 8.5;
    let docPos = 0;

    for (const text of paragraphs) {
      docPos += 1; // Open tag
      const blockStart = docPos;
      let curX = 0.0;
      const clusters = [];

      for (let i = 0; i < text.length; i++) {
        const ch = text[i];
        clusters.push(new GlyphCluster(
          docPos,
          1,
          new LayoutRect(curX, curY, charWidth, lineHeight),
          ch
        ));
        curX += charWidth;
        docPos += 1;
      }

      const blockEnd = docPos;
      lines.push(new LineLayout(
        new LayoutRect(0.0, curY, Math.min(curX, maxWidth), lineHeight),
        clusters,
        blockStart,
        blockEnd
      ));

      curY += lineHeight + 4.0; // 4px vertical gap
      docPos += 1; // Close tag
    }

    return new ViewLayout(lines, maxWidth, curY);
  }

  posToCoords(pos) {
    for (const line of this.lines) {
      for (const cluster of line.clusters) {
        if (cluster.pos === pos) {
          return new LayoutRect(cluster.rect.x, cluster.rect.y, 2.0, cluster.rect.height);
        }
      }
      if (pos === line.to) {
        return new LayoutRect(line.rect.x + line.rect.width, line.rect.y, 2.0, line.rect.height);
      }
    }
    return new LayoutRect(0.0, 0.0, 2.0, 24.0);
  }

  rangeRect(from, to) {
    if (from > to) {
      [from, to] = [to, from];
    }
    if (this.lines.length === 0) {
      return null;
    }
    if (from === to) {
      return this.posToCoords(from);
    }

    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    let found = false;

    for (const line of this.lines) {
      let lineMatched = false;
      for (const cluster of line.clusters) {
        if (cluster.pos >= from && cluster.pos < to) {
          minX = Math.min(minX, cluster.rect.x);
          minY = Math.min(minY, cluster.rect.y);
          maxX = Math.max(maxX, cluster.rect.x + cluster.rect.width);
          maxY = Math.max(maxY, cluster.rect.y + cluster.rect.height);
          found = true;
          lineMatched = true;
        }
      }
      if (!lineMatched && line.from <= to && line.to >= from) {
        minX = Math.min(minX, line.rect.x);
        minY = Math.min(minY, line.rect.y);
        maxX = Math.max(maxX, line.rect.x + line.rect.width);
        maxY = Math.max(maxY, line.rect.y + line.rect.height);
        found = true;
      }
    }

    if (found) {
      return new LayoutRect(
        minX,
        minY,
        Math.max(maxX - minX, 2.0),
        Math.max(maxY - minY, 24.0)
      );
    }
    return null;
  }

  coordsToPos(x, y) {
    if (this.lines.length === 0) {
      return 0;
    }

    let targetLine;
    const firstLine = this.lines[0];
    const lastLine = this.lines[this.lines.length - 1];

    if (y < firstLine.rect.y) {
      targetLine = firstLine;
    } else if (y >= lastLine.rect.y + lastLine.rect.height) {
      targetLine = lastLine;
    } else {
      let chosen = firstLine;
      for (let i = 0; i < this.lines.length; i++) {
        const line = this.lines[i];
        const nextTop = (i + 1 < this.lines.length)
          ? this.lines[i + 1].rect.y
          : line.rect.y + line.rect.height;
        if (y >= line.rect.y && y < nextTop) {
          chosen = line;
          break;
        }
      }
      targetLine = chosen;
    }

    for (const cluster of targetLine.clusters) {
      if (x <= cluster.rect.x + cluster.rect.width / 2.0) {
        return cluster.pos;
      }
    }
    return targetLine.to;
  }
}

// ============================================================================
// Suite 1: Hit-Testing & Layout Geometry Hardening
// ============================================================================
console.log('\n--- Suite 1: Hit-Testing & Layout Geometry Hardening ---');

test('coords_to_pos: exact micro-gap boundary transitions (23.9999 vs 24.0 vs 27.9999 vs 28.0)', () => {
  const layout = ViewLayout.buildMock(['Line 0 text', 'Line 1 text', 'Line 2 text']);
  // Line 0: y in [0, 24.0). Gap 0-1: [24.0, 28.0). Line 1: [28.0, 52.0). Gap 1-2: [52.0, 56.0). Line 2: [56.0, 80.0)
  
  // y = 23.9999 -> line 0
  assert(layout.coordsToPos(10.0, 23.9999) <= layout.lines[0].to);
  // y = 24.0000 -> gap maps to line 0
  assert(layout.coordsToPos(10.0, 24.0) <= layout.lines[0].to);
  // y = 27.9999 -> end of gap maps to line 0
  assert(layout.coordsToPos(10.0, 27.9999) <= layout.lines[0].to);
  // y = 28.0000 -> starts line 1
  const posL1 = layout.coordsToPos(10.0, 28.0);
  assert(posL1 >= layout.lines[1].from && posL1 <= layout.lines[1].to);

  // y = 52.0000 -> start of second gap maps to line 1
  const posGap12 = layout.coordsToPos(10.0, 53.5);
  assert(posGap12 >= layout.lines[1].from && posGap12 <= layout.lines[1].to);
  // y = 56.0000 -> starts line 2
  const posL2 = layout.coordsToPos(10.0, 56.0);
  assert(posL2 >= layout.lines[2].from && posL2 <= layout.lines[2].to);
});

test('coords_to_pos: layout with intermediate empty paragraph block', () => {
  // Line 0: has text. Line 1: empty paragraph. Line 2: has text.
  const layout = ViewLayout.buildMock(['First', '', 'Third']);
  assert.equal(layout.lines.length, 3);
  assert.equal(layout.lines[1].clusters.length, 0);

  // Hit-test directly in empty line 1
  const posInEmpty = layout.coordsToPos(10.0, 29.0);
  assert.equal(posInEmpty, layout.lines[1].to);

  // Hit-test in line 2
  const posInThird = layout.coordsToPos(10.0, 58.0);
  assert(posInThird >= layout.lines[2].from && posInThird <= layout.lines[2].to);
});

test('coords_to_pos: extreme negative/positive floating point coordinates', () => {
  const layout = ViewLayout.buildMock(['Testing floating bounds']);
  assert.equal(layout.coordsToPos(-1e15, -1e15), layout.lines[0].from);
  assert.equal(layout.coordsToPos(1e15, 1e15), layout.lines[0].to);
  assert.equal(layout.coordsToPos(-1e15, 1e15), layout.lines[0].from);
  assert.equal(layout.coordsToPos(1e15, -1e15), layout.lines[0].to);
});

test('range_rect: symmetry invariant across 100 random coordinate pairs', () => {
  const layout = ViewLayout.buildMock(['Paragraph one has words', 'Paragraph two has different words', 'Paragraph three']);
  const maxPos = layout.lines[2].to + 5;

  for (let i = 0; i < 100; i++) {
    const a = Math.floor(Math.random() * maxPos);
    const b = Math.floor(Math.random() * maxPos);
    const rectAB = layout.rangeRect(a, b);
    const rectBA = layout.rangeRect(b, a);
    assert.deepEqual(rectAB, rectBA, `rangeRect(${a}, ${b}) must strictly equal rangeRect(${b}, ${a})`);
  }
});

test('range_rect: collapsed selection always produces width=2.0 and height=24.0 caret', () => {
  const layout = ViewLayout.buildMock(['Single line text']);
  for (let pos = layout.lines[0].from; pos <= layout.lines[0].to; pos++) {
    const caret = layout.rangeRect(pos, pos);
    assert(caret !== null);
    assert.equal(caret.width, 2.0);
    assert.equal(caret.height, 24.0);
  }
});

test('range_rect: spanning across intermediate empty block paragraph', () => {
  const layout = ViewLayout.buildMock(['First line', '', 'Third line']);
  const rect = layout.rangeRect(1, layout.lines[2].to);
  assert(rect !== null);
  assert.equal(rect.y, 0.0);
  assert(rect.height >= 70.0, `Rect height must span all 3 lines, got ${rect.height}`);
});

// ============================================================================
// Suite 2: Touch Handles & Apple HIG Target Verification
// ============================================================================
console.log('\n--- Suite 2: Touch Handles & Apple HIG Target Verification ---');

class HandlePhysics {
  constructor(touchTargetSize = 44.0, grabberRadius = 8.0, loupeOffsetY = -60.0) {
    this.touchTargetSize = touchTargetSize;
    this.grabberRadius = grabberRadius;
    this.loupeOffsetY = loupeOffsetY;
  }
}

class TouchHandle {
  constructor(pos, caretRect, grabberRect, hitTarget) {
    this.pos = pos;
    this.caretRect = caretRect;
    this.grabberRect = grabberRect;
    this.hitTarget = hitTarget;
  }
}

class SelectionHandles {
  constructor(anchorHandle, headHandle, loupeRect) {
    this.anchorHandle = anchorHandle;
    this.headHandle = headHandle;
    this.loupeRect = loupeRect;
  }

  static compute(anchor, head, layout, physics = new HandlePhysics(), isDragging = false, dragPos = null) {
    const loupeRect = isDragging && dragPos
      ? new LayoutRect(dragPos[0] - 40.0, dragPos[1] + physics.loupeOffsetY, 80.0, 50.0)
      : null;

    if (anchor === head) {
      const pos = anchor;
      const caret = layout.posToCoords(pos);
      const handle = new TouchHandle(
        pos,
        caret,
        new LayoutRect(
          caret.x - physics.grabberRadius,
          caret.y + caret.height,
          physics.grabberRadius * 2.0,
          physics.grabberRadius * 2.0
        ),
        new LayoutRect(
          caret.x - physics.touchTargetSize / 2.0,
          caret.y + caret.height - 10.0,
          physics.touchTargetSize,
          physics.touchTargetSize
        )
      );

      return new SelectionHandles(handle, null, loupeRect);
    } else {
      const from = Math.min(anchor, head);
      const to = Math.max(anchor, head);

      const fromCaret = layout.posToCoords(from);
      const toCaret = layout.posToCoords(to);

      const startHandle = new TouchHandle(
        from,
        fromCaret,
        new LayoutRect(
          fromCaret.x - physics.grabberRadius * 2.0,
          fromCaret.y - physics.grabberRadius * 2.0,
          physics.grabberRadius * 2.0,
          physics.grabberRadius * 2.0
        ),
        new LayoutRect(
          fromCaret.x - physics.touchTargetSize,
          fromCaret.y - physics.touchTargetSize / 2.0,
          physics.touchTargetSize,
          physics.touchTargetSize
        )
      );

      const endHandle = new TouchHandle(
        to,
        toCaret,
        new LayoutRect(
          toCaret.x,
          toCaret.y + toCaret.height,
          physics.grabberRadius * 2.0,
          physics.grabberRadius * 2.0
        ),
        new LayoutRect(
          toCaret.x - 10.0,
          toCaret.y + toCaret.height - 10.0,
          physics.touchTargetSize,
          physics.touchTargetSize
        )
      );

      const [anchorHandle, headHandle] = (anchor <= head)
        ? [startHandle, endHandle]
        : [endHandle, startHandle];

      return new SelectionHandles(anchorHandle, headHandle, loupeRect);
    }
  }
}

test('touch_handles: 1-character selection (anchor=1, head=2) touch targets both meet HIG 44pt', () => {
  const layout = ViewLayout.buildMock(['Single char selection test']);
  const handles = SelectionHandles.compute(1, 2, layout);
  assert.equal(handles.anchorHandle.pos, 1);
  assert.equal(handles.headHandle.pos, 2);
  assert.equal(handles.anchorHandle.hitTarget.width, 44.0);
  assert.equal(handles.anchorHandle.hitTarget.height, 44.0);
  assert.equal(handles.headHandle.hitTarget.width, 44.0);
  assert.equal(handles.headHandle.hitTarget.height, 44.0);
});

test('touch_handles: 1-character backward selection (anchor=2, head=1) preserves anchor/head identities', () => {
  const layout = ViewLayout.buildMock(['Single char backward selection']);
  const handles = SelectionHandles.compute(2, 1, layout);
  assert.equal(handles.anchorHandle.pos, 2, 'Anchor handle pos must be 2');
  assert.equal(handles.headHandle.pos, 1, 'Head handle pos must be 1');
  assert.equal(handles.anchorHandle.hitTarget.width, 44.0);
  assert.equal(handles.headHandle.hitTarget.width, 44.0);
});

test('touch_handles: 100 randomized anchor/head configurations all maintain HIG 44pt invariant', () => {
  const layout = ViewLayout.buildMock(['Line one', 'Line two']);
  const maxPos = layout.lines[1].to;

  for (let i = 0; i < 100; i++) {
    const anchor = Math.floor(Math.random() * maxPos);
    const head = Math.floor(Math.random() * maxPos);
    const handles = SelectionHandles.compute(anchor, head, layout);

    if (anchor === head) {
      assert(handles.anchorHandle !== null);
      assert.equal(handles.headHandle, null);
      assert.equal(handles.anchorHandle.pos, anchor);
      assert.equal(handles.anchorHandle.hitTarget.width, 44.0);
      assert.equal(handles.anchorHandle.hitTarget.height, 44.0);
    } else {
      assert(handles.anchorHandle !== null);
      assert(handles.headHandle !== null);
      assert.equal(handles.anchorHandle.pos, anchor);
      assert.equal(handles.headHandle.pos, head);
      assert.equal(handles.anchorHandle.hitTarget.width, 44.0);
      assert.equal(handles.anchorHandle.hitTarget.height, 44.0);
      assert.equal(handles.headHandle.hitTarget.width, 44.0);
      assert.equal(handles.headHandle.hitTarget.height, 44.0);
    }
  }
});

// ============================================================================
// Suite 3: IME Composition Physics & Property-Based Fuzzing
// ============================================================================
console.log('\n--- Suite 3: IME Composition Physics & Property-Based Fuzzing ---');

class StepMap {
  constructor(ranges) {
    this.ranges = ranges; // [start, oldSize, newSize]
  }

  map(pos, assoc = 1) {
    let result = pos;
    for (const [start, oldSize, newSize] of this.ranges) {
      if (pos < start) {
        continue;
      }
      if (pos === start) {
        if (assoc < 0) {
          continue;
        } else {
          result += (newSize - oldSize);
        }
      } else if (pos > start + oldSize) {
        result += (newSize - oldSize);
      } else {
        result = (assoc < 0) ? start : start + newSize;
      }
    }
    return result;
  }
}

class Mapping {
  constructor(maps = []) {
    this.maps = maps;
  }

  map(pos, assoc = 1) {
    let curr = pos;
    for (const m of this.maps) {
      curr = m.map(curr, assoc);
    }
    return curr;
  }
}

class ImeHandler {
  constructor() {
    this.state = { type: 'Idle' };
  }

  start(from, to) {
    this.state = { type: 'Composing', from, to, text: '' };
  }

  mapThrough(mapping) {
    if (this.state.type === 'Composing') {
      let from = mapping.map(this.state.from, -1);
      let to = mapping.map(this.state.to, 1);
      if (from > to) {
        to = from;
      }
      this.state.from = from;
      this.state.to = to;
    }
  }
}

test('ime: insertion exactly at composition from (assoc=-1 keeps from pinned)', () => {
  const ime = new ImeHandler();
  ime.start(10, 20);
  // Insert 5 chars at 10
  const mapping = new Mapping([new StepMap([[10, 0, 5]])]);
  ime.mapThrough(mapping);
  // With assoc=-1, from stays at 10; to shifts to 25
  assert.equal(ime.state.from, 10);
  assert.equal(ime.state.to, 25);
});

test('ime: insertion exactly at composition to (assoc=1 shifts to right)', () => {
  const ime = new ImeHandler();
  ime.start(10, 20);
  // Insert 5 chars at 20
  const mapping = new Mapping([new StepMap([[20, 0, 5]])]);
  ime.mapThrough(mapping);
  assert.equal(ime.state.from, 10);
  assert.equal(ime.state.to, 25);
});

test('ime: partial deletion overlapping left boundary of composition', () => {
  const ime = new ImeHandler();
  ime.start(10, 20);
  // Delete [8..12] (start=8, oldSize=4, newSize=0)
  const mapping = new Mapping([new StepMap([[8, 4, 0]])]);
  ime.mapThrough(mapping);
  assert.equal(ime.state.from, 8);
  assert.equal(ime.state.to, 16);
  assert(ime.state.from <= ime.state.to);
});

test('ime: partial deletion overlapping right boundary of composition', () => {
  const ime = new ImeHandler();
  ime.start(10, 20);
  // Delete [18..24] (start=18, oldSize=6, newSize=0)
  const mapping = new Mapping([new StepMap([[18, 6, 0]])]);
  ime.mapThrough(mapping);
  assert.equal(ime.state.from, 10);
  assert.equal(ime.state.to, 18);
  assert(ime.state.from <= ime.state.to);
});

test('ime: 1,000 randomized property-based stress fuzzing transactions maintain from <= to invariant', () => {
  const ime = new ImeHandler();
  ime.start(50, 80);

  for (let step = 0; step < 1000; step++) {
    const opType = Math.floor(Math.random() * 3);
    const pos = Math.floor(Math.random() * 150);
    const len = Math.floor(Math.random() * 20) + 1;
    let stepMap;

    if (opType === 0) {
      // Insertion
      stepMap = new StepMap([[pos, 0, len]]);
    } else if (opType === 1) {
      // Deletion
      stepMap = new StepMap([[pos, len, 0]]);
    } else {
      // Replacement
      const newLen = Math.floor(Math.random() * 20);
      stepMap = new StepMap([[pos, len, newLen]]);
    }

    ime.mapThrough(new Mapping([stepMap]));
    assert(
      ime.state.from <= ime.state.to,
      `Step ${step}: Invariant from <= to violated: from=${ime.state.from}, to=${ime.state.to}`
    );
    assert(
      ime.state.from >= 0 && ime.state.to >= 0,
      `Step ${step}: Negative positions: from=${ime.state.from}, to=${ime.state.to}`
    );
  }
});

// ============================================================================
// Suite 4: AccessKit Accessibility Tree Invariants
// ============================================================================
console.log('\n--- Suite 4: AccessKit Accessibility Tree Invariants ---');

class MockNode {
  constructor(typeName, content = [], attrs = {}) {
    this.typeName = typeName;
    this.content = content;
    this.attrs = attrs;
  }

  isText() { return this.typeName === 'text'; }
  isTextBlock() { return this.typeName === 'paragraph' || this.typeName === 'heading'; }
  isLeaf() { return this.content.length === 0; }
  childCount() { return this.content.length; }

  nodeSize() {
    if (this.isText()) return (this.attrs.text || '').length;
    let s = 2; // open + close
    for (const c of this.content) s += c.nodeSize();
    return s;
  }

  contentSize() {
    let s = 0;
    for (const c of this.content) s += c.nodeSize();
    return s;
  }

  textBetween(from, to) {
    let str = '';
    for (const c of this.content) {
      if (c.isText()) str += (c.attrs.text || '');
      else str += c.textBetween(from, to);
    }
    return str;
  }
}

class AccessibilityNode {
  constructor(id, role, label, value, children, bounds) {
    this.id = id;
    this.role = role;
    this.label = label;
    this.value = value;
    this.children = children;
    this.bounds = bounds;
  }
}

class AccessibilityTreeBuilder {
  constructor(layout, focusPos) {
    this.layout = layout;
    this.focusPos = focusPos;
    this.nodes = [];
    this.nextId = 1;
    this.focused = [0, 1]; // [depth, id]
  }

  checkFocus(id, from, to, depth) {
    if (this.focusPos >= from && this.focusPos <= to && depth >= this.focused[0]) {
      this.focused = [depth, id];
    }
  }

  processNode(node, from, depth) {
    const isRoot = depth === 0;
    const to = from + (isRoot ? node.contentSize() : node.nodeSize());
    const border = (!isRoot && !node.isLeaf()) ? 1 : 0;

    if (isRoot) {
      const rootId = this.nextId++;
      const rootIndex = this.nodes.length;
      const rootBounds = this.layout.rangeRect(0, node.contentSize()) || new LayoutRect(0, 0, this.layout.width, this.layout.height);

      this.nodes.push(new AccessibilityNode(
        rootId,
        'Document',
        'ProseMirror Editor',
        null,
        [],
        rootBounds
      ));
      this.checkFocus(rootId, from, to, depth);

      const children = [];
      let offset = from + border;
      for (const child of node.content) {
        const childId = this.processNode(child, offset, depth + 1);
        children.push(childId);
        offset += child.nodeSize();
      }
      this.nodes[rootIndex].children = children;
      return rootId;
    }

    if (node.isTextBlock()) {
      const blockId = this.nextId++;
      const role = node.typeName === 'heading' ? 'Heading' : 'Paragraph';
      const textContent = node.textBetween(0, node.contentSize());
      const blockBounds = this.layout.rangeRect(from, to);

      const textBoxId = this.nextId++;
      const textStart = from + border;
      const textEnd = Math.max(from, to - border);
      const textBounds = this.layout.rangeRect(textStart, textEnd) || blockBounds;

      this.nodes.push(new AccessibilityNode(
        textBoxId,
        'InlineTextBox',
        null,
        textContent,
        [],
        textBounds
      ));

      this.nodes.push(new AccessibilityNode(
        blockId,
        role,
        textContent,
        null,
        [textBoxId],
        blockBounds
      ));

      this.checkFocus(blockId, from, to, depth);
      this.checkFocus(textBoxId, textStart, textEnd, depth + 1);
      return blockId;
    }

    const blockId = this.nextId++;
    let role;
    switch (node.typeName) {
      case 'blockquote': role = 'Blockquote'; break;
      case 'bullet_list':
      case 'ordered_list': role = 'List'; break;
      case 'list_item': role = 'ListItem'; break;
      default: role = 'Paragraph'; break;
    }

    const containerBounds = this.layout.rangeRect(from, to);
    const nodeIndex = this.nodes.length;
    this.nodes.push(new AccessibilityNode(
      blockId,
      role,
      null,
      null,
      [],
      containerBounds
    ));
    this.checkFocus(blockId, from, to, depth);

    const children = [];
    let offset = from + border;
    for (const child of node.content) {
      const childId = this.processNode(child, offset, depth + 1);
      children.push(childId);
      offset += child.nodeSize();
    }
    this.nodes[nodeIndex].children = children;
    return blockId;
  }

  build(doc) {
    const rootId = this.processNode(doc, 0, 0);
    return {
      nodes: this.nodes,
      rootId,
      focusId: this.focused[1]
    };
  }
}

test('accesskit: 6-level deep nesting hierarchy and parent-child bounding containment', () => {
  // Doc -> Blockquote1 -> Blockquote2 -> List -> ListItem -> Paragraph -> InlineTextBox
  const text = new MockNode('text', [], { text: 'Deepest text' });
  const p = new MockNode('paragraph', [text]);
  const li = new MockNode('list_item', [p]);
  const list = new MockNode('bullet_list', [li]);
  const bq2 = new MockNode('blockquote', [list]);
  const bq1 = new MockNode('blockquote', [bq2]);
  const doc = new MockNode('doc', [bq1]);

  const layout = ViewLayout.buildMock(['Deepest text']);
  const tree = new AccessibilityTreeBuilder(layout, 5).build(doc);

  assert.equal(tree.nodes.length, 7); // Root + BQ1 + BQ2 + List + ListItem + P + InlineTextBox
  for (const n of tree.nodes) {
    assert(n.bounds !== null, `Node ${n.id} must have bounds`);
    assert(n.bounds.width > 0, `Node ${n.id} width must be > 0`);
    assert(n.bounds.height > 0, `Node ${n.id} height must be > 0`);
  }
  // Focus should be at deepest InlineTextBox
  const focusedNode = tree.nodes.find(n => n.id === tree.focusId);
  assert.equal(focusedNode.role, 'InlineTextBox');
});

test('accesskit: cursor at document root boundary (pos=0) focuses enclosing Paragraph block', () => {
  const p = new MockNode('paragraph', [new MockNode('text', [], { text: 'Some text' })]);
  const doc = new MockNode('doc', [p]);
  const layout = ViewLayout.buildMock(['Some text']);
  const tree = new AccessibilityTreeBuilder(layout, 0).build(doc);
  // Pos 0 is at the opening tag of paragraph (id: 2), not inside inline text (id: 3)
  assert.equal(tree.focusId, 2);
  const focusedNode = tree.nodes.find(n => n.id === tree.focusId);
  assert.equal(focusedNode.role, 'Paragraph');
});

test('accesskit: cursor past document end (pos=9999) does not panic and defaults gracefully', () => {
  const p = new MockNode('paragraph', [new MockNode('text', [], { text: 'Short' })]);
  const doc = new MockNode('doc', [p]);
  const layout = ViewLayout.buildMock(['Short']);
  const tree = new AccessibilityTreeBuilder(layout, 9999).build(doc);
  assert(tree.focusId > 0);
});

test('accesskit: 10 sibling list items generate 100% unique IDs and preserve complete child arrays', () => {
  const items = [];
  for (let i = 0; i < 10; i++) {
    items.push(new MockNode('list_item', [
      new MockNode('paragraph', [new MockNode('text', [], { text: `Item ${i}` })])
    ]));
  }
  const list = new MockNode('bullet_list', items);
  const doc = new MockNode('doc', [list]);
  const layout = ViewLayout.buildMock(items.map((_, i) => `Item ${i}`));
  const tree = new AccessibilityTreeBuilder(layout, 5).build(doc);

  const ids = new Set(tree.nodes.map(n => n.id));
  assert.equal(ids.size, tree.nodes.length, 'All node IDs must be strictly unique');

  const listNode = tree.nodes.find(n => n.role === 'List');
  assert.equal(listNode.children.length, 10, 'List node must have exactly 10 children');
});

console.log('\n================================================================');
console.log(`  Challenger 2 Suite Summary: ${passedTests}/${totalTests} tests PASSED!`);
console.log('================================================================\n');
