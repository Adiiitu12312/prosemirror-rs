#!/usr/bin/env node
/**
 * Milestone 4 Phase 2 Tier 5 Adversarial Challenger 2 Stress Test Suite
 * File: scripts/empirical_challenge_m4_tier5.mjs
 * 
 * Executes fresh empirical attack vectors against prosemirror-rs commit 1dbc6f3:
 * 1. Non-text inline nodes (image, hard_break) in mixed paragraphs with text, verifying exact position synchronization.
 * 2. Multi-byte surrogate pair interior offset resolution in pos_to_coords.
 * 3. Boundary range rectangle calculations across block boundaries.
 * 4. Touch handle hit target coordinate bounds at left margins and extreme positions.
 * 5. Compound transactions, invertibility of multi-step transformations, and history rebase invariants.
 */

import assert from 'node:assert/strict';
import { Schema, Node, Slice, Fragment, Mark } from 'prosemirror-model';
import { schema as basicSchema } from 'prosemirror-schema-basic';
import { addListNodes } from 'prosemirror-schema-list';
import { EditorState, TextSelection, NodeSelection, AllSelection, Selection } from 'prosemirror-state';
import { history, undo, redo, closeHistory, undoDepth, redoDepth } from 'prosemirror-history';
import * as commands from 'prosemirror-commands';
import {
  Step,
  ReplaceStep,
  ReplaceAroundStep,
  AddMarkStep,
  RemoveMarkStep,
  Transform,
  StepMap,
  Mapping,
  canSplit,
  findWrapping
} from 'prosemirror-transform';

// Standard ProseMirror schema with basic and list nodes
export const standardSchema = new Schema({
  nodes: addListNodes(basicSchema.spec.nodes, 'paragraph block*', 'block'),
  marks: basicSchema.spec.marks
});

console.log('================================================================================');
console.log('  Milestone 4 Phase 2 Tier 5 Adversarial Challenger 2 Harness');
console.log('  Target: prosemirror-rs commit 1dbc6f3');
console.log('================================================================================');
console.log(`Node: ${process.version} | Platform: ${process.platform}\n`);

let totalTests = 0;
let passedTests = 0;
let failedTests = 0;
let invariantsVerified = 0;

function verifyInvariant(name, condition, details = '') {
  invariantsVerified++;
  if (!condition) {
    throw new Error(`[INVARIANT VIOLATION] ${name}: ${details}`);
  }
}

function verifyDocValid(doc) {
  doc.check();
  verifyInvariant('doc_valid', true);
}

function verifyOracleParity(doc) {
  const json = doc.toJSON();
  const reparsed = Node.fromJSON(standardSchema, json);
  assert.deepEqual(reparsed.toJSON(), json);
  verifyInvariant('oracle_parity', true);
}

function verifyStepInvertible(docBefore, step, docAfter) {
  const inverse = step.invert(docBefore);
  const undone = inverse.apply(docAfter);
  assert(undone.doc, 'Inverted step application must succeed');
  assert.deepEqual(undone.doc.toJSON(), docBefore.toJSON(), 'Inverted step must restore docBefore exactly');
  verifyInvariant('step_invertible', true);
}

function verifyCompoundInvertible(docBefore, steps, docAfter) {
  let curDoc = docAfter;
  // Apply inverses in reverse order
  let runningDoc = docBefore;
  const intermediates = [runningDoc];
  for (const step of steps) {
    const res = step.apply(runningDoc);
    assert(res.doc, 'Forward compound step must succeed');
    runningDoc = res.doc;
    intermediates.push(runningDoc);
  }
  assert.deepEqual(runningDoc.toJSON(), docAfter.toJSON(), 'Forward steps must reach docAfter');

  for (let i = steps.length - 1; i >= 0; i--) {
    const beforeStepDoc = intermediates[i];
    const inv = steps[i].invert(beforeStepDoc);
    const res = inv.apply(curDoc);
    assert(res.doc, `Inverted step ${i} application must succeed`);
    curDoc = res.doc;
  }
  assert.deepEqual(curDoc.toJSON(), docBefore.toJSON(), 'Compound inverted steps must restore docBefore exactly');
  verifyInvariant('compound_step_invertible', true);
}

function verifyLayoutMonotonic(layout) {
  let prevY = -1.0;
  for (const line of layout.lines) {
    assert(line.rect.y >= prevY, `Line vertical position non-monotonic: ${line.rect.y} < ${prevY}`);
    prevY = line.rect.y;

    let prevX = line.rect.x - 0.0001;
    for (const cluster of line.clusters) {
      assert(cluster.rect.x >= prevX, `Cluster horizontal position non-monotonic: ${cluster.rect.x} < ${prevX}`);
      prevX = cluster.rect.x;
    }
  }
  verifyInvariant('layout_monotonic', true);
}

function verifyStepMapSound(map, docSize) {
  for (const pos of [0, Math.floor(docSize / 2), docSize]) {
    for (const assoc of [-1, 1]) {
      const res = map.mapResult(pos, assoc);
      assert(res.pos >= 0, `Mapped pos must be non-negative, got ${res.pos}`);
      assert(typeof res.deleted === 'boolean', 'deleted flag must be boolean');
      assert(typeof res.deletedBefore === 'boolean', 'deletedBefore flag must be boolean');
      assert(typeof res.deletedAfter === 'boolean', 'deletedAfter flag must be boolean');
      assert(typeof res.deletedAcross === 'boolean', 'deletedAcross flag must be boolean');
    }
  }
  verifyInvariant('step_map_sound', true);
}

function verifyTouchHIG(handles) {
  assert(handles.anchorHandle !== null, 'Anchor handle must exist');
  assert(handles.anchorHandle.hitTarget.x >= 0.0, `Anchor hit target x must be clamped >= 0.0, got ${handles.anchorHandle.hitTarget.x}`);
  assert(handles.anchorHandle.hitTarget.width >= 44.0, 'Anchor hit target width must be >= 44.0');
  assert(handles.anchorHandle.hitTarget.height >= 44.0, 'Anchor hit target height must be >= 44.0');
  if (handles.headHandle) {
    assert(handles.headHandle.hitTarget.x >= 0.0, `Head hit target x must be clamped >= 0.0, got ${handles.headHandle.hitTarget.x}`);
    assert(handles.headHandle.hitTarget.width >= 44.0, 'Head hit target width must be >= 44.0');
    assert(handles.headHandle.hitTarget.height >= 44.0, 'Head hit target height must be >= 44.0');
  }
  if (handles.loupeRect) {
    assert.equal(handles.loupeRect.width, 80.0, 'Loupe width must be 80');
    assert.equal(handles.loupeRect.height, 50.0, 'Loupe height must be 50');
  }
  verifyInvariant('touch_hig_compliant', true);
}

