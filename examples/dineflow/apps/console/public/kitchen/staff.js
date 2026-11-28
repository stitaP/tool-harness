// US0429: Kitchen staff screen — list and edit staff, skills and shifts.
// Plain HTML/JS served from apps/console/public/kitchen/. Talks to
// GET/POST /api/kitchen/staff (head chef or owner role via x-role header).
(function () {
  'use strict';

  var ROLE = window.localStorage.getItem('dineflow.role') || 'owner';
  var DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
  var TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

  var state = { staff: [], stations: [] };

  function el(tag, attrs, children) {
    var node = document.createElement(tag);
    if (attrs) {
      Object.keys(attrs).forEach(function (k) {
        if (k === 'text') node.textContent = attrs[k];
        else node.setAttribute(k, attrs[k]);
      });
    }
    (children || []).forEach(function (c) { node.appendChild(c); });
    return node;
  }

  function api(path, options) {
    return fetch(path, Object.assign({
      headers: { 'Content-Type': 'application/json', 'x-role': ROLE }
    }, options || {}));
  }

  function loadStations() {
    return api('/api/kitchen/stations').then(function (r) { return r.json(); }).then(function (data) {
      state.stations = (data.stations || []).map(function (s) { return s.id; });
    }).catch(function () { state.stations = []; });
  }

  function loadStaff() {
    return api('/api/kitchen/staff').then(function (r) {
      if (r.status === 403) throw new Error('head chef or owner role required');
      return r.json();
    }).then(function (data) {
      state.staff = data.staff || [];
      render();
    }).catch(function (err) { showStatus(err.message, true); });
  }

  function showStatus(msg, isError) {
    var bar = document.getElementById('status');
    bar.textContent = msg;
    bar.style.color = isError ? '#b00020' : '#1a7f37';
  }

  function shiftRow(member, shift, index) {
    var daySel = el('select', {}, DAYS.map(function (d) {
      return el('option', { value: d, text: d, ...(shift.day === d ? { selected: 'selected' } : {}) });
    }));
    var startIn = el('input', { value: shift.start, placeholder: '10:00', size: '6' });
    var endIn = el('input', { value: shift.end, placeholder: '18:00', size: '6' });
    var del = el('button', { type: 'button', text: '✕' });
    del.addEventListener('click', function () {
      member.shifts.splice(index, 1);
      render();
    });
    daySel.addEventListener('change', function () { shift.day = daySel.value; });
    startIn.addEventListener('change', function () { shift.start = startIn.value; });
    endIn.addEventListener('change', function () { shift.end = endIn.value; });
    return el('div', { class: 'shift-row' }, [daySel, startIn, el('span', { text: '–' }), endIn, del]);
  }

  function memberCard(member) {
    var nameIn = el('input', { value: member.name, size: '24' });
    nameIn.addEventListener('change', function () { member.name = nameIn.value; });

    var roleSel = el('select', {}, ['cook', 'head_chef'].map(function (r) {
      return el('option', { value: r, text: r, ...(member.role === r ? { selected: 'selected' } : {}) });
    }));
    roleSel.addEventListener('change', function () { member.role = roleSel.value; });

    var skillBoxes = el('div', { class: 'skills' }, state.stations.map(function (st) {
      var cb = el('input', { type: 'checkbox', ...(member.skills.includes(st) ? { checked: 'checked' } : {}) });
      cb.addEventListener('change', function () {
        if (cb.checked && !member.skills.includes(st)) member.skills.push(st);
        if (!cb.checked) member.skills = member.skills.filter(function (s) { return s !== st; });
      });
      return el('label', { class: 'skill' }, [cb, el('span', { text: st })]);
    }));

    var shiftsBox = el('div', { class: 'shifts' }, member.shifts.map(function (s, i) {
      return shiftRow(member, s, i);
    }));
    var addShift = el('button', { type: 'button', text: '+ shift' });
    addShift.addEventListener('click', function () {
      member.shifts.push({ day: 'Mon', start: '11:00', end: '16:00' });
      render();
    });

    var del = el('button', { type: 'button', text: 'Remove staff' });
    del.addEventListener('click', function () {
      state.staff = state.staff.filter(function (m) { return m.id !== member.id; });
      render();
    });

    return el('div', { class: 'staff-card', 'data-id': member.id }, [
      el('h3', { text: member.id }),
      el('div', { class: 'row' }, [el('span', { text: 'Name ' }), nameIn, el('span', { text: ' Role ' }), roleSel, del]),
      el('div', { class: 'row' }, [el('span', { text: 'Skills: ' }), skillBoxes]),
      el('div', { class: 'row' }, [el('span', { text: 'Shifts: ' }), shiftsBox, addShift])
    ]);
  }

  function render() {
    var list = document.getElementById('staff-list');
    list.innerHTML = '';
    state.staff.forEach(function (m) { list.appendChild(memberCard(m)); });
  }

  function addStaff() {
    var n = state.staff.length + 1;
    state.staff.push({ id: 'C' + n, name: 'TODO_OWNER: cook name', role: 'cook', skills: [], shifts: [] });
    render();
  }

  function save() {
    // client-side sanity check for shift times before POST
    for (var i = 0; i < state.staff.length; i++) {
      var m = state.staff[i];
      for (var j = 0; j < m.shifts.length; j++) {
        var s = m.shifts[j];
        if (!TIME_RE.test(s.start) || !TIME_RE.test(s.end)) {
          showStatus('Invalid time in shift of ' + m.id + ' (expected HH:MM)', true);
          return;
        }
      }
    }
    api('/api/kitchen/staff', { method: 'POST', body: JSON.stringify({ staff: state.staff }) })
      .then(function (r) { return r.json().then(function (d) { return { status: r.status, data: d }; }); })
      .then(function (res) {
        if (res.status === 200) { showStatus('Saved.'); state.staff = res.data.staff || state.staff; render(); }
        else showStatus(res.data.message || 'Save failed', true);
      })
      .catch(function (err) { showStatus(err.message, true); });
  }

  document.getElementById('add-staff').addEventListener('click', addStaff);
  document.getElementById('save-staff').addEventListener('click', save);

  loadStations().then(loadStaff);
})();
