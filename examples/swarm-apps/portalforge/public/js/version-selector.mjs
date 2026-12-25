// US0286: Documentation version dropdown. Selection is persisted in the URL
// hash; Sidebar listens for hashchange and reloads its version-scoped data.

export const VERSION_SELECTOR_ID = 'docs-version-selector';
export const VERSIONS_ENDPOINT = '/api/docs/versions';

export function versionFromHash(hash) {
  const value = String(hash ?? '').replace(/^#/, '');
  const match = value.match(/(?:^|&)version=([^&]*)/);
  if (!match) return null;
  try {
    return decodeURIComponent(match[1]);
  } catch {
    return null;
  }
}

export function hashForVersion(version) {
  return `#version=${encodeURIComponent(String(version))}`;
}

export class VersionSelector {
  constructor(container, options = {}) {
    if (!container) throw new Error('VersionSelector needs a container element');
    this.container = container;
    this.fetchImpl = options.fetchImpl ?? ((...args) => fetch(...args));
    this.window = options.window ?? container.ownerDocument?.defaultView ?? globalThis.window;
    this.onChange = options.onChange ?? null;
    this.versions = [];

    const doc = container.ownerDocument;
    this.label = doc.createElement('label');
    this.label.className = 'docs-version-label';
    this.label.htmlFor = VERSION_SELECTOR_ID;
    this.label.textContent = 'Version';
    this.select = doc.createElement('select');
    this.select.id = VERSION_SELECTOR_ID;
    this.select.className = 'docs-version-selector';
    this.select.setAttribute('aria-label', 'Documentation version');
    this.label.append(this.select);
    container.prepend(this.label);
    this.select.addEventListener('change', () => this.selectVersion(this.select.value));
  }

  async load() {
    const response = await this.fetchImpl(VERSIONS_ENDPOINT);
    if (!response.ok) throw new Error(`versions request failed (${response.status})`);
    const payload = await response.json();
    this.versions = Array.isArray(payload) ? payload : (payload.versions ?? []);
    this.render();
    const fromHash = versionFromHash(this.window?.location?.hash);
    const latest = this.versions.find((item) => item.isLatest);
    const selected = this.versions.some((item) => item.version === fromHash)
      ? fromHash
      : (latest?.version ?? this.versions[0]?.version);
    if (selected !== undefined) this.select.value = selected;
    return this.versions;
  }

  render() {
    const doc = this.container.ownerDocument;
    this.select.replaceChildren();
    for (const item of this.versions) {
      const option = doc.createElement('option');
      option.value = item.version;
      option.textContent = item.label ?? item.version;
      option.dataset.latest = String(Boolean(item.isLatest));
      this.select.append(option);
    }
  }

  selectVersion(version) {
    if (!this.versions.some((item) => item.version === version)) return false;
    this.select.value = version;
    if (this.window?.location) this.window.location.hash = hashForVersion(version);
    if (this.onChange) this.onChange(version);
    return true;
  }
}

export function createVersionSelector(container, options) {
  return new VersionSelector(container, options);
}

export default VersionSelector;