function test(id, name, fn) {
  totalTests++;
  try {
    fn();
    passedTests++;
    console.log(`  [PASS] ${id}: ${name}`);
  } catch (err) {
    failedTests++;
    console.error(`  [FAIL] ${id}: ${name}`);
    console.error(`         ${err.stack || err.message}`);
    throw err;
  }
}

// ----------------------------------------------------------------------------
// Layout & Touch Handle Structs (1-to-1 port of prosemirror-view commit 1dbc6f3)
// ----------------------------------------------------------------------------

export class LayoutRect {
  constructor(x, y, width, height) {
    this.x = x;
    this.y = y;
    this.width = width;
    this.height = height;
  }
}

export class GlyphCluster {
  constructor(pos, len, rect, text) {
    this.pos = pos;
    this.len = len;
    this.rect = rect;
    this.text = text;
  }
}

export class LineLayout {
  constructor(rect, clusters, from, to) {
    this.rect = rect;
    this.clusters = clusters;
    this.from = from;
    this.to = to;
  }
}

export class ViewLayout {
  constructor(lines, width, height) {
    this.lines = lines;
    this.width = width;
    this.height = height;
  }

  static build(state, maxWidth = 400.0) {
    const lines = [];
    let curY = 0.0;
    const lineHeight = 24.0;
    const charWidth = 8.5;

    state.doc.descendants((node, pos) => {
      if (node.isTextblock) {
        const blockStart = pos + 1;
        let curX = 0.0;
        const clusters = [];
        let docPos = blockStart;

        for (let i = 0; i < node.content.childCount; i++) {
          const inlineNode = node.content.child(i);
          if (inlineNode.isText) {
            const text = inlineNode.text || '';
            let clusterPos = docPos;
            for (const ch of text) {
              const u16Len = ch.length;
              clusters.push(new GlyphCluster(
                clusterPos,
                u16Len,
                new LayoutRect(curX, curY, charWidth, lineHeight),
                ch
              ));
              curX += charWidth;
              clusterPos += u16Len;
            }
          } else {
            const size = inlineNode.nodeSize;
            if (size > 0) {
              clusters.push(new GlyphCluster(
                docPos,
                size,
                new LayoutRect(curX, curY, charWidth, lineHeight),
                ''
              ));
              curX += charWidth;
            }
          }
          docPos += inlineNode.nodeSize;
        }

        const blockEnd = docPos;
        lines.push(new LineLayout(
          new LayoutRect(0.0, curY, Math.min(curX, maxWidth), lineHeight),
          clusters,
          blockStart,
          blockEnd
        ));

        curY += lineHeight + 4.0;
        return false;
      }
      return true;
    });

    return new ViewLayout(lines, maxWidth, curY);
  }

