import assert from 'node:assert/strict';

// ============================================================================
// Empirical Adversarial Stress Harness: Milestone 3 Gen2 Native View
// ============================================================================

console.log('================================================================');
console.log('  Milestone 3 Gen2 Comprehensive Adversarial Stress Suite');
console.log('================================================================');

let totalTests = 0;
let passedTests = 0;

function runTest(name, fn) {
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
// Layout Structs & Algorithm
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
// Section 1: Hit-Testing & Layout Geometry
// ============================================================================
console.log('\n--- Section 1: Hit-Testing & Layout Geometry ---');

runTest('coords_to_pos: negative Y clamps to line 0', () => {
  const layout = ViewLayout.buildMock(['Hello world', 'Second line of text']);
  assert.equal(layout.coordsToPos(10.0, -0.001), layout.coordsToPos(10.0, 0.0));
  assert.equal(layout.coordsToPos(10.0, -100.0), layout.coordsToPos(10.0, 0.0));
  assert.equal(layout.coordsToPos(10.0, -1e6), layout.coordsToPos(10.0, 0.0));
  const pos = layout.coordsToPos(10.0, -50.0);
  assert(pos >= layout.lines[0].from && pos <= layout.lines[0].to);
});

runTest('coords_to_pos: extreme positive Y clamps to last line', () => {
  const layout = ViewLayout.buildMock(['Line 1', 'Line 2', 'Line 3']);
  const lastLine = layout.lines[2];
  assert.equal(layout.coordsToPos(10.0, 1000.0), layout.coordsToPos(10.0, lastLine.rect.y + 10.0));
  assert.equal(layout.coordsToPos(10.0, 1e7), layout.coordsToPos(10.0, lastLine.rect.y + 10.0));
  const pos = layout.coordsToPos(10.0, 500.0);
  assert(pos >= lastLine.from && pos <= lastLine.to);
});

runTest('coords_to_pos: vertical gap partition resolves correctly without jumps', () => {
  const layout = ViewLayout.buildMock(['Line 1', 'Line 2']);
  const gapYValues = [24.0, 24.0001, 25.0, 26.5, 27.9999];
  for (const gy of gapYValues) {
    const pos = layout.coordsToPos(10.0, gy);
    assert(
      pos >= layout.lines[0].from && pos <= layout.lines[0].to,
      `Y=${gy} in gap must map to Line 0, got pos=${pos}`
    );
  }
  const posLine1 = layout.coordsToPos(10.0, 28.0);
  assert(
    posLine1 >= layout.lines[1].from && posLine1 <= layout.lines[1].to,
    `Y=28.0 must map to Line 1, got pos=${posLine1}`
  );
});

runTest('coords_to_pos: exact cluster midpoint and sub-pixel resolution', () => {
  const layout = ViewLayout.buildMock(['ABC']);
  const c0 = layout.lines[0].clusters[0];
  const c1 = layout.lines[0].clusters[1];
  assert.equal(layout.coordsToPos(4.24, 10.0), c0.pos);
  assert.equal(layout.coordsToPos(4.25, 10.0), c0.pos);
  assert.equal(layout.coordsToPos(4.26, 10.0), c1.pos);
});

runTest('coords_to_pos: horizontal bounds (-X and large +X)', () => {
  const layout = ViewLayout.buildMock(['Test paragraph']);
  assert.equal(layout.coordsToPos(-100.0, 10.0), layout.lines[0].from);
  assert.equal(layout.coordsToPos(1000.0, 10.0), layout.lines[0].to);
});

runTest('coords_to_pos: empty layout returns 0', () => {
  const emptyLayout = new ViewLayout([], 400.0, 0.0);
  assert.equal(emptyLayout.coordsToPos(10.0, 10.0), 0);
  assert.equal(emptyLayout.coordsToPos(-5.0, -5.0), 0);
});

runTest('coords_to_pos: empty block paragraph (zero clusters) safely returns line.to', () => {
  const emptyLine = new LineLayout(new LayoutRect(0.0, 0.0, 0.0, 24.0), [], 1, 1);
  const layout = new ViewLayout([emptyLine], 400.0, 28.0);
  assert.equal(layout.coordsToPos(50.0, 10.0), 1);
});

runTest('range_rect: reversed selections (from > to) normalize identically', () => {
  const layout = ViewLayout.buildMock(['First paragraph line', 'Second paragraph line']);
  const forward = layout.rangeRect(1, 10);
  const backward = layout.rangeRect(10, 1);
  assert.deepEqual(forward, backward);
});

runTest('range_rect: collapsed cursor (from == to) returns caret rect with width 2.0', () => {
  const layout = ViewLayout.buildMock(['Hello world']);
  const caret = layout.rangeRect(3, 3);
  assert(caret !== null);
  assert.equal(caret.width, 2.0);
  assert.equal(caret.height, 24.0);
  assert.equal(caret.x, layout.posToCoords(3).x);
  assert.equal(caret.y, layout.posToCoords(3).y);
});

runTest('range_rect: multi-line ranges span bounding box across lines', () => {
  const layout = ViewLayout.buildMock(['Line one text', 'Line two text', 'Line three text']);
  const rect = layout.rangeRect(1, 35);
  assert(rect !== null);
  assert.equal(rect.y, 0.0);
  assert(rect.height >= 48.0, `Multi-line range height ${rect.height} must be >= 48.0`);
  assert(rect.width >= 2.0);
});

runTest('range_rect: out-of-bounds ranges return null', () => {
  const layout = ViewLayout.buildMock(['Short doc']);
  assert.equal(layout.rangeRect(500, 600), null);
  assert.equal(layout.rangeRect(1000, 2000), null);
});

runTest('range_rect: partially out-of-bounds range bounds document properly', () => {
  const layout = ViewLayout.buildMock(['Single short line']);
  const rect = layout.rangeRect(1, 9999);
  assert(rect !== null);
  assert.equal(rect.y, 0.0);
  assert(rect.width >= 2.0);
});

runTest('range_rect: empty lines layout returns null', () => {
  const emptyLayout = new ViewLayout([], 400.0, 0.0);
  assert.equal(emptyLayout.rangeRect(0, 0), null);
  assert.equal(emptyLayout.rangeRect(1, 5), null);
});

// ============================================================================
// Section 2: Touch Handles & Apple HIG 44pt
// ============================================================================
console.log('\n--- Section 2: Touch Handles & Apple HIG 44pt ---');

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

runTest('touch_handles: collapsed cursor generates single handle with HIG 44pt', () => {
  const layout = ViewLayout.buildMock(['Hello world']);
  const handles = SelectionHandles.compute(3, 3, layout);
  assert(handles.anchorHandle !== null);
  assert.equal(handles.headHandle, null);
  assert.equal(handles.anchorHandle.hitTarget.width, 44.0);
  assert.equal(handles.anchorHandle.hitTarget.height, 44.0);
  assert.equal(handles.anchorHandle.pos, 3);
});

runTest('touch_handles: forward selection preserves anchor and head positions', () => {
  const layout = ViewLayout.buildMock(['Forward selection text']);
  const handles = SelectionHandles.compute(2, 10, layout);
  assert.equal(handles.anchorHandle.pos, 2);
  assert.equal(handles.headHandle.pos, 10);
  assert.equal(handles.anchorHandle.hitTarget.width, 44.0);
  assert.equal(handles.anchorHandle.hitTarget.height, 44.0);
  assert.equal(handles.headHandle.hitTarget.width, 44.0);
  assert.equal(handles.headHandle.hitTarget.height, 44.0);
});

runTest('touch_handles: backward selection (anchor > head) preserves anchor and head identity', () => {
  const layout = ViewLayout.buildMock(['Backward selection text']);
  const handles = SelectionHandles.compute(15, 4, layout);
  assert.equal(handles.anchorHandle.pos, 15, 'Anchor handle must stay at anchor pos 15');
  assert.equal(handles.headHandle.pos, 4, 'Head handle must stay at head pos 4');
  assert.equal(handles.anchorHandle.hitTarget.width, 44.0);
  assert.equal(handles.anchorHandle.hitTarget.height, 44.0);
  assert.equal(handles.headHandle.hitTarget.width, 44.0);
  assert.equal(handles.headHandle.hitTarget.height, 44.0);
});

runTest('touch_handles: touch target minimum 44pt holds across all selection configurations', () => {
  const layout = ViewLayout.buildMock(['Comprehensive touch target test']);
  const testPairs = [
    [1, 1], [0, 0], [1, 5], [5, 1], [10, 20], [20, 10]
  ];
  for (const [a, h] of testPairs) {
    const handles = SelectionHandles.compute(a, h, layout);
    if (handles.anchorHandle) {
      assert.equal(handles.anchorHandle.hitTarget.width, 44.0);
      assert.equal(handles.anchorHandle.hitTarget.height, 44.0);
    }
    if (handles.headHandle) {
      assert.equal(handles.headHandle.hitTarget.width, 44.0);
      assert.equal(handles.headHandle.hitTarget.height, 44.0);
    }
  }
});

runTest('touch_handles: dragging loupe deduplication across empty and range selections', () => {
  const layout = ViewLayout.buildMock(['Loupe test']);
  const h1 = SelectionHandles.compute(2, 2, layout, new HandlePhysics(), true, [100, 200]);
  assert.deepEqual(h1.loupeRect, new LayoutRect(60, 140, 80, 50));

  const h2 = SelectionHandles.compute(2, 8, layout, new HandlePhysics(), true, [100, 200]);
  assert.deepEqual(h2.loupeRect, new LayoutRect(60, 140, 80, 50));
});

runTest('touch_handles: dragging without dragPos produces None loupe', () => {
  const layout = ViewLayout.buildMock(['Loupe none']);
  const h = SelectionHandles.compute(2, 2, layout, new HandlePhysics(), true, null);
  assert.equal(h.loupeRect, null);
});

// ============================================================================
// Section 3: IME Composition Physics Challenge
// ============================================================================
console.log('\n--- Section 3: IME Composition Physics & map_through ---');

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

  update(text) {
    if (this.state.type === 'Composing') {
      this.state.to = this.state.from + text.length;
      this.state.text = text;
    }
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

runTest('ime: insertion before composition shifts from and to forward', () => {
  const ime = new ImeHandler();
  ime.start(10, 15);
  const mapping = new Mapping([new StepMap([[2, 0, 5]])]);
  ime.mapThrough(mapping);
  assert.equal(ime.state.from, 15);
  assert.equal(ime.state.to, 20);
});

runTest('ime: insertion after composition does not alter from and to', () => {
  const ime = new ImeHandler();
  ime.start(10, 15);
  const mapping = new Mapping([new StepMap([[25, 0, 10]])]);
  ime.mapThrough(mapping);
  assert.equal(ime.state.from, 10);
  assert.equal(ime.state.to, 15);
});

runTest('ime: insertion inside composition expands composition range', () => {
  const ime = new ImeHandler();
  ime.start(10, 15);
  const mapping = new Mapping([new StepMap([[12, 0, 3]])]);
  ime.mapThrough(mapping);
  assert.equal(ime.state.from, 10);
  assert.equal(ime.state.to, 18);
});

runTest('ime: deletion spanning entire composition collapses range cleanly', () => {
  const ime = new ImeHandler();
  ime.start(10, 15);
  const mapping = new Mapping([new StepMap([[5, 20, 0]])]);
  ime.mapThrough(mapping);
  assert.equal(ime.state.from, 5);
  assert.equal(ime.state.to, 5);
  assert(ime.state.from <= ime.state.to);
});

runTest('ime: deletion strictly before composition shifts range backward', () => {
  const ime = new ImeHandler();
  ime.start(20, 25);
  const mapping = new Mapping([new StepMap([[5, 10, 0]])]);
  ime.mapThrough(mapping);
  assert.equal(ime.state.from, 10);
  assert.equal(ime.state.to, 15);
});

runTest('ime: multiple consecutive external mutations commute correctly', () => {
  const ime = new ImeHandler();
  ime.start(10, 15);
  const mapping = new Mapping([
    new StepMap([[1, 0, 4]]),
    new StepMap([[5, 2, 0]])
  ]);
  ime.mapThrough(mapping);
  assert.equal(ime.state.from, 12);
  assert.equal(ime.state.to, 17);
});

runTest('ime: 50 randomized consecutive external transactions preserve from <= to invariant', () => {
  const ime = new ImeHandler();
  ime.start(100, 120);

  for (let round = 0; round < 50; round++) {
    const isInsert = round % 2 === 0;
    const pos = Math.floor(Math.random() * 200);
    const size = Math.floor(Math.random() * 15) + 1;
    const stepMap = isInsert
      ? new StepMap([[pos, 0, size]])
      : new StepMap([[pos, Math.min(size, 20), 0]]);
    ime.mapThrough(new Mapping([stepMap]));
    assert(ime.state.from <= ime.state.to, `Invariant from <= to failed: ${ime.state.from} > ${ime.state.to}`);
  }
});

// ============================================================================
// Section 4: AccessKit Accessibility Tree Challenge
// ============================================================================
console.log('\n--- Section 4: AccessKit Accessibility Tree Hierarchy & Focus ---');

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

runTest('accesskit: deeply nested containers generate complete hierarchical tree', () => {
  const textNode = new MockNode('text', [], { text: 'Deeply nested list item' });
  const pNode = new MockNode('paragraph', [textNode]);
  const liNode = new MockNode('list_item', [pNode]);
  const listNode = new MockNode('bullet_list', [liNode]);
  const quoteNode = new MockNode('blockquote', [listNode]);
  const docNode = new MockNode('doc', [quoteNode]);

  const layout = ViewLayout.buildMock(['Deeply nested list item']);
  const builder = new AccessibilityTreeBuilder(layout, 6);
  const tree = builder.build(docNode);

  assert.equal(tree.rootId, 1);
  const roles = tree.nodes.map(n => n.role);
  assert(roles.includes('Document'));
  assert(roles.includes('Blockquote'));
  assert(roles.includes('List'));
  assert(roles.includes('ListItem'));
  assert(roles.includes('Paragraph'));
  assert(roles.includes('InlineTextBox'));

  for (const node of tree.nodes) {
    assert(node.bounds !== null, `Node ${node.id} (${node.role}) must have bounds`);
    assert(node.bounds.width > 0);
    assert(node.bounds.height > 0);
  }
});

runTest('accesskit: focus_id accurately tracks deepest active text node', () => {
  const p1 = new MockNode('paragraph', [new MockNode('text', [], { text: 'First paragraph' })]);
  const p2 = new MockNode('paragraph', [new MockNode('text', [], { text: 'Second paragraph' })]);
  const doc = new MockNode('doc', [p1, p2]);

  const layout = ViewLayout.buildMock(['First paragraph', 'Second paragraph']);

  const tree1 = new AccessibilityTreeBuilder(layout, 2).build(doc);
  const node1 = tree1.nodes.find(n => n.id === tree1.focusId);
  assert.equal(node1.role, 'InlineTextBox');
  assert.equal(node1.value, 'First paragraph');

  const tree2 = new AccessibilityTreeBuilder(layout, 20).build(doc);
  const node2 = tree2.nodes.find(n => n.id === tree2.focusId);
  assert.equal(node2.role, 'InlineTextBox');
  assert.equal(node2.value, 'Second paragraph');
});

runTest('accesskit: empty document builds single Document root with valid bounds', () => {
  const emptyDoc = new MockNode('doc', []);
  const layout = new ViewLayout([], 400.0, 0.0);
  const tree = new AccessibilityTreeBuilder(layout, 0).build(emptyDoc);
  assert.equal(tree.rootId, 1);
  assert.equal(tree.focusId, 1);
  assert.equal(tree.nodes.length, 1);
  assert.equal(tree.nodes[0].role, 'Document');
  assert(tree.nodes[0].bounds !== null);
  assert.equal(tree.nodes[0].bounds.width, 400.0);
});

runTest('accesskit: multiple sibling lists preserve distinct children and unique IDs', () => {
  const makeList = (prefix) => new MockNode('bullet_list', [
    new MockNode('list_item', [
      new MockNode('paragraph', [new MockNode('text', [], { text: `${prefix} item` })])
    ])
  ]);
  const doc = new MockNode('doc', [makeList('List1'), makeList('List2')]);
  const layout = ViewLayout.buildMock(['List1 item', 'List2 item']);
  const tree = new AccessibilityTreeBuilder(layout, 5).build(doc);

  const ids = new Set(tree.nodes.map(n => n.id));
  assert.equal(ids.size, tree.nodes.length, 'All node IDs must be strictly unique');
});

console.log('\n================================================================');
console.log(`  Summary: ${passedTests}/${totalTests} empirical stress tests PASSED!`);
console.log('================================================================\n');
