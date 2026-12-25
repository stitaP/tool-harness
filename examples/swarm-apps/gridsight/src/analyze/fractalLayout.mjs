/**
 * Fractal radial layout algorithm for insight mind map (US0072).
 *
 * Computes a self-similar radial layout for insights:
 * - Center: dataset node
 * - Ring 1: insight-type nodes (correlation, cluster, outlier, trend, seasonality)
 * - Ring 2: specific insights of each type
 * - Ring 3: sub-insights (e.g., cluster members)
 *
 * @module src/analyze/fractalLayout.mjs
 */

/** Default options for computeFractalLayout */
const DEFAULT_OPTIONS = {
  ringRadii: [100, 200, 300],
  scaleFactor: 1.5,
  maxChildrenPerNode: 20,
  angularPadding: 0.1,
};

/**
 * Generate a unique ID for a node
 * @param {string} type - node type
 * @param {number} index - index within type
 * @returns {string}
 */
function generateId(type, index) {
  return `${type}-${index}`;
}

/**
 * Compute angular positions for nodes on a ring with collision avoidance
 * @param {number} count - number of nodes
 * @param {number} radius - ring radius
 * @param {number} angularPadding - minimum angular separation in radians
 * @param {number} nodeRadius - radius of each node for collision detection
 * @returns {Array<{angle: number, radius: number}>}
 */
function computeRingPositions(count, radius, angularPadding, nodeRadius = 10) {
  const positions = [];

  if (count === 0) return positions;

  // Calculate minimum angular separation needed
  const minAngle = angularPadding;

  // Check if we need to increase radius to avoid overlap
  let currentRadius = radius;
  let angleStep;

  while (true) {
    angleStep = (2 * Math.PI) / count;

    // Check if angular separation is sufficient
    if (angleStep >= minAngle) break;

    // Increase radius by factor 1.2
    currentRadius *= 1.2;
  }

  for (let i = 0; i < count; i++) {
    const angle = i * angleStep;
    positions.push({ angle, radius: currentRadius });
  }

  return positions;
}

/**
 * Convert polar coordinates to Cartesian
 * @param {number} angle - angle in radians
 * @param {number} radius - distance from origin
 * @returns {{x: number, y: number}}
 */
function polarToCartesian(angle, radius) {
  return {
    x: radius * Math.cos(angle),
    y: radius * Math.sin(angle),
  };
}

/**
 * Compute fractal radial layout for insights
 *
 * @param {Object} insights - insights object from computeInsights
 * @param {Object} [options] - layout options
 * @param {number[]} [options.ringRadii=[100,200,300]] - radii for rings 1, 2, 3
 * @param {number} [options.scaleFactor=1.5] - scale factor for child rings
 * @param {number} [options.maxChildrenPerNode=20] - max children per parent
 * @param {number} [options.angularPadding=0.1] - minimum angular separation in radians
 * @returns {Array} flat array of positioned nodes
 */
