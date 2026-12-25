// US0293: Layer list with selection, visibility and lock controls.
// NO REUSE: the GridSight toolbar only shares workbooks and has no layer UI.

export class LayerPanel {
  constructor(container, editor) {
    this.container = container;
    this.editor = editor;
    this.unsubscribe = editor.subscribe(() => this.render());
  }

  render() {
    this.container.replaceChildren();
    for (const layer of [...this.editor.layers].sort((a, b) => b.zIndex - a.zIndex)) {
      const item = this.container.ownerDocument.createElement('li');
      item.className = 'layer-item';
      item.dataset.layerId = layer.id;
      item.dataset.zIndex = String(layer.zIndex);
      if (layer.id === this.editor.selectedId) item.classList.add('selected');

      const select = this.container.ownerDocument.createElement('button');
      select.type = 'button';
      select.className = 'layer-select';
      select.textContent = `Box ${layer.zIndex + 1}`;
      select.setAttribute('aria-label', `Select box ${layer.zIndex + 1}`);
      select.addEventListener('click', () => this.editor.selectLayer(layer.id));

      const visibility = this.makeToggle(layer, 'visible', layer.visible ? 'Hide layer' : 'Show layer', layer.visible ? '◉' : '○');
      const lock = this.makeToggle(layer, 'locked', layer.locked ? 'Unlock layer' : 'Lock layer', layer.locked ? '🔒' : '🔓');
      item.append(select, visibility, lock);
      this.container.append(item);
    }
  }

  makeToggle(layer, property, label, text) {
    const button = this.container.ownerDocument.createElement('button');
    button.type = 'button';
    button.className = `layer-${property}`;
    button.dataset.property = property;
    button.textContent = text;
    button.title = label;
    button.setAttribute('aria-label', label);
    button.setAttribute('aria-pressed', String(!layer[property]));
    button.addEventListener('click', () => this.editor.toggleLayer(layer.id, property));
    return button;
  }

  destroy() { this.unsubscribe?.(); }
}

export function createLayerPanel(container, editor) {
  return new LayerPanel(container, editor);
}
