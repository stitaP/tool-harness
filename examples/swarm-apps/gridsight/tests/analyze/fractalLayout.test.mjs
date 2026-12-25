/**
 * Tests for fractal radial layout algorithm (US0072)
 */

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { computeFractalLayout } from '../../src/analyze/fractalLayout.mjs';

describe('computeFractalLayout', () => {
  /**
   * Test case: 3 correlations, 2 clusters, 1 outlier, 2 trends, 1 seasonality
   * Expected: 1 center + 5 type nodes + 9 insight nodes = 15 nodes
   */
  it('creates correct number of nodes for standard input', () => {
    const insights = {
      correlation: [
        { column: 'A', value: 0.8, insightRef: { type: 'cells', range: 'A1:A10' } },
        { column: 'B', value: 0.7, insightRef: { type: 'cells', range: 'B1:B10' } },
        { column: 'C', value: 0.6, insightRef: { type: 'cells', range: 'C1:C10' } },
      ],
      cluster: [
        { k: 2, silhouette: 0.8, insightRef: { type: 'chart', chartId: 'cluster-1' } },
        { k: 3, silhouette: 0.7, insightRef: { type: 'chart', chartId: 'cluster-2' } },
      ],
      outlier: [
        { rowIndex: 5, column: 'A', value: 100, insightRef: { type: 'cells', range: 'A6:A6' } },
      ],
      trend: [
        { column: 'A', slope: 0.5, insightRef: { type: 'chart', chartId: 'trend-1' } },
        { column: 'B', slope: -0.3, insightRef: { type: 'chart', chartId: 'trend-2' } },
      ],
      seasonality: [
        { period: 12, strength: 0.9, insightRef: { type: 'chart', chartId: 'seasonal-1' } },
      ],
    };

    const nodes = computeFractalLayout(insights);

    // 1 center + 5 type nodes + 9 insight nodes = 15 nodes
    assert.equal(nodes.length, 15, 'should have 15 nodes total');
  });

  /**
   * Test: center node at (0,0) with label 'Dataset'
   */
  it('places center node at origin with correct label', () => {
    const insights = {
      correlation: [{ column: 'A', value: 0.8, insightRef: { type: 'cells', range: 'A1:A10' } }],
    };

    const nodes = computeFractalLayout(insights);
    const centerNode = nodes.find(n => n.id === 'dataset-center');

    assert.ok(centerNode, 'center node should exist');
    assert.equal(centerNode.label, 'Dataset', 'center node label should be Dataset');
    assert.equal(centerNode.x, 0, 'center node x should be 0');
    assert.equal(centerNode.y, 0, 'center node y should be 0');
    assert.equal(centerNode.parentId, null, 'center node should have no parent');
    assert.equal(centerNode.expanded, true, 'center node should be expanded');
  });

  /**
   * Test: all type nodes at distance R1 ± 1 from center
   */
  it('places type nodes at ring 1 distance from center', () => {
    const insights = {
      correlation: [{ column: 'A', value: 0.8, insightRef: { type: 'cells', range: 'A1:A10' } }],
      cluster: [{ k: 2, silhouette: 0.8, insightRef: { type: 'chart', chartId: 'c1' } }],
      outlier: [{ rowIndex: 1, column: 'A', value: 100, insightRef: { type: 'cells', range: 'A2:A2' } }],
      trend: [{ column: 'A', slope: 0.5, insightRef: { type: 'chart', chartId: 't1' } }],
      seasonality: [{ period: 12, strength: 0.9, insightRef: { type: 'chart', chartId: 's1' } }],
    };

    const nodes = computeFractalLayout(insights);
    const centerNode = nodes.find(n => n.id === 'dataset-center');
    const typeNodes = nodes.filter(n => n.insightType === 'type');

    assert.equal(typeNodes.length, 5, 'should have 5 type nodes');

    for (const typeNode of typeNodes) {
      const dx = typeNode.x - centerNode.x;
      const dy = typeNode.y - centerNode.y;
      const distance = Math.sqrt(dx * dx + dy * dy);
      // R1 = 100, allow ±1 tolerance
      assert.ok(
        Math.abs(distance - 100) <= 1,
        `type node ${typeNode.id} should be at distance 100±1 from center, got ${distance}`
      );
    }
  });

  /**
   * Test: insight nodes at distance R2 from their parent type node
   */
  it('places insight nodes at ring 2 distance from parent type node', () => {
    const insights = {
      correlation: [
        { column: 'A', value: 0.8, insightRef: { type: 'cells', range: 'A1:A10' } },
        { column: 'B', value: 0.7, insightRef: { type: 'cells', range: 'B1:B10' } },
      ],
    };

    const nodes = computeFractalLayout(insights);
    const correlationTypeNode = nodes.find(n => n.id === 'type-correlation');
    const insightNodes = nodes.filter(n => n.insightType === 'correlation');

    assert.equal(insightNodes.length, 2, 'should have 2 correlation insight nodes');

    for (const insightNode of insightNodes) {
      const parentNode = nodes.find(n => n.id === insightNode.parentId);
      const dx = insightNode.x - parentNode.x;
      const dy = insightNode.y - parentNode.y;
      const distance = Math.sqrt(dx * dx + dy * dy);
      // R2 = 200, allow ±1 tolerance
      assert.ok(
        Math.abs(distance - 200) <= 1,
        `insight node ${insightNode.id} should be at distance 200±1 from parent, got ${distance}`
      );
    }
  });

  /**
   * Test: angular separation between siblings >= angularPadding
   */
  it('maintains angular separation between sibling nodes', () => {
    const insights = {
      correlation: [
        { column: 'A', value: 0.8, insightRef: { type: 'cells', range: 'A1:A10' } },
        { column: 'B', value: 0.7, insightRef: { type: 'cells', range: 'B1:B10' } },
        { column: 'C', value: 0.6, insightRef: { type: 'cells', range: 'C1:C10' } },
      ],
    };

    const nodes = computeFractalLayout(insights, { angularPadding: 0.1 });
    const typeNode = nodes.find(n => n.id === 'type-correlation');
    const insightNodes = nodes.filter(n => n.insightType === 'correlation');

    // Calculate angles between siblings
    const angles = insightNodes.map(n => {
      const dx = n.x - typeNode.x;
      const dy = n.y - typeNode.y;
      return Math.atan2(dy, dx);
    });

    // Check angular separation
    for (let i = 0; i < angles.length - 1; i++) {
      let diff = angles[i + 1] - angles[i];
      if (diff < 0) diff += 2 * Math.PI;
      assert.ok(
        diff >= 0.1,
        `angular separation between ${insightNodes[i].id} and ${insightNodes[i + 1].id} should be >= 0.1, got ${diff}`
      );
    }
  });

  /**
   * Test: overlap avoidance with many children
   */
  it('increases radius to avoid overlap when many children', () => {
    // Create many insights to trigger overlap avoidance
    const insights = {
      correlation: Array.from({ length: 10 }, (_, i) => ({
        column: `Col${i}`,
        value: 0.5 + i * 0.05,
        insightRef: { type: 'cells', range: `Col${i}1:Col${i}10` },
      })),
    };

    const nodes = computeFractalLayout(insights, { angularPadding: 0.5 });
    const typeNode = nodes.find(n => n.id === 'type-correlation');
    const insightNodes = nodes.filter(n => n.insightType === 'correlation');

    // Verify all insight nodes are placed
    assert.equal(insightNodes.length, 10, 'should have 10 correlation insight nodes');

    // Verify they don't overlap (distance between adjacent nodes > sum of radii)
    for (let i = 0; i < insightNodes.length; i++) {
      for (let j = i + 1; j < insightNodes.length; j++) {
        const dx = insightNodes[i].x - insightNodes[j].x;
        const dy = insightNodes[i].y - insightNodes[j].y;
        const distance = Math.sqrt(dx * dx + dy * dy);
        const minDist = insightNodes[i].radius + insightNodes[j].radius + 1;
        assert.ok(
          distance > minDist,
          `nodes ${insightNodes[i].id} and ${insightNodes[j].id} should not overlap, distance=${distance}`
        );
      }
    }
  });

  /**
   * Test: deterministic output for same input
   */
  it('produces deterministic output for same input', () => {
    const insights = {
      correlation: [{ column: 'A', value: 0.8, insightRef: { type: 'cells', range: 'A1:A10' } }],
      cluster: [{ k: 2, silhouette: 0.8, insightRef: { type: 'chart', chartId: 'c1' } }],
    };

    const nodes1 = computeFractalLayout(insights);
    const nodes2 = computeFractalLayout(insights);

    assert.equal(nodes1.length, nodes2.length, 'node counts should match');

    for (let i = 0; i < nodes1.length; i++) {
      assert.equal(nodes1[i].x, nodes2[i].x, `x coordinate for node ${i} should match`);
      assert.equal(nodes1[i].y, nodes2[i].y, `y coordinate for node ${i} should match`);
    }
  });

  /**
   * Test: each node includes insightRef from insights
   */
  it('includes insightRef from input insights', () => {
    const insights = {
      correlation: [
        { column: 'A', value: 0.8, insightRef: { type: 'cells', range: 'A1:A10' } },
      ],
      cluster: [
        { k: 2, silhouette: 0.8, insightRef: { type: 'chart', chartId: 'cluster-1' } },
      ],
    };

    const nodes = computeFractalLayout(insights);
    const correlationNode = nodes.find(n => n.insightType === 'correlation');
    const clusterNode = nodes.find(n => n.insightType === 'cluster');

    assert.ok(correlationNode, 'correlation node should exist');
    assert.ok(clusterNode, 'cluster node should exist');
    assert.deepEqual(
      correlationNode.insightRef,
      { type: 'cells', range: 'A1:A10' },
      'correlation node should have correct insightRef'
    );
    assert.deepEqual(
      clusterNode.insightRef,
      { type: 'chart', chartId: 'cluster-1' },
      'cluster node should have correct insightRef'
    );
  });

  /**
   * Test: tree links (parentId, children)
   */
  it('maintains correct tree structure with parentId and children', () => {
    const insights = {
      correlation: [
        { column: 'A', value: 0.8, insightRef: { type: 'cells', range: 'A1:A10' } },
      ],
    };

    const nodes = computeFractalLayout(insights);
    const centerNode = nodes.find(n => n.id === 'dataset-center');
    const typeNode = nodes.find(n => n.id === 'type-correlation');
    const insightNode = nodes.find(n => n.insightType === 'correlation');

    // Check center -> type relationship
    assert.equal(typeNode.parentId, centerNode.id, 'type node parent should be center');
    assert.ok(centerNode.children.includes(typeNode.id), 'center children should include type node');

    // Check type -> insight relationship
    assert.equal(insightNode.parentId, typeNode.id, 'insight node parent should be type node');
    assert.ok(typeNode.children.includes(insightNode.id), 'type node children should include insight node');
  });

  /**
   * Test: custom options are respected
   */
  it('respects custom options', () => {
    const insights = {
      correlation: [{ column: 'A', value: 0.8, insightRef: { type: 'cells', range: 'A1:A10' } }],
    };

    const customOptions = {
      ringRadii: [150, 250, 350],
      scaleFactor: 2.0,
      maxChildrenPerNode: 15,
      angularPadding: 0.2,
    };

    const nodes = computeFractalLayout(insights, customOptions);
    const typeNode = nodes.find(n => n.id === 'type-correlation');
    const centerNode = nodes.find(n => n.id === 'dataset-center');

    const dx = typeNode.x - centerNode.x;
    const dy = typeNode.y - centerNode.y;
    const distance = Math.sqrt(dx * dx + dy * dy);

    // Should use custom ringRadii[0] = 150
    assert.ok(
      Math.abs(distance - 150) <= 1,
      `type node should be at distance 150±1 with custom ringRadii, got ${distance}`
    );
  });

  /**
   * Test: empty insights
   */
  it('handles empty insights gracefully', () => {
    const insights = {};
    const nodes = computeFractalLayout(insights);

    // Should still have center node
    assert.equal(nodes.length, 1, 'should have only center node for empty insights');
    assert.equal(nodes[0].id, 'dataset-center', 'center node should exist');
  });

  /**
   * Test: ring 3 sub-insights
   */
  it('creates ring 3 sub-insights for cluster members', () => {
    const insights = {
      cluster: [
        {
          k: 2,
          silhouette: 0.8,
          insightRef: { type: 'chart', chartId: 'cluster-1' },
          members: [
            { rowIndex: 0, value: 10, insightRef: { type: 'cells', range: 'A1:A1' } },
            { rowIndex: 1, value: 20, insightRef: { type: 'cells', range: 'A2:A2' } },
          ],
        },
      ],
    };

    const nodes = computeFractalLayout(insights);
    const subNodes = nodes.filter(n => n.insightType === 'sub-insight');

    assert.equal(subNodes.length, 2, 'should have 2 sub-insight nodes');

    // Verify sub-nodes are at ring 3 distance from their parent
    const clusterNode = nodes.find(n => n.id === 'cluster-0');
    for (const subNode of subNodes) {
      const dx = subNode.x - clusterNode.x;
      const dy = subNode.y - clusterNode.y;
      const distance = Math.sqrt(dx * dx + dy * dy);
      // R3 = 300, allow ±1 tolerance
      assert.ok(
        Math.abs(distance - 300) <= 1,
        `sub-insight node ${subNode.id} should be at distance 300±1 from parent, got ${distance}`
      );
    }
  });
});