export function computeFractalLayout(insights, options = {}) {
  const opts = { ...DEFAULT_OPTIONS, ...options };
  const { ringRadii, scaleFactor, maxChildrenPerNode, angularPadding } = opts;

  const nodes = [];
  const nodeIdMap = new Map(); // For tracking parent-child relationships

  // Create center node (dataset)
  const centerId = 'dataset-center';
  const centerNode = {
    id: centerId,
    label: 'Dataset',
    x: 0,
    y: 0,
    radius: 15,
    children: [],
    parentId: null,
    insightType: 'dataset',
    insightRef: null,
    expanded: true,
  };
  nodes.push(centerNode);
  nodeIdMap.set(centerId, centerNode);

  // Accept both computeInsights' plural keys and the singular public input form.
  const insightTypes = ['correlation', 'cluster', 'outlier', 'trend', 'seasonality'];
  const insightKey = (type) => Array.isArray(insights[type]) ? type : `${type}s`;

  // Map plural insight type keys to singular for node insightType
  const typeMap = { correlations: 'correlation', clusters: 'cluster', outliers: 'outlier', trends: 'trend', seasonality: 'seasonality' };

  /**
   * Read the insight list for a type. computeInsights returns plural keys
   * (correlations, clusters, ...); callers may also pass the singular form
   * (correlation, cluster, ...). Both are accepted.
   * @param {string} type - plural insight type key
   * @returns {Array}
   */
  const insightsFor = (type) => {
    const plural = insights[type];
    if (Array.isArray(plural) && plural.length > 0) return plural;
    const singular = insights[typeMap[type]];
    return Array.isArray(singular) ? singular : [];
  };

  // Ring 1: Create type nodes only for types that have insights
  const typeNodes = [];
  const ring1Radius = ringRadii[0];

  // Filter to only types that have insights
  const typesWithInsights = insightTypes.filter(type => (insights[insightKey(type)] || []).length > 0);

  const ring1Positions = computeRingPositions(
    typesWithInsights.length,
    ring1Radius,
    angularPadding,
    12
  );

  for (let i = 0; i < typesWithInsights.length; i++) {
    const type = typesWithInsights[i];
    const singularType = typeMap[type] || type;
    const pos = ring1Positions[i];
    const { x, y } = polarToCartesian(pos.angle, pos.radius);

    const typeNode = {
      id: `type-${singularType}`,
      label: ({ correlation: 'Correlations', cluster: 'Clusters', outlier: 'Outliers', trend: 'Trends', seasonality: 'Seasonality' })[type],
      x,
      y,
      radius: 12,
      children: [],
      parentId: centerId,
      insightType: 'type',
      insightRef: null,
      expanded: true,
    };
    nodes.push(typeNode);
    nodeIdMap.set(typeNode.id, typeNode);
    typeNodes.push({ type, node: typeNode, pos });
    centerNode.children.push(typeNode.id);
  }

  // Ring 2: Create insight nodes under each type
  for (const { type, node: typeNode } of typeNodes) {
    const insightsOfType = insights[insightKey(type)] || [];
    const limitedInsights = insightsOfType.slice(0, maxChildrenPerNode);

    if (limitedInsights.length === 0) continue;

    const ring2Radius = ringRadii[1];
    const ring2Positions = computeRingPositions(
      limitedInsights.length,
      ring2Radius,
      angularPadding,
      10
    );

    // Map plural insight type keys to singular for node insightType
    const singularType = typeMap[type] || type;

    for (let i = 0; i < limitedInsights.length; i++) {
      const insight = limitedInsights[i];
      const pos = ring2Positions[i];
      const { x, y } = polarToCartesian(pos.angle, pos.radius);

      const insightId = generateId(singularType, i);
      const insightNode = {
        id: insightId,
        label: insight.label || insight.column || `Insight ${i + 1}`,
        x: typeNode.x + x,
        y: typeNode.y + y,
        radius: 10,
        children: [],
        parentId: typeNode.id,
        insightType: singularType,
        insightRef: insight.insightRef || null,
        expanded: true,
      };
      nodes.push(insightNode);
      nodeIdMap.set(insightNode.id, insightNode);
      typeNode.children.push(insightNode.id);
    }
  }

  // Ring 3: Create sub-insight nodes (e.g., cluster members)
  for (const { type, node: typeNode } of typeNodes) {
    const insightsOfType = insights[insightKey(type)] || [];
    const limitedInsights = insightsOfType.slice(0, maxChildrenPerNode);
    const singularType = typeMap[type] || type;

    for (let i = 0; i < limitedInsights.length; i++) {
      const insight = limitedInsights[i];
      const insightId = generateId(singularType, i);
      const parentNode = nodeIdMap.get(insightId);

      if (!parentNode) continue;

      // Check for sub-insights (e.g., cluster members)
      const subInsights = insight.members || insight.subInsights || [];

      if (subInsights.length === 0) continue;

      const ring3Radius = ringRadii[2];
      const ring3Positions = computeRingPositions(
        subInsights.length,
        ring3Radius,
        angularPadding,
        8
      );

      for (let j = 0; j < subInsights.length; j++) {
        const subInsight = subInsights[j];
        const pos = ring3Positions[j];
        const { x, y } = polarToCartesian(pos.angle, pos.radius);

        const subId = `${insightId}-sub-${j}`;
        const subNode = {
          id: subId,
          label: subInsight.label || `Sub-insight ${j + 1}`,
          x: parentNode.x + x,
          y: parentNode.y + y,
          radius: 8,
          children: [],
          parentId: parentNode.id,
          insightType: 'sub-insight',
          insightRef: subInsight.insightRef || null,
          expanded: true,
        };
        nodes.push(subNode);
        parentNode.children.push(subNode.id);
      }
    }
  }

  return nodes;
}