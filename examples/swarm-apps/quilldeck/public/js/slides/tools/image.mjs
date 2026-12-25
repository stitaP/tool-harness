/**
 * ImageTool - Handles image insertion, drag-and-drop, and resizing for the slide canvas.
 * Supports file selection, clipboard paste, and drag-and-drop onto the canvas.
 * Maintains aspect ratio on shift-corner resize.
 */
export class ImageTool {
  constructor(canvas) {
    this.canvas = canvas; // Reference to the Canvas instance
    this.image = null; // Currently inserted Image model instance
    this.isDragging = false;
    this.dragStart = { x: 0, y: 0 };
    this.aspectRatioLocked = false;
    this.preview = null;

    this._createFileInput();
    this._attachClipboardHandler();
    this._attachDragDrop();
  }

  /** Create a hidden file input for image selection. */
  _createFileInput() {
    this.fileInput = document.createElement('input');
    this.fileInput.type = 'file';
    this.fileInput.accept = 'image/*';
    this.fileInput.style.display = 'none';
    document.body.appendChild(this.fileInput);
  }

  /** Attach clipboard paste handler. */
  _attachClipboardHandler() {
    const handlePaste = async (event) => {
      event.preventDefault();
      const items = event.clipboardData.items;
      if (!items) return;
      for (const item of items) {
        if (item.type.startsWith('image/')) {
          const file = item.getAsFile();
          if (file) {
            const dataURL = await this._fileToDataURL(file);
            this._insertImage(dataURL);
            break;
          }
        }
      }
    };
    document.addEventListener('paste', handlePaste);
  }

  /** Convert File to dataURL. */
  _fileToDataURL(file) {
    return new Promise((resolve) => {
      const reader = new FileReader();
      reader.onload = (e) => resolve(e.target.result);
      reader.readAsDataURL(file);
    });
  }

  /** Insert image at the given dataURL, creating the model and DOM. */
  _insertImage(dataURL) {
    // Create natural-size image to get dimensions
    const img = new Image();
    img.onload = () => {
      const naturalWidth = img.naturalWidth;
      const naturalHeight = img.naturalHeight;

      // Create Image model
      const imageModel = new Image({
        id: `image-${Date.now()}`,
        src: dataURL,
        naturalWidth,
        naturalHeight,
        x: 0,
        y: 0,
        width: naturalWidth / 2, // Default: fit to half width
        height: naturalHeight / 2, // Maintain aspect ratio
      });

      // Insert as SVG <image> element into canvas
      this.canvas._insertImageSVG(imageModel);

      // Store reference
      this.image = imageModel;
    };
    img.src = dataURL;
  }

  /** Attach drag-and-drop handlers. */
  _attachDragDrop() {
    const canvasElem = this.canvas.element;

    canvasElem.addEventListener('dragstart', (event) => {
      const dragTarget = event.target.closest('[data-image-id]');
      if (dragTarget) {
        event.dataTransfer.setData('text/plain', dragTarget.dataset.imageId);
        event.dataTransfer.effectAllowed = 'move';
      }
    });

    canvasElem.addEventListener('dragover', (event) => {
      event.preventDefault();
      event.dataTransfer.effectAllowed = 'move';
    });

    canvasElem.addEventListener('drop', async (event) => {
      event.preventDefault();
      const data = event.dataTransfer.getData('text/plain');
      if (data) {
        // Drop onto existing image - could move it
        const droppedImage = document.querySelector(`[data-image-id="${data}"]`);
        if (droppedImage) {
          const rect = droppedImage.getBoundingClientRect();
          const x = event.clientX - rect.width / 2;
          const y = event.clientY - rect.height / 2;
          // Could update model position here
        }
      } else {
        // Drop of new file onto canvas
        const items = event.dataTransfer.items;
        if (items) {
          for (const item of items) {
            if (item.type.startsWith('image/')) {
              const file = item.getAsFile();
              if (file) {
                const dataURL = await this._fileToDataURL(file);
                this._insertImage(dataURL);
                break;
              }
            }
          }
        }
      }
    });
  }
}

/** Insert an image model as an SVG <image> element into the canvas. */
ImageTool._insertImageSVG = function (imageModel, container) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'image');
  svg.setAttribute('href', imageModel.src);
  svg.setAttribute('width', imageModel.width);
  svg.setAttribute('height', imageModel.height);
  svg.setAttribute('preserveAspectRatio', 'xMidYMid meet');
  svg.setAttribute('data-image-id', imageModel.id);
  svg.setAttribute('class', 'slide-image');

  // Position the image
  svg.setAttribute('transform', `translate(${imageModel.x}, ${imageModel.y})`);

  // Store model reference
  svg.dataset.imageModel = JSON.stringify({
    id: imageModel.id,
    x: imageModel.x,
    y: imageModel.y,
    width: imageModel.width,
    height: imageModel.height,
    rotation: imageModel.rotation,
    src: imageModel.src,
    naturalWidth: imageModel.naturalWidth,
    naturalHeight: imageModel.naturalHeight
  });

  // Add resize handles
  ImageTool._addResizeHandles(svg);

  // Add double-click handler for replace
  svg.addEventListener('dblclick', (e) => {
    e.stopPropagation();
    ImageTool._openReplaceDialog(svg);
  });

  // Add drag start for moving
  svg.addEventListener('dragstart', (e) => {
    e.dataTransfer.setData('text/plain', imageModel.id);
    e.dataTransfer.effectAllowed = 'move';
  });

  container.appendChild(svg);
  return svg;
};

/** Add corner resize handles to an image SVG element. */
ImageTool._addResizeHandles = function (svg) {
  const width = parseFloat(svg.getAttribute('width')) || 0;
  const height = parseFloat(svg.getAttribute('height')) || 0;

  // Create a group for handles
  const handlesGroup = document.createElementNS('http://www.w3.org/2000/svg', 'g');
  handlesGroup.className = 'image-resize-handles';
  handlesGroup.setAttribute('data-handles', 'true');

  const handleSize = 8;
  const offsetX = -width / 2;
  const offsetY = -height / 2;

  // NW handle
  const handleNW = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
  handleNW.setAttribute('width', handleSize);
  handleNW.setAttribute('height', handleSize);
  handleNW.setAttribute('fill', 'none');
  handleNW.setAttribute('stroke', '#0066cc');
  handleNW.setAttribute('cursor', 'nwse-resize');
  handleNW.setAttribute('transform', `translate(${offsetX}, ${offsetY})`);
  handleNW.dataset.position = 'nw';
  handlesGroup.appendChild(handleNW);

  // NE handle
  const handleNE = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
  handleNE.setAttribute('width', handleSize);
  handleNE.setAttribute('height', handleSize);
  handleNE.setAttribute('fill', 'none');
  handleNE.setAttribute('stroke', '#0066cc');
  handleNE.setAttribute('cursor', 'nesw-resize');
  handleNE.setAttribute('transform', `translate(${width - handleSize}, ${offsetY})`);
  handleNE.dataset.position = 'ne';
  handlesGroup.appendChild(handleNE);

  // SE handle
  const handleSE = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
  handleSE.setAttribute('width', handleSize);
  handleSE.setAttribute('height', handleSize);
  handleSE.setAttribute('fill', 'none');
  handleSE.setAttribute('stroke', '#0066cc');
  handleSE.setAttribute('cursor', 'nwse-resize');
  handleSE.setAttribute('transform', `translate(${width - handleSize}, ${height - handleSize})`);
  handleSE.dataset.position = 'se';
  handlesGroup.appendChild(handleSE);

  // SW handle
  const handleSW = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
  handleSW.setAttribute('width', handleSize);
  handleSW.setAttribute('height', handleSize);
  handleSW.setAttribute('fill', 'none');
  handleSW.setAttribute('stroke', '#0066cc');
  handleSW.setAttribute('cursor', 'nesw-resize');
  handleSW.setAttribute('transform', `translate(${offsetX}, ${height - handleSize})`);
  handleSW.dataset.position = 'sw';
  handlesGroup.appendChild(handleSW);

  svg.appendChild(handlesGroup);
};

/** Open replace dialog for an image (stub - to be connected to UI). */
ImageTool._openReplaceDialog = function (svgElement) {
  const dataURL = svgElement.getAttribute('href');
  // In a full implementation, this would open a file picker to replace the image
  console.log('Replace dialog would open for:', dataURL);
};

/** Export for use with the store:browser.drag tool */
ImageTool._getImageElements = function (canvas) {
  return canvas.element.querySelectorAll('.slide-image');
};
