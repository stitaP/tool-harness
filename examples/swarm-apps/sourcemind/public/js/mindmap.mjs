// Interactive HTML5 Canvas Mind Map with pan, zoom, and click-to-expand/collapse.

export function createMindMapRenderer(canvas, { onSelectNode } = {}) {
  const state = {
    root: null,
    collapsed: new Set(),
    offsetX: 30,
    offsetY: 0,
    dragging: false,
    lastX: 0,
    lastY: 0,
    moved: false,
    hitBoxes: [],
  };

  function layoutTree(root) {
    const nodes = [];
    const edges = [];
    const colWidth = 190;
    const rowHeight = 42;
    let nextRow = 0;

    function visit(node, depth, parentLayout = null) {
      const isCollapsed = state.collapsed.has(node.id);
      const children = !isCollapsed && Array.isArray(node.children) ? node.children : [];

      let y;
      if (children.length === 0) {
        y = nextRow * rowHeight;
        nextRow += 1;
      } else {
        const childLayouts = children.map((ch) => visit(ch, depth + 1, null));
        y = (childLayouts[0].y + childLayouts[childLayouts.length - 1].y) / 2;
      }

      const layout = {
        node,
        x: depth * colWidth,
        y,
        w: 158,
        h: 30,
        hasChildren: Array.isArray(node.children) && node.children.length > 0,
        collapsed: isCollapsed,
      };
      nodes.push(layout);
      if (parentLayout) {
        edges.push([parentLayout, layout]);
      }
      return layout;
    }

    // Two-pass so parent references exist cleanly.
    const mapById = new Map();
    function buildLayout(node, depth) {
      const isCollapsed = state.collapsed.has(node.id);
      const children = !isCollapsed && Array.isArray(node.children) ? node.children : [];
      let y;
      const childLayouts = [];
      if (children.length === 0) {
        y = nextRow * rowHeight;
        nextRow += 1;
      } else {
        for (const ch of children) {
          childLayouts.push(buildLayout(ch, depth + 1));
        }
        y = (childLayouts[0].y + childLayouts[childLayouts.length - 1].y) / 2;
      }
      const layout = {
        node,
        x: depth * colWidth,
        y,
        w: 158,
        h: 30,
        hasChildren: Array.isArray(node.children) && node.children.length > 0,
        collapsed: isCollapsed,
      };
      mapById.set(node.id, layout);
      nodes.push(layout);
      for (const cl of childLayouts) {
        edges.push([layout, cl]);
      }
      return layout;
    }

    if (root) buildLayout(root, 0);
    return { nodes, edges, totalHeight: nextRow * rowHeight };
  }

  function draw() {
    if (!canvas) return;
    const dpr = window.devicePixelRatio || 1;
    const rect = canvas.getBoundingClientRect();
    const width = Math.max(300, rect.width || canvas.width);
    const height = Math.max(240, rect.height || canvas.height);
    canvas.width = width * dpr;
    canvas.height = height * dpr;

    const ctx = canvas.getContext('2d');
    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, width, height);

    if (!state.root) return;
    const { nodes, edges } = layoutTree(state.root);
    state.hitBoxes = [];

    const baseY = height / 2 - (nodes[0]?.y ?? 0) + state.offsetY;

    // Edges
    ctx.strokeStyle = '#cbd5e1';
    ctx.lineWidth = 1.6;
    for (const [from, to] of edges) {
      const x1 = from.x + state.offsetX + from.w;
      const y1 = from.y + baseY;
      const x2 = to.x + state.offsetX;
      const y2 = to.y + baseY;
      const midX = (x1 + x2) / 2;
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.bezierCurveTo(midX, y1, midX, y2, x2, y2);
      ctx.stroke();
    }

    // Nodes
    const palette = {
      root: { fill: '#0F766E', stroke: '#0F766E', text: '#ffffff' },
      source: { fill: '#E6F4F1', stroke: '#0F766E', text: '#134E4A' },
      topic: { fill: '#FEF3C7', stroke: '#D97706', text: '#78350F' },
      fact: { fill: '#FFFFFF', stroke: '#CBD5E1', text: '#171A1F' },
    };

    for (const item of nodes) {
      const x = item.x + state.offsetX;
      const y = item.y + baseY - item.h / 2;
      const colors = palette[item.node.kind] || palette.fact;

      ctx.fillStyle = colors.fill;
      ctx.strokeStyle = colors.stroke;
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.roundRect(x, y, item.w, item.h, 7);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = colors.text;
      ctx.font = '12px Inter, sans-serif';
      const label = String(item.node.label || '');
      const clipped = label.length > 20 ? `${label.slice(0, 19)}…` : label;
      ctx.fillText(clipped, x + 8, y + 19);

      if (item.hasChildren) {
        ctx.fillStyle = colors.stroke;
        ctx.font = 'bold 11px Inter, sans-serif';
        ctx.fillText(item.collapsed ? '+' : '−', x + item.w - 14, y + 19);
      }

      state.hitBoxes.push({ x, y, w: item.w, h: item.h, item });
    }
  }

  canvas.addEventListener('pointerdown', (e) => {
    state.dragging = true;
    state.moved = false;
    state.lastX = e.clientX;
    state.lastY = e.clientY;
  });

  window.addEventListener('pointermove', (e) => {
    if (!state.dragging) return;
    const dx = e.clientX - state.lastX;
    const dy = e.clientY - state.lastY;
    if (Math.abs(dx) > 3 || Math.abs(dy) > 3) state.moved = true;
    state.offsetX += dx;
    state.offsetY += dy;
    state.lastX = e.clientX;
    state.lastY = e.clientY;
    draw();
  });

  window.addEventListener('pointerup', (e) => {
    if (!state.dragging) return;
    state.dragging = false;
    if (!state.moved) {
      const rect = canvas.getBoundingClientRect();
      const px = e.clientX - rect.left;
      const py = e.clientY - rect.top;
      const hit = state.hitBoxes.find((b) => px >= b.x && px <= b.x + b.w && py >= b.y && py <= b.y + b.h);
      if (hit) {
        if (hit.item.hasChildren) {
          if (state.collapsed.has(hit.item.node.id)) state.collapsed.delete(hit.item.node.id);
          else state.collapsed.add(hit.item.node.id);
          draw();
        }
        onSelectNode?.(hit.item.node);
      }
    }
  });

  return {
    setRoot(root) {
      state.root = root;
      state.collapsed.clear();
      state.offsetX = 24;
      state.offsetY = 0;
      draw();
    },
    resetView() {
      state.offsetX = 24;
      state.offsetY = 0;
      draw();
    },
    redraw: draw,
  };
}