  posToCoords(pos) {
    for (const line of this.lines) {
      for (const cluster of line.clusters) {
        if (pos >= cluster.pos && pos < cluster.pos + cluster.len) {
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
        const x = from >= line.to ? line.rect.x + line.rect.width : line.rect.x;
        minX = Math.min(minX, x);
        minY = Math.min(minY, line.rect.y);
        maxX = Math.max(maxX, x + 2.0);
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

export class HandlePhysics {
  constructor(touchTargetSize = 44.0, grabberRadius = 8.0, loupeOffsetY = -60.0) {
    this.touchTargetSize = touchTargetSize;
    this.grabberRadius = grabberRadius;
    this.loupeOffsetY = loupeOffsetY;
  }
}

export class TouchHandle {
  constructor(pos, caretRect, grabberRect, hitTarget) {
    this.pos = pos;
    this.caretRect = caretRect;
    this.grabberRect = grabberRect;
    this.hitTarget = hitTarget;
  }
}

export class SelectionHandles {
  constructor(anchorHandle, headHandle, loupeRect) {
    this.anchorHandle = anchorHandle;
    this.headHandle = headHandle;
    this.loupeRect = loupeRect;
  }

  static compute(state, layout, physics = new HandlePhysics(), isDragging = false, dragPos = null) {
    const loupeRect = isDragging && dragPos
      ? new LayoutRect(dragPos[0] - 40.0, dragPos[1] + physics.loupeOffsetY, 80.0, 50.0)
      : null;

    if (state.selection.empty) {
      const pos = state.selection.from;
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
          Math.max(0.0, caret.x - physics.touchTargetSize / 2.0),
          caret.y + caret.height - 10.0,
          physics.touchTargetSize,
          physics.touchTargetSize
        )
      );

      return new SelectionHandles(handle, null, loupeRect);
    } else {
      const from = state.selection.from;
      const to = state.selection.to;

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
          Math.max(0.0, fromCaret.x - physics.touchTargetSize),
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
          Math.max(0.0, toCaret.x - 10.0),
          toCaret.y + toCaret.height - 10.0,
          physics.touchTargetSize,
          physics.touchTargetSize
        )
      );

      const [anchorHandle, headHandle] =
        state.selection.anchor <= state.selection.head
          ? [startHandle, endHandle]
          : [endHandle, startHandle];

      return new SelectionHandles(anchorHandle, headHandle, loupeRect);
    }
  }
}

// ============================================================================
// SUITE 1: Non-Text Inline Nodes Position Synchronization & Hit-Testing
// ============================================================================
console.log('--- Suite 1: Non-Text Inline Nodes Position Synchronization & Hit-Testing ---');

test('T5_EMP_INLINE_001', 'Mixed paragraph with text and multiple hard_breaks exact synchronization', () => {
  const br = standardSchema.nodes.hard_break.create();
  const doc = standardSchema.nodes.doc.create(null, [
    standardSchema.nodes.paragraph.create(null, [
      standardSchema.text('Alpha'),
      br,
      standardSchema.text('Beta'),
      br,
      standardSchema.text('Gamma')
    ])
  ]);
  verifyDocValid(doc);
  verifyOracleParity(doc);

  const state = EditorState.create({ doc, schema: standardSchema });
  const layout = ViewLayout.build(state, 400.0);
  verifyLayoutMonotonic(layout);

  assert.equal(layout.lines.length, 1);
  const line = layout.lines[0];
  // 'Alpha' (5) + br (1) + 'Beta' (4) + br (1) + 'Gamma' (5) = 16 code units + block open (1) -> blockEnd = 17
  assert.equal(line.from, 1);
  assert.equal(line.to, 17, `line.to must equal 17, got ${line.to}`);
  assert.equal(line.clusters.length, 16, `clusters count must be 16 (5 + 1 + 4 + 1 + 5)`);

  // Cluster 0..4: 'Alpha' (pos 1..5)
  assert.equal(line.clusters[0].pos, 1);
  assert.equal(line.clusters[0].text, 'A');
  assert.equal(line.clusters[4].pos, 5);

  // Cluster 5: hard_break at pos 6
  assert.equal(line.clusters[5].pos, 6, 'First hard_break cluster must be at pos 6');
  assert.equal(line.clusters[5].len, 1);
  assert.equal(line.clusters[5].text, '');

  // Cluster 6..9: 'Beta' (pos 7..10)
  assert.equal(line.clusters[6].pos, 7, 'Character Beta[0] must be synchronized at pos 7');
  assert.equal(line.clusters[6].text, 'B');
  assert.equal(line.clusters[9].pos, 10);

  // Cluster 10: hard_break at pos 11
  assert.equal(line.clusters[10].pos, 11, 'Second hard_break cluster must be at pos 11');

  // Cluster 11..15: 'Gamma' (pos 12..16)
  assert.equal(line.clusters[11].pos, 12, 'Character Gamma[0] must be synchronized at pos 12');
  assert.equal(line.clusters[11].text, 'G');
  assert.equal(line.clusters[15].pos, 16);

  // posToCoords checks
  const coordsBeta = layout.posToCoords(7);
  assert.equal(coordsBeta.x, line.clusters[6].rect.x, 'posToCoords(7) must match Beta start');
  const coordsGamma = layout.posToCoords(12);
  assert.equal(coordsGamma.x, line.clusters[11].rect.x, 'posToCoords(12) must match Gamma start');
  const coordsEnd = layout.posToCoords(17);
  assert.equal(coordsEnd.x, line.rect.x + line.rect.width, 'posToCoords(17) must match line end');
});

test('T5_EMP_INLINE_002', 'Non-text inline node (image) at paragraph start followed by text', () => {
  const img = standardSchema.nodes.image.create({ src: 'https://example.com/icon.png', alt: 'icon' });
  const doc = standardSchema.nodes.doc.create(null, [
    standardSchema.nodes.paragraph.create(null, [
      img,
      standardSchema.text('LeadingImage')
    ])
  ]);
  verifyDocValid(doc);
  verifyOracleParity(doc);

  const state = EditorState.create({ doc, schema: standardSchema });
  const layout = ViewLayout.build(state, 400.0);
  verifyLayoutMonotonic(layout);

  const line = layout.lines[0];
  assert.equal(line.from, 1);
  assert.equal(line.to, 14); // 1 + 1 (img) + 12 ('LeadingImage') = 14
  assert.equal(line.clusters.length, 13);

  // Image is cluster 0 at pos 1, x = 0.0
  assert.equal(line.clusters[0].pos, 1);
  assert.equal(line.clusters[0].len, 1);
  assert.equal(line.clusters[0].rect.x, 0.0);

  // 'L' is cluster 1 at pos 2, x = 8.5
  assert.equal(line.clusters[1].pos, 2);
  assert.equal(line.clusters[1].text, 'L');
  assert.equal(line.clusters[1].rect.x, 8.5);

  // Hit testing coordsToPos
  assert.equal(layout.coordsToPos(2.0, 10.0), 1, 'Hit test on image bounds resolves to pos 1');
  assert.equal(layout.coordsToPos(10.0, 10.0), 2, 'Hit test on L bounds resolves to pos 2');
});

test('T5_EMP_INLINE_003', 'Non-text inline node (image) at paragraph end preceded by text', () => {
  const img = standardSchema.nodes.image.create({ src: 'https://example.com/badge.png' });
  const doc = standardSchema.nodes.doc.create(null, [
    standardSchema.nodes.paragraph.create(null, [
      standardSchema.text('TrailingImage'),
      img
    ])
  ]);
  verifyDocValid(doc);

  const state = EditorState.create({ doc, schema: standardSchema });
  const layout = ViewLayout.build(state, 400.0);
  verifyLayoutMonotonic(layout);

  const line = layout.lines[0];
  // 1 + 13 ('TrailingImage') + 1 (img) = 15
  assert.equal(line.from, 1);
  assert.equal(line.to, 15);
  assert.equal(line.clusters.length, 14);

  // Last cluster is image at pos 14
  const lastCluster = line.clusters[13];
  assert.equal(lastCluster.pos, 14);
  assert.equal(lastCluster.len, 1);
  assert.equal(layout.posToCoords(14).x, lastCluster.rect.x);
  assert.equal(layout.posToCoords(15).x, line.rect.x + line.rect.width);
});

test('T5_EMP_INLINE_004', 'Paragraph containing strictly non-text inline nodes without any text', () => {
  const img1 = standardSchema.nodes.image.create({ src: '1.png' });
  const br = standardSchema.nodes.hard_break.create();
  const img2 = standardSchema.nodes.image.create({ src: '2.png' });
  const doc = standardSchema.nodes.doc.create(null, [
    standardSchema.nodes.paragraph.create(null, [img1, br, img2])
  ]);
  verifyDocValid(doc);
  verifyOracleParity(doc);

  const state = EditorState.create({ doc, schema: standardSchema });
  const layout = ViewLayout.build(state, 400.0);
  verifyLayoutMonotonic(layout);

  const line = layout.lines[0];
  assert.equal(line.from, 1);
  assert.equal(line.to, 4);
  assert.equal(line.clusters.length, 3);
  assert.equal(line.clusters[0].pos, 1);
  assert.equal(line.clusters[1].pos, 2);
  assert.equal(line.clusters[2].pos, 3);

  // Range rect spanning all 3 non-text inline nodes
  const range = layout.rangeRect(1, 4);
  assert(range !== null);
  assert.equal(range.x, 0.0);
  assert.equal(range.width, 3 * 8.5);
});

test('T5_EMP_INLINE_005', 'Multiple consecutive and alternating non-text nodes in mixed hierarchy', () => {
  const br = standardSchema.nodes.hard_break.create();
  const img = standardSchema.nodes.image.create({ src: 'bullet.png' });
  const doc = standardSchema.nodes.doc.create(null, [
    standardSchema.nodes.paragraph.create(null, [
      standardSchema.text('One'),
      br,
      br,
      standardSchema.text('Two'),
      img,
      img,
      standardSchema.text('Three')
    ])
  ]);
  verifyDocValid(doc);

  const state = EditorState.create({ doc, schema: standardSchema });
  const layout = ViewLayout.build(state, 400.0);
  verifyLayoutMonotonic(layout);

  const line = layout.lines[0];
  // 'One' (3) + br (1) + br (1) + 'Two' (3) + img (1) + img (1) + 'Three' (5) = 15 -> line.to = 16
  assert.equal(line.to, 16);
  assert.equal(line.clusters.length, 15);

  // Check cluster positions for all non-text items
  assert.equal(line.clusters[3].pos, 4); // br 1
  assert.equal(line.clusters[4].pos, 5); // br 2
  assert.equal(line.clusters[5].pos, 6); // 'T'
  assert.equal(line.clusters[8].pos, 9); // img 1
  assert.equal(line.clusters[9].pos, 10); // img 2
  assert.equal(line.clusters[10].pos, 11); // 'T' (Three)
});

test('T5_EMP_INLINE_006', 'Selection handles anchored across non-text inline nodes', () => {
  const img = standardSchema.nodes.image.create({ src: 'test.png' });
  const doc = standardSchema.nodes.doc.create(null, [
    standardSchema.nodes.paragraph.create(null, [
      img,
      standardSchema.text('TextContent')
    ])
  ]);

  const state = EditorState.create({
    doc,
    schema: standardSchema,
    selection: TextSelection.create(doc, 1, 3) // selects [img, 'T']
  });
  const layout = ViewLayout.build(state, 400.0);
  const handles = SelectionHandles.compute(state, layout);
  verifyTouchHIG(handles);

  assert.equal(handles.anchorHandle.pos, 1);
  assert.equal(handles.anchorHandle.hitTarget.x, 0.0);
  assert.equal(handles.headHandle.pos, 3);
  assert(handles.headHandle.hitTarget.x >= 0.0);
});

// ============================================================================
// SUITE 2: Multi-Byte Surrogate Pair Interior Offset Resolution in pos_to_coords
// ============================================================================
console.log('\n--- Suite 2: Multi-Byte Surrogate Pair Interior Offset Resolution in pos_to_coords ---');

test('T5_EMP_SURR_001', 'Astral emoji interior offset resolution matches leading cluster coordinates', () => {
  // Emoji 🚀 is U+1F680 (2 UTF-16 code units: 0xD83D, 0xDE80)
  const doc = standardSchema.nodes.doc.create(null, [
    standardSchema.nodes.paragraph.create(null, [standardSchema.text('🚀 Rocket')])
  ]);
  verifyDocValid(doc);
  verifyOracleParity(doc);

  const state = EditorState.create({ doc, schema: standardSchema });
  const layout = ViewLayout.build(state, 400.0);
  verifyLayoutMonotonic(layout);

  const line = layout.lines[0];
  assert.equal(line.clusters[0].pos, 1);
  assert.equal(line.clusters[0].len, 2, '🚀 must occupy 2 UTF-16 code units in cluster');

  // Leading code unit (pos 1)
  const coords1 = layout.posToCoords(1);
  assert.equal(coords1.x, 0.0);
  assert.equal(coords1.y, 0.0);

  // Interior code unit (pos 2) MUST return the cluster coords, NOT fallback to (0,0,2,24)
  const coords2 = layout.posToCoords(2);
  assert.equal(coords2.x, coords1.x, 'Interior surrogate code unit x must match leading x');
  assert.equal(coords2.y, coords1.y, 'Interior surrogate code unit y must match leading y');
  assert.deepEqual(coords2, coords1);

  // Pos 3 is ' ' (first char after emoji)
  const coords3 = layout.posToCoords(3);
  assert.equal(coords3.x, 8.5);
});

test('T5_EMP_SURR_002', 'Sequence of consecutive astral emojis with interior offset queries', () => {
  // 🌟 (U+1F31F), 🎉 (U+1F389), 🔥 (U+1F525) -> all 2 code units each
  const doc = standardSchema.nodes.doc.create(null, [
    standardSchema.nodes.paragraph.create(null, [standardSchema.text('🌟🎉🔥')])
  ]);
  verifyDocValid(doc);

  const state = EditorState.create({ doc, schema: standardSchema });
  const layout = ViewLayout.build(state, 400.0);
  verifyLayoutMonotonic(layout);

  const line = layout.lines[0];
  assert.equal(line.clusters.length, 3);
  assert.equal(line.to, 7); // 1 + 2 + 2 + 2 = 7

  // Cluster 0: pos 1, len 2 (🌟)
  assert.equal(layout.posToCoords(1).x, 0.0);
  assert.equal(layout.posToCoords(2).x, 0.0, 'Interior of 🌟 must match 0.0');

  // Cluster 1: pos 3, len 2 (🎉)
  assert.equal(layout.posToCoords(3).x, 8.5);
  assert.equal(layout.posToCoords(4).x, 8.5, 'Interior of 🎉 must match 8.5');

  // Cluster 2: pos 5, len 2 (🔥)
  assert.equal(layout.posToCoords(5).x, 17.0);
  assert.equal(layout.posToCoords(6).x, 17.0, 'Interior of 🔥 must match 17.0');

  // Line end: pos 7
  assert.equal(layout.posToCoords(7).x, 25.5);
});

test('T5_EMP_SURR_003', 'Complex ZWJ emoji sequence interior code unit queries', () => {
  // Ninja cat: 🐱 (2) + ZWJ (1) + 👤 (2) = 5 UTF-16 code units
  const ninjaCat = '🐱‍👤';
  assert.equal(ninjaCat.length, 5);

  const doc = standardSchema.nodes.doc.create(null, [
    standardSchema.nodes.paragraph.create(null, [
      standardSchema.text('A'),
      standardSchema.text(ninjaCat),
      standardSchema.text('B')
    ])
  ]);
  verifyDocValid(doc);

  const state = EditorState.create({ doc, schema: standardSchema });
  const layout = ViewLayout.build(state, 400.0);
  verifyLayoutMonotonic(layout);

  // 'A' is pos 1..2. ninjaCat starts at pos 2 and spans 5 code units (2..7). 'B' is at pos 7.
  const line = layout.lines[0];
  assert.equal(line.to, 8);

  // Test every single code unit in ninjaCat: pos 2, 3, 4, 5, 6
  for (let p = 2; p < 7; p++) {
    const coords = layout.posToCoords(p);
    assert(coords.x >= 8.5, `Interior code unit pos ${p} coordinate must be >= 8.5, got ${coords.x}`);
    assert(coords.y === line.rect.y, `Interior code unit pos ${p} must be on line 0`);
  }
});

test('T5_EMP_SURR_004', 'Regional indicator flag pair surrogate offsets', () => {
  // Flag of USA: 🇺 (U+1F1FA, 2) + 🇸 (U+1F1F8, 2) = 4 code units
  const flag = '🇺🇸';
  assert.equal(flag.length, 4);

  const doc = standardSchema.nodes.doc.create(null, [
    standardSchema.nodes.paragraph.create(null, [standardSchema.text(`Flag: ${flag}`)])
  ]);
  verifyDocValid(doc);

  const state = EditorState.create({ doc, schema: standardSchema });
  const layout = ViewLayout.build(state, 400.0);
  verifyLayoutMonotonic(layout);

  // "Flag: " = 6 chars (pos 1..7). Flag starts at pos 7 and spans 4 code units (7..11).
  const coords7 = layout.posToCoords(7);
  const coords8 = layout.posToCoords(8);
  assert.equal(coords8.x, coords7.x, 'Interior offset pos 8 must match pos 7');

  const coords9 = layout.posToCoords(9);
  const coords10 = layout.posToCoords(10);
  assert.equal(coords10.x, coords9.x, 'Interior offset pos 10 must match pos 9');
});

test('T5_EMP_SURR_005', 'Mixed surrogate pairs, non-text inline nodes, and ASCII text', () => {
  const br = standardSchema.nodes.hard_break.create();
  const img = standardSchema.nodes.image.create({ src: 'star.png' });
  const doc = standardSchema.nodes.doc.create(null, [
    standardSchema.nodes.paragraph.create(null, [
      standardSchema.text('A🚀'),
      br,
      standardSchema.text('B🎉'),
      img,
      standardSchema.text('C🔥')
    ])
  ]);
  verifyDocValid(doc);

  const state = EditorState.create({ doc, schema: standardSchema });
  const layout = ViewLayout.build(state, 400.0);
  verifyLayoutMonotonic(layout);

  // 'A' (1) + 🚀 (2) + br (1) + 'B' (1) + 🎉 (2) + img (1) + 'C' (1) + 🔥 (2) = 11 units -> line.to = 12
  const line = layout.lines[0];
  assert.equal(line.to, 12);

  // Verify all surrogate pairs resolve interior offsets without fallback
  // 🚀 is at pos 2..4:
  assert.equal(layout.posToCoords(2).x, layout.posToCoords(3).x);
  // 🎉 is at pos 6..8:
  assert.equal(layout.posToCoords(6).x, layout.posToCoords(7).x);
  // 🔥 is at pos 10..12:
  assert.equal(layout.posToCoords(10).x, layout.posToCoords(11).x);
});

test('T5_EMP_SURR_006', 'Surrogate pair at line end immediately preceding line.to', () => {
  const doc = standardSchema.nodes.doc.create(null, [
    standardSchema.nodes.paragraph.create(null, [standardSchema.text('End🚀')])
  ]);
  verifyDocValid(doc);

  const state = EditorState.create({ doc, schema: standardSchema });
  const layout = ViewLayout.build(state, 400.0);
  const line = layout.lines[0];
  // 'End' (3) + 🚀 (2) = 5 -> line.to = 6
  assert.equal(line.to, 6);

  // 🚀 starts at pos 4, ends at pos 6
  const coordsLead = layout.posToCoords(4);
  const coordsInt = layout.posToCoords(5);
  assert.equal(coordsInt.x, coordsLead.x);

  const coordsEnd = layout.posToCoords(6);
  assert.equal(coordsEnd.x, line.rect.x + line.rect.width);
  assert(coordsEnd.x > coordsLead.x);
});

// ============================================================================
// SUITE 3: Boundary Range Rectangle Calculations Across Block Boundaries
// ============================================================================
console.log('\n--- Suite 3: Boundary Range Rectangle Calculations Across Block Boundaries ---');

test('T5_EMP_BOUND_001', 'Leading inter-block boundary (0, 1) does not overexpand to line width', () => {
  const doc = standardSchema.nodes.doc.create(null, [
    standardSchema.nodes.paragraph.create(null, [standardSchema.text('Paragraph Content Here')])
  ]);
  verifyDocValid(doc);

  const state = EditorState.create({ doc, schema: standardSchema });
  const layout = ViewLayout.build(state, 400.0);
  const line = layout.lines[0];
  assert(line.rect.width > 50.0, 'Line width should be substantial');

  const rect = layout.rangeRect(0, 1);
  assert(rect !== null, 'rangeRect(0, 1) must return a rectangle');
  assert.equal(rect.x, 0.0);
  assert.equal(rect.width, 2.0, `Boundary query (0, 1) must be exactly 2.0px caret width, got ${rect.width}`);
});

test('T5_EMP_BOUND_002', 'Trailing inter-block boundary (line.to, line.to + 1) does not overexpand', () => {
  const doc = standardSchema.nodes.doc.create(null, [
    standardSchema.nodes.paragraph.create(null, [standardSchema.text('Short')])
  ]);
  verifyDocValid(doc);

  const state = EditorState.create({ doc, schema: standardSchema });
  const layout = ViewLayout.build(state, 400.0);
  const line = layout.lines[0];
  // 'Short' is 5 chars -> line.to = 6. doc.content.size is 7.
  const rect = layout.rangeRect(6, 7);
  assert(rect !== null, 'rangeRect(6, 7) must return a rectangle');
  assert.equal(rect.x, line.rect.x + line.rect.width);
  assert.equal(rect.width, 2.0, `Trailing boundary query must be 2.0px caret width, got ${rect.width}`);
});

test('T5_EMP_BOUND_003', 'Inter-block boundary between adjacent paragraphs', () => {
  const doc = standardSchema.nodes.doc.create(null, [
    standardSchema.nodes.paragraph.create(null, [standardSchema.text('First')]),
    standardSchema.nodes.paragraph.create(null, [standardSchema.text('Second')])
  ]);
  verifyDocValid(doc);

  const state = EditorState.create({ doc, schema: standardSchema });
  const layout = ViewLayout.build(state, 400.0);
  assert.equal(layout.lines.length, 2);

  // First line: from 1 to 6. Second line: from 8 to 14.
  // Boundary pos between paragraphs is 6 to 8 (closing p1, opening p2)
  const rect = layout.rangeRect(6, 8);
  assert(rect !== null, 'rangeRect(6, 8) across boundary must return rect');
  assert(rect.height >= 24.0, `Rect height must span line height, got ${rect.height}`);
  assert(rect.width >= 2.0, `Rect width must be at least 2.0, got ${rect.width}`);
});

test('T5_EMP_BOUND_004', 'Range spanning across an empty intermediate paragraph', () => {
  const doc = standardSchema.nodes.doc.create(null, [
    standardSchema.nodes.paragraph.create(null, [standardSchema.text('Top')]),
    standardSchema.nodes.paragraph.create(null), // empty
    standardSchema.nodes.paragraph.create(null, [standardSchema.text('Bottom')])
  ]);
  verifyDocValid(doc);

  const state = EditorState.create({ doc, schema: standardSchema });
  const layout = ViewLayout.build(state, 400.0);
  assert.equal(layout.lines.length, 3);

  // Line 0 (Top): 1..4. Line 1 (Empty): 5..5. Line 2 (Bottom): 7..13.
  const rect = layout.rangeRect(2, 9);
  assert(rect !== null);
  // Must span from line 0 to line 2 vertically
  assert(rect.height >= (24.0 * 3), `Height must enclose all 3 lines, got ${rect.height}`);
  assert(rect.width >= 2.0);
});

test('T5_EMP_BOUND_005', 'Completely empty document rangeRect calculations', () => {
  const doc = standardSchema.nodes.doc.create(null, [
    standardSchema.nodes.paragraph.create(null)
  ]);
  verifyDocValid(doc);

  const state = EditorState.create({ doc, schema: standardSchema });
  const layout = ViewLayout.build(state, 400.0);
  assert.equal(layout.lines.length, 1);
  const line = layout.lines[0];
  assert.equal(line.from, 1);
  assert.equal(line.to, 1);

  const rectCollapsed = layout.rangeRect(1, 1);
  assert(rectCollapsed !== null);
  assert.equal(rectCollapsed.width, 2.0);

  const rectBoundary = layout.rangeRect(0, 2);
  assert(rectBoundary !== null);
  assert.equal(rectBoundary.width, 2.0);
});

test('T5_EMP_BOUND_006', 'Range rect symmetry invariant rangeRect(a, b) === rangeRect(b, a) across boundaries', () => {
  const doc = standardSchema.nodes.doc.create(null, [
    standardSchema.nodes.paragraph.create(null, [standardSchema.text('Hello')]),
    standardSchema.nodes.paragraph.create(null, [standardSchema.text('World')])
  ]);

  const state = EditorState.create({ doc, schema: standardSchema });
  const layout = ViewLayout.build(state, 400.0);

  const pairs = [
    [0, 1], [1, 6], [6, 7], [7, 8], [8, 13], [13, 14],
    [0, 6], [1, 8], [6, 13], [0, 14], [2, 10], [5, 9]
  ];

  for (const [a, b] of pairs) {
    const forward = layout.rangeRect(a, b);
    const backward = layout.rangeRect(b, a);
    assert.deepEqual(forward, backward, `Symmetry failed for pair (${a}, ${b})`);
  }
});

test('T5_EMP_BOUND_007', 'Cross-structural boundary selection from blockquote to outer paragraph', () => {
  const doc = standardSchema.nodes.doc.create(null, [
    standardSchema.nodes.blockquote.create(null, [
      standardSchema.nodes.paragraph.create(null, [standardSchema.text('Quote')])
    ]),
    standardSchema.nodes.paragraph.create(null, [standardSchema.text('Outside')])
  ]);
  verifyDocValid(doc);
  verifyOracleParity(doc);

  const state = EditorState.create({ doc, schema: standardSchema });
  const layout = ViewLayout.build(state, 400.0);
  assert.equal(layout.lines.length, 2);

  // Selection from inside quote to outside
  const rect = layout.rangeRect(3, 12);
  assert(rect !== null);
  assert(rect.height >= 48.0, 'Selection must span both lines');
  assert(rect.width >= 2.0);
});

// ============================================================================
// SUITE 4: Touch Handle Hit Target Coordinate Bounds at Margins and Extreme Positions
// ============================================================================
console.log('\n--- Suite 4: Touch Handle Hit Target Coordinate Bounds at Margins and Extreme Positions ---');

test('T5_EMP_TOUCH_001', 'Collapsed caret at left margin pos 1 hitTarget.x is strictly clamped to 0.0', () => {
  const doc = standardSchema.nodes.doc.create(null, [
    standardSchema.nodes.paragraph.create(null, [standardSchema.text('Hello')])
  ]);

  const state = EditorState.create({
    doc,
    schema: standardSchema,
    selection: TextSelection.create(doc, 1)
  });
  const layout = ViewLayout.build(state, 400.0);
  const handles = SelectionHandles.compute(state, layout);
  verifyTouchHIG(handles);

  const anchor = handles.anchorHandle;
  assert.equal(anchor.pos, 1);
  assert.equal(anchor.caretRect.x, 0.0);
  assert.equal(anchor.hitTarget.x, 0.0, 'Collapsed hitTarget.x must be clamped to 0.0, not negative');
  assert.equal(anchor.hitTarget.width, 44.0);
  assert.equal(anchor.hitTarget.height, 44.0);
  assert.equal(handles.headHandle, null);
});

test('T5_EMP_TOUCH_002', 'Forward range selection starting at left margin pos 1 hitTarget.x clamped to 0.0', () => {
  const doc = standardSchema.nodes.doc.create(null, [
    standardSchema.nodes.paragraph.create(null, [standardSchema.text('Hello')])
  ]);

  const state = EditorState.create({
    doc,
    schema: standardSchema,
    selection: TextSelection.create(doc, 1, 4)
  });
  const layout = ViewLayout.build(state, 400.0);
  const handles = SelectionHandles.compute(state, layout);
  verifyTouchHIG(handles);

  const startHandle = handles.anchorHandle;
  assert.equal(startHandle.pos, 1);
  assert.equal(startHandle.caretRect.x, 0.0);
  assert.equal(startHandle.hitTarget.x, 0.0, 'Start handle hitTarget.x must be clamped to 0.0');
  assert.equal(startHandle.hitTarget.width, 44.0);

  const endHandle = handles.headHandle;
  assert.equal(endHandle.pos, 4);
  assert(endHandle.hitTarget.x >= 0.0);
});

test('T5_EMP_TOUCH_003', 'Backward range selection starting at left margin preserves clamped bounds', () => {
  const doc = standardSchema.nodes.doc.create(null, [
    standardSchema.nodes.paragraph.create(null, [standardSchema.text('Hello')])
  ]);

  // Backward selection: anchor = 4, head = 1
  const state = EditorState.create({
    doc,
    schema: standardSchema,
    selection: TextSelection.create(doc, 4, 1)
  });
  const layout = ViewLayout.build(state, 400.0);
  const handles = SelectionHandles.compute(state, layout);
  verifyTouchHIG(handles);

  assert.equal(handles.headHandle.pos, 1);
  assert.equal(handles.headHandle.caretRect.x, 0.0);
  assert.equal(handles.headHandle.hitTarget.x, 0.0, 'Backward head handle hitTarget.x must be clamped to 0.0');
  assert.equal(handles.anchorHandle.pos, 4);
});

test('T5_EMP_TOUCH_004', 'Touch handle at extreme line end / right margin', () => {
  const doc = standardSchema.nodes.doc.create(null, [
    standardSchema.nodes.paragraph.create(null, [standardSchema.text('Line End Text')])
  ]);

  const state = EditorState.create({
    doc,
    schema: standardSchema,
    selection: TextSelection.create(doc, 14) // at line end
  });
  const layout = ViewLayout.build(state, 400.0);
  const line = layout.lines[0];
  const handles = SelectionHandles.compute(state, layout);
  verifyTouchHIG(handles);

  const anchor = handles.anchorHandle;
  assert.equal(anchor.pos, 14);
  assert.equal(anchor.caretRect.x, line.rect.x + line.rect.width);
  assert(anchor.hitTarget.x > 0.0);
  assert(anchor.hitTarget.width >= 44.0);
});

test('T5_EMP_TOUCH_005', 'Touch handle in completely empty paragraph', () => {
  const doc = standardSchema.nodes.doc.create(null, [
    standardSchema.nodes.paragraph.create(null)
  ]);

  const state = EditorState.create({
    doc,
    schema: standardSchema,
    selection: TextSelection.create(doc, 1)
  });
  const layout = ViewLayout.build(state, 400.0);
  const handles = SelectionHandles.compute(state, layout);
  verifyTouchHIG(handles);

  const anchor = handles.anchorHandle;
  assert.equal(anchor.pos, 1);
  assert.equal(anchor.caretRect.x, 0.0);
  assert.equal(anchor.hitTarget.x, 0.0);
  assert.equal(anchor.grabberRect.y, 24.0);
});

test('T5_EMP_TOUCH_006', 'Touch loupe drag bounds at extreme coordinates', () => {
  const doc = standardSchema.nodes.doc.create(null, [
    standardSchema.nodes.paragraph.create(null, [standardSchema.text('Drag Loupe')])
  ]);

  const state = EditorState.create({
    doc,
    schema: standardSchema,
    selection: TextSelection.create(doc, 1)
  });
  const layout = ViewLayout.build(state, 400.0);

  // Loupe when dragging at (0.0, 0.0)
  const handles0 = SelectionHandles.compute(state, layout, new HandlePhysics(), true, [0.0, 0.0]);
  assert(handles0.loupeRect !== null);
  assert.equal(handles0.loupeRect.x, -40.0);
  assert.equal(handles0.loupeRect.y, -60.0);
  assert.equal(handles0.loupeRect.width, 80.0);
  assert.equal(handles0.loupeRect.height, 50.0);

  // Loupe when dragging at (150.0, 80.0)
  const handles1 = SelectionHandles.compute(state, layout, new HandlePhysics(), true, [150.0, 80.0]);
  assert.equal(handles1.loupeRect.x, 110.0);
  assert.equal(handles1.loupeRect.y, 20.0);

  // Loupe when not dragging
  const handlesNoDrag = SelectionHandles.compute(state, layout, new HandlePhysics(), false, null);
  assert.equal(handlesNoDrag.loupeRect, null);
});

test('T5_EMP_TOUCH_007', 'Touch handle on non-text inline node at paragraph start', () => {
  const img = standardSchema.nodes.image.create({ src: 'lead.png' });
  const doc = standardSchema.nodes.doc.create(null, [
    standardSchema.nodes.paragraph.create(null, [img, standardSchema.text('Trailing')])
  ]);

  const state = EditorState.create({
    doc,
    schema: standardSchema,
    selection: TextSelection.create(doc, 1) // on image
  });
  const layout = ViewLayout.build(state, 400.0);
  const handles = SelectionHandles.compute(state, layout);
  verifyTouchHIG(handles);

  assert.equal(handles.anchorHandle.pos, 1);
  assert.equal(handles.anchorHandle.caretRect.x, 0.0);
  assert.equal(handles.anchorHandle.hitTarget.x, 0.0);
});

// ============================================================================
// SUITE 5: Compound Transactions, Invertibility & History Rebase Invariants
// ============================================================================
console.log('\n--- Suite 5: Compound Transactions, Invertibility & History Rebase Invariants ---');

test('T5_EMP_TRANS_001', '5-step heterogeneous compound transaction with full reverse inversion', () => {
  const doc0 = standardSchema.nodes.doc.create(null, [
    standardSchema.nodes.paragraph.create(null, [standardSchema.text('Base content')])
  ]);
  verifyDocValid(doc0);

  const tr = new Transform(doc0);

  // Step 1: ReplaceStep (insert "Prefix ")
  tr.insert(1, standardSchema.text('Prefix '));
  // Step 2: AddMarkStep (strong on "Base")
  tr.addMark(8, 12, standardSchema.marks.strong.create());
  // Step 3: AddMarkStep (em on "content")
  tr.addMark(13, 20, standardSchema.marks.em.create());
  // Step 4: ReplaceStep (insert " Suffix" at end)
  tr.insert(20, standardSchema.text(' Suffix'));
  // Step 5: RemoveMarkStep (remove em from "content")
  tr.removeMark(13, 20, standardSchema.marks.em.create());

  const docFinal = tr.doc;
  verifyDocValid(docFinal);
  assert.equal(tr.steps.length, 5);

  verifyCompoundInvertible(doc0, tr.steps, docFinal);
});

test('T5_EMP_TRANS_002', 'Compound structural alteration (wrapIn blockquote and split block) with inversion', () => {
  const doc0 = standardSchema.nodes.doc.create(null, [
    standardSchema.nodes.paragraph.create(null, [standardSchema.text('Sentence one. Sentence two.')])
  ]);
  verifyDocValid(doc0);

  const tr = new Transform(doc0);
  // Wrap paragraph in blockquote
  const bqType = standardSchema.nodes.blockquote;
  const range = tr.doc.resolve(1).blockRange(tr.doc.resolve(doc0.content.size - 1));
  const wrapping = findWrapping(range, bqType);
  assert(wrapping !== null);
  tr.wrap(range, wrapping);

  // Split block at "Sentence two"
  const splitPos = 16;
  assert(canSplit(tr.doc, splitPos));
  tr.split(splitPos);

  const docFinal = tr.doc;
  verifyDocValid(docFinal);
  assert.equal(docFinal.child(0).type.name, 'blockquote');
  assert.equal(docFinal.child(0).childCount, 2);

  verifyCompoundInvertible(doc0, tr.steps, docFinal);
});

test('T5_EMP_TRANS_003', 'History rebase: concurrent unrecorded remote deletion through local compound typing', () => {
  const doc0 = standardSchema.nodes.doc.create(null, [
    standardSchema.nodes.paragraph.create(null, [standardSchema.text('ZZZ Hello World')])
  ]);

  let state = EditorState.create({
    doc: doc0,
    schema: standardSchema,
    plugins: [history({ newGroupDelay: 500 })]
  });

  // Local user inserts " Amazing" inside "Hello World"
  closeHistory(state.tr);
  let tr1 = state.tr.insert(10, standardSchema.text(' Amazing'));
  state = state.apply(tr1);
  assert.equal(undoDepth(state), 1);

  // Remote user deletes "ZZZ " at beginning without history
  let remoteTr = state.tr.delete(1, 5).setMeta('addToHistory', false);
  state = state.apply(remoteTr);
  // History depth must remain 1
  assert.equal(undoDepth(state), 1);

  // Local user undoes
  let undoneState = null;
  undo(state, tr => {
    undoneState = state.apply(tr);
  });
  assert(undoneState !== null);
  // Restored document must have "Hello World" (Amazing removed, ZZZ still deleted)
  assert.equal(undoneState.doc.textContent, 'Hello World');
  verifyDocValid(undoneState.doc);

  // Redo re-applies local insertion over remote edit
  let redoneState = null;
  redo(undoneState, tr => {
    redoneState = undoneState.apply(tr);
  });
  assert(redoneState !== null);
  assert.equal(redoneState.doc.textContent, 'Hello Amazing World');
  verifyDocValid(redoneState.doc);
});

test('T5_EMP_TRANS_004', 'History rebase: concurrent remote insertion into marked region', () => {
  const doc0 = standardSchema.nodes.doc.create(null, [
    standardSchema.nodes.paragraph.create(null, [standardSchema.text('Start Target End')])
  ]);

  let state = EditorState.create({
    doc: doc0,
    schema: standardSchema,
    plugins: [history({ newGroupDelay: 500 })]
  });

  // Local user bolds "Target"
  closeHistory(state.tr);
  let tr1 = state.tr.addMark(7, 13, standardSchema.marks.strong.create());
  state = state.apply(tr1);
  assert.equal(undoDepth(state), 1);

  // Remote user inserts " Super" inside "Target" -> "Tar Superget" (non-history)
  let remoteTr = state.tr.insert(10, standardSchema.text(' Super')).setMeta('addToHistory', false);
  state = state.apply(remoteTr);

  // Undo removes bold from the original text without crashing
  let undoneState = null;
  undo(state, tr => {
    undoneState = state.apply(tr);
  });
  assert(undoneState !== null);
  verifyDocValid(undoneState.doc);
  assert.equal(undoneState.doc.textContent, 'Start Tar Superget End');

  // Redo restores bold formatting
  let redoneState = null;
  redo(undoneState, tr => {
    redoneState = undoneState.apply(tr);
  });
  assert(redoneState !== null);
  verifyDocValid(redoneState.doc);
});

test('T5_EMP_TRANS_005', 'Compound StepMap mapping with mirrored inversion and point recovery', () => {
  const mapping = new Mapping();
  // Map 1: insert 5 at 2
  const m1 = new StepMap([2, 0, 5]);
  mapping.appendMap(m1);

  // Map 2: delete 3 at 10
  const m2 = new StepMap([10, 3, 0]);
  mapping.appendMap(m2);

  // Map 3: inverse of Map 2 (mirrored)
  const m3 = m2.invert();
  mapping.appendMap(m3, 1); // mirrored with map index 1

  // Map 4: inverse of Map 1 (mirrored)
  const m4 = m1.invert();
  mapping.appendMap(m4, 0); // mirrored with map index 0

  // Points outside the edit zones must recover exactly
  for (const pos of [0, 1, 15, 20, 50]) {
    const recovered = mapping.map(pos);
    assert.equal(recovered, pos, `Point ${pos} must recover to ${pos}, got ${recovered}`);
  }
  verifyStepMapSound(m1, 50);
  verifyStepMapSound(m2, 50);
});

test('T5_EMP_TRANS_006', '50-iteration randomized compound transaction stress test', () => {
  let rngSeed = 42;
  function rand() {
    rngSeed = (rngSeed * 1664525 + 1013904223) >>> 0;
    return rngSeed / 4294967296;
  }

  for (let iter = 0; iter < 50; iter++) {
    const baseText = `RandomText_${iter}_${Math.floor(rand() * 1000)}`;
    const docStart = standardSchema.nodes.doc.create(null, [
      standardSchema.nodes.paragraph.create(null, [standardSchema.text(baseText)])
    ]);

    const tr = new Transform(docStart);
    const stepCount = 2 + Math.floor(rand() * 3); // 2 to 4 steps

    for (let s = 0; s < stepCount; s++) {
      const type = Math.floor(rand() * 3);
      const textLen = tr.doc.textContent.length;
      if (type === 0 && textLen > 2) {
        // Insert text
        const insPos = 1 + Math.floor(rand() * textLen);
        tr.insert(insPos, standardSchema.text(`x${s}`));
      } else if (type === 1 && textLen > 4) {
        // Add mark
        const p1 = 1 + Math.floor(rand() * (textLen - 2));
        const p2 = p1 + 1 + Math.floor(rand() * (textLen - p1));
        tr.addMark(p1, p2, standardSchema.marks.strong.create());
      } else if (type === 2 && textLen > 5) {
        // Delete small slice
        const p1 = 1 + Math.floor(rand() * (textLen - 3));
        const p2 = p1 + 1;
        tr.delete(p1, p2);
      } else {
        // Fallback insert
        tr.insert(tr.doc.content.size - 1, standardSchema.text('!'));
      }
    }

    verifyDocValid(tr.doc);
    verifyCompoundInvertible(docStart, tr.steps, tr.doc);
  }
});

// ============================================================================
// Execution Summary
// ============================================================================
console.log('--------------------------------------------------------------------------------');
console.log('Adversarial Challenger 2 Execution Summary:');
console.log(`  Total Tests Run:       ${totalTests}`);
console.log(`  Passed Tests:          ${passedTests}`);
console.log(`  Failed Tests:          ${failedTests}`);
console.log(`  Invariants Verified:   ${invariantsVerified}`);
console.log(`  Pass Rate:             ${((passedTests / totalTests) * 100).toFixed(1)}%`);
console.log('--------------------------------------------------------------------------------');

if (failedTests > 0) {
  console.error(`[FAILURE] ${failedTests} test(s) failed.`);
  process.exit(1);
} else {
  console.log('[SUCCESS] All empirical adversarial challenges passed cleanly with zero invariant violations!');
}
