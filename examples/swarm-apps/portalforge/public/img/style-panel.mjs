// US0293: Stroke, fill and width controls for the selected layer.
// NO REUSE: GridSight's workbook toolbar is a share-link UI, not a style panel.

export class StylePanel {
  constructor(editor, options = {}) {
    const doc = options.document ?? globalThis.document;
    this.editor = editor;
    this.stroke = options.stroke ?? doc.getElementById('stroke-color');
    this.fill = options.fill ?? doc.getElementById('fill-color');
    this.width = options.width ?? doc.getElementById('stroke-width');
    this.stroke.addEventListener('input', () => this.apply('stroke', this.stroke.value));
    this.fill.addEventListener('input', () => this.apply('fill', this.fill.value));
    this.width.addEventListener('input', () => this.apply('width', Number(this.width.value)));
    this.unsubscribe = editor.subscribe(() => this.render());
  }

  apply(property, value) {
    this.editor.updateSelectedStyle({ [property]: value });
  }

  render() {
    const layer = this.editor.selectedLayer;
    for (const input of [this.stroke, this.fill, this.width]) input.disabled = !layer || layer.locked;
    if (!layer) return;
    this.stroke.value = layer.style.stroke;
    if (layer.style.fill !== 'transparent') this.fill.value = layer.style.fill;
    this.width.value = String(layer.style.width);
  }

  destroy() { this.unsubscribe?.(); }
}

export function createStylePanel(editor, options) {
  return new StylePanel(editor, options);
}
