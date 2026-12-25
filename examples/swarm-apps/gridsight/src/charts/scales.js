/**
 * Scale classes for GridSight chart renderer.
 * Provides LinearScale, LogScale, and TimeScale with exact domain-to-range mapping.
 */

export class Scale {
  constructor(domain, range) {
    this._validateDomain(domain);
    this._validateRange(range);
    this._domain = [Number(domain[0]), Number(domain[1])];
    this._range = [Number(range[0]), Number(range[1])];
    this._updateScale();
  }

  _validateDomain(domain) {
    if (!Array.isArray(domain) || domain.length !== 2) {
      throw new TypeError('Domain must be an array of two numbers');
    }
    const [min, max] = domain.map(Number);
    if (!Number.isFinite(min) || !Number.isFinite(max)) {
      throw new RangeError('Domain values must be finite numbers');
    }
    if (min >= max) {
      throw new RangeError('Domain minimum must be less than maximum');
    }
  }

  _validateRange(range) {
    if (!Array.isArray(range) || range.length !== 2) {
      throw new TypeError('Range must be an array of two numbers');
    }
    const [min, max] = range.map(Number);
    if (!Number.isFinite(min) || !Number.isFinite(max)) {
      throw new RangeError('Range values must be finite numbers');
    }
    if (min === max) {
      throw new RangeError('Range minimum must not equal maximum');
    }
  }

  _updateScale() {
    // Override in subclasses
  }

  get domain() {
    return [...this._domain];
  }

  get range() {
    return [...this._range];
  }

  set domain(domain) {
    this._validateDomain(domain);
    this._domain = [Number(domain[0]), Number(domain[1])];
    this._updateScale();
  }

  set range(range) {
    this._validateRange(range);
    this._range = [Number(range[0]), Number(range[1])];
    this._updateScale();
  }

  map(value) {
    throw new Error('map() must be implemented by subclass');
  }

  ticks(count) {
    throw new Error('ticks() must be implemented by subclass');
  }
}

export class LinearScale extends Scale {
  constructor(domain, range) {
    super(domain, range);
  }

  _updateScale() {
    const [d0, d1] = this._domain;
    const [r0, r1] = this._range;
    this._scale = (r1 - r0) / (d1 - d0);
    this._offset = r0 - this._scale * d0;
  }

  map(value) {
    const num = Number(value);
    if (!Number.isFinite(num)) {
      throw new RangeError('Value must be a finite number');
    }
    return this._scale * num + this._offset;
  }

  ticks(count = 10) {
    const [d0, d1] = this._domain;
    const [r0, r1] = this._range;
    const span = d1 - d0;
    const step = span / (count - 1);
    const ticks = [];
    for (let i = 0; i < count; i++) {
      const value = d0 + i * step;
      const position = this.map(value);
      ticks.push({
        value,
        label: this._formatTick(value),
        position
      });
    }
    return ticks;
  }

  _niceStep(step) {
    const exp = Math.floor(Math.log10(step));
    const fraction = step / Math.pow(10, exp);
    let niceFraction;
    if (fraction <= 1) niceFraction = 1;
    else if (fraction <= 2) niceFraction = 2;
    else if (fraction <= 5) niceFraction = 5;
    else niceFraction = 10;
    return niceFraction * Math.pow(10, exp);
  }

  _formatTick(value) {
    if (Math.abs(value) < 1e-10) return '0';
    return Number(value.toFixed(10)).toString();
  }
}

export class LogScale extends Scale {
  constructor(domain, range) {
    super(domain, range);
    const [d0, d1] = this._domain;
    if (d0 <= 0 || d1 <= 0) {
      throw new RangeError('Log scale domain must be > 0');
    }
  }

  _updateScale() {
    const [d0, d1] = this._domain;
    const [r0, r1] = this._range;
    const logD0 = Math.log10(d0);
    const logD1 = Math.log10(d1);
    this._scale = (r1 - r0) / (logD1 - logD0);
    this._offset = r0 - this._scale * logD0;
  }

  map(value) {
    const num = Number(value);
    if (!Number.isFinite(num)) {
      throw new RangeError('Value must be a finite number');
    }
    if (num <= 0) {
      throw new RangeError('Log scale value must be > 0');
    }
    return this._scale * Math.log10(num) + this._offset;
  }

  ticks(count = 10, includeMinor = false) {
    const [d0, d1] = this._domain;
    const logMin = Math.floor(Math.log10(d0));
    const logMax = Math.ceil(Math.log10(d1));
    const ticks = [];
    
    for (let exp = logMin; exp <= logMax; exp++) {
      const majorValue = Math.pow(10, exp);
      if (majorValue >= d0 && majorValue <= d1) {
        ticks.push({
          value: majorValue,
          label: this._formatTick(majorValue),
          position: this.map(majorValue),
          major: true
        });
      }
      if (includeMinor && exp < logMax) {
        for (let m = 2; m <= 9; m++) {
          const minorValue = m * Math.pow(10, exp);
          if (minorValue >= d0 && minorValue <= d1) {
            ticks.push({
              value: minorValue,
              label: '',
              position: this.map(minorValue),
              major: false
            });
          }
        }
      }
    }
    return ticks;
  }

  _formatTick(value) {
    if (value >= 1000000) return (value / 1000000).toFixed(0) + 'M';
    if (value >= 1000) return (value / 1000).toFixed(0) + 'k';
    if (value === Math.floor(value)) return value.toString();
    return Number(value.toFixed(10)).toString();
  }
}

export class TimeScale extends Scale {
  constructor(domain, range) {
    super(domain, range);
  }

  _updateScale() {
    const [d0, d1] = this._domain.map(d => d instanceof Date ? d.getTime() : Number(d));
    const [r0, r1] = this._range;
    this._scale = (r1 - r0) / (d1 - d0);
    this._offset = r0 - this._scale * d0;
  }

  map(value) {
    const time = value instanceof Date ? value.getTime() : Number(value);
    if (!Number.isFinite(time)) {
      throw new RangeError('Value must be a valid date or timestamp');
    }
    return this._scale * time + this._offset;
  }

  ticks(count = 10) {
    const [d0, d1] = this._domain.map(d => d instanceof Date ? d.getTime() : Number(d));
    const span = d1 - d0;
    const step = span / (count - 1);
    const ticks = [];
    for (let i = 0; i < count; i++) {
      const value = d0 + i * step;
      const position = this.map(value);
      ticks.push({
        value: new Date(value),
        label: this._formatTick(new Date(value), step),
        position
      });
    }
    return ticks;
  }

  _formatTick(date, step) {
    const d = date instanceof Date ? date : new Date(date);
    const year = d.getFullYear();
    const month = d.getMonth();
    const day = d.getDate();
    const hour = d.getHours();
    const minute = d.getMinutes();
    const second = d.getSeconds();
    const ms = d.getMilliseconds();
    
    if (step >= 31557600000) {
      return year.toString();
    } else if (step >= 2629800000) {
      const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
      return `${months[month]} ${String(year).slice(-2)}`;
    } else if (step >= 86400000) {
      const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
      return `${months[month]} ${day}`;
    } else if (step >= 3600000) {
      const h = hour % 12 || 12;
      const ampm = hour >= 12 ? 'PM' : 'AM';
      return `${h}:${String(minute).padStart(2, '0')} ${ampm}`;
    } else if (step >= 60000) {
      return `${minute}:${String(second).padStart(2, '0')}`;
    } else if (step >= 1000) {
      return `${second}.${String(ms).padStart(3, '0')}`;
    }
    return d.toISOString();
  }
